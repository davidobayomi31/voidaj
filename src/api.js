// ── Frontend API client ──────────────────────────────────────────────
// Thin fetch wrapper around the Express API in server/. Vite proxies
// /api/* to http://localhost:8787 in dev (see vite.config.js).
import { prepareMedia, withRetry } from './upload.js'

// What the person sees when the server answers with something that isn't one
// of our JSON errors: no connection at all, or an error page from Vercel
// (too big, timed out, overloaded). These used to show as the browser's own
// "Failed to fetch" / "Load failed", or a bare "Something went wrong."
export function plainHttpError(status) {
  if (status === 413) return 'That’s too big to send. Try a smaller photo or a shorter video.'
  if (status === 504 || status === 408) return 'The server took too long to answer. Check whether it went through before trying again.'
  if (status === 429) return 'You’re going a bit fast. Wait a moment and try again.'
  if (status >= 500) return 'VOIDAJ is having trouble right now. Try again in a minute.'
  return 'Something went wrong.'
}
export const OFFLINE_MESSAGE = 'You seem to be offline. Check your connection and try again.'

async function req(path, opts = {}) {
  let res
  try {
    res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    })
  } catch {
    throw Object.assign(new Error(OFFLINE_MESSAGE), { code: 'offline', status: 0 })
  }
  // An answer cut off half way (a weak signal, or leaving the page) isn't an
  // empty one: pages would go on without what they asked for, and break.
  const data = await res.json().catch((e) => {
    const cut = !(e instanceof SyntaxError) || /json/.test(res.headers?.get?.('content-type') || '')
    if (res.ok && cut) throw Object.assign(new Error(OFFLINE_MESSAGE), { code: 'offline', status: 0 })
    return {}
  })
  if (!res.ok) {
    // The admin code ran out: the dashboard asks for a new one.
    if (data.code === 'two_step' && typeof window !== 'undefined') window.dispatchEvent(new Event('voidaj:two-step'))
    // The server no longer sees a session (it ran out, was ended after a
    // week away, or signed out from another device): the app checks again
    // and shows the signed-out screens (src/state.jsx).
    if (data.code === 'signed_out' && typeof window !== 'undefined') window.dispatchEvent(new Event('voidaj:signed-out'))
    // The site was closed or switched to read-only since the page opened.
    if (['maintenance', 'read_only'].includes(data.code) && typeof window !== 'undefined') window.dispatchEvent(new Event('voidaj:site'))
    // `locked` says which referral unlock a refused request needs (server/unlocks.js).
    throw Object.assign(new Error(data.error || plainHttpError(res.status)), { code: data.code, status: res.status, locked: data.locked })
  }
  return data
}

// Auth
export const me = () => req('/auth/me').then((d) => d.user)
// With email on, the first call returns { needsCode: true, email } and the
// account is made when the call is repeated with the emailed `code`.
export const register = (body) => req('/auth/register', { method: 'POST', body }).then((d) => (d.needsCode ? d : d.user))
export const resendSignupCode = (email) => req('/auth/register/resend', { method: 'POST', body: { email } })
// `age` is { over16: true } (the tick box) or an older date-of-birth string.
export const setAge = (age, ref, country) => req('/me/age', { method: 'PUT', body: { ...(typeof age === 'string' ? { birthDate: age } : age), ref, country } }).then((d) => d.user)
// Referral unlocks (server/unlocks.js): the tiers, where you stand, and the
// custom title Resident unlocks.
export const unlockTiers = () => req('/unlocks')
export const myUnlocks = () => req('/me/unlocks')
export const setCustomTitle = (title) => req('/me/custom-title', { method: 'PUT', body: { title } })
// Admin: which unlocks are locked. `locks` is { id: true (locked) | false (open) }.
export const adminUnlocks = () => req('/admin/unlocks')
export const setAdminUnlocks = (locks) => req('/admin/unlocks', { method: 'PUT', body: { locks } })
// Signing in brings a paused account back; say so (src/state.jsx shows it).
const cameBack = (d) => { if (d.back) window.dispatchEvent(new CustomEvent('voidaj:back', { detail: d.back })); return d.user }
export const login = (body) => req('/auth/login', { method: 'POST', body }).then(cameBack)
// Forgot password: email a code, then set a new password with it (Dec 3).
export const forgotPassword = (email) => req('/auth/forgot', { method: 'POST', body: { email } })
export const resetPassword = (email, code, password) => req('/auth/reset', { method: 'POST', body: { email, code, password } }).then(cameBack)
export const logout = () => req('/auth/logout', { method: 'POST' })
// Which of Google / Apple sign-in are set up on this server.
export const authProviders = () => req('/auth/providers')
export const patchMe = (body) => req('/auth/me', { method: 'PATCH', body }).then((d) => d.user)
// Settings
export const changeEmail = (email, password) => req('/auth/email', { method: 'POST', body: { email, password } }).then((d) => d.user)
export const changePassword = (current, next) => req('/auth/password', { method: 'POST', body: { current, next } })
export const listLogins = () => req('/auth/sessions').then((d) => d.logins)
export const logoutOthers = () => req('/auth/logout-others', { method: 'POST' })
export const deleteAccount = (password) => req('/auth/me', { method: 'DELETE', body: { password } })
// A report can carry photos and a voice note; they're uploaded first.
export const sendSupport = async (body) => req('/support', { method: 'POST', body: { ...body, media: body.media?.length ? await prepareMedia(body.media, 'ticket') : [] } })
export const exportUrl = '/api/me/export'
export const adminUsers = () => req('/admin/users').then((d) => d.users)
export const adminRemoveUser = (id) => req(`/admin/users/${id}`, { method: 'DELETE' })
// Suspend, ban and take down (Dec 3, server/admin-safety.js).
export const adminSuspend = (id, reason, days, note) => req(`/admin/users/${id}/suspend`, { method: 'POST', body: { reason, days, note } })
// Warnings, limits and what's waiting in Recently deleted (Dec 28).
export const adminStanding = (id) => req(`/admin/users/${encodeURIComponent(id)}/standing`)
export const adminEnforce = (id, body) => req(`/admin/users/${encodeURIComponent(id)}/enforce`, { method: 'POST', body }).then((d) => d.items)
export const adminLift = (id) => req(`/admin/enforcement/${encodeURIComponent(id)}/lift`, { method: 'POST' }).then((d) => d.items)
export const adminEnforcement = () => req('/admin/enforcement').then((d) => d.items)
export const adminDeleted = () => req('/admin/deleted')
export const adminDeletedDays = (body) => req('/admin/deleted/days', { method: 'PUT', body })
export const adminRestoreDeleted = (id) => req(`/admin/deleted/${encodeURIComponent(id)}/restore`, { method: 'POST' })
export const adminClearDeleted = (id) => req(`/admin/deleted/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const myStanding = () => req('/me/standing').then((d) => d.items)
export const myDeleted = () => req('/me/deleted')
export const restoreDeleted = (id) => req(`/me/deleted/${encodeURIComponent(id)}/restore`, { method: 'POST' })
export const clearDeleted = (id) => req(`/me/deleted/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const pauseAccount = (proof) => req('/me/pause', { method: 'POST', body: proof })
export const deleteAccountLater = (proof) => req('/me/delete-later', { method: 'POST', body: proof })
export const adminUnsuspend = (id) => req(`/admin/users/${id}/unsuspend`, { method: 'POST' })
export const adminBan = (id, reason) => req(`/admin/users/${id}/ban`, { method: 'POST', body: { reason } })
export const adminBans = () => req('/admin/bans')
export const adminLiftEmailBan = (email) => req(`/admin/bans/email/${encodeURIComponent(email)}`, { method: 'DELETE' })
export const adminLiftHandleBan = (handle) => req(`/admin/bans/handle/${encodeURIComponent(handle)}`, { method: 'DELETE' })
export const adminRemovePost = (id) => req(`/admin/posts/${id}/remove`, { method: 'POST' })
export const adminRemoveEvent = (id, reason) => req(`/admin/events/${id}/remove`, { method: 'POST', body: { reason } })
// Communities and events: list, suspend, put back (Nuel, Dec 27).
export const adminManage = (kind, q = '') => req(`/admin/manage/${kind}?q=${encodeURIComponent(q)}`).then((d) => d.items)
export const adminPause = (kind, id, on, reason) => req(`/admin/${kind}/${encodeURIComponent(id)}/suspend`, { method: 'POST', body: { on, reason } })
export const adminUsernames = () => req('/admin/usernames')
export const adminCheckUsername = (h) => req(`/admin/usernames/check?h=${encodeURIComponent(h)}`)
export const adminReserveUsername = (body) => req('/admin/usernames', { method: 'POST', body })
export const adminReleaseUsername = (h) => req(`/admin/usernames/${encodeURIComponent(h.replace(/^@/, ''))}`, { method: 'DELETE' })
export const adminAssignUsername = (h, user) => req(`/admin/usernames/${encodeURIComponent(h.trim().replace(/^@/, ''))}/assign`, { method: 'POST', body: { user: user.trim().startsWith('@') || user.trim().startsWith('u-') ? user.trim() : `@${user.trim()}` } })
export const adminAnalytics = () => req('/admin/analytics')
export const adminOverview = () => req('/admin/overview')
export const adminUsersCsvUrl = '/api/admin/users.csv'
// The Founder Dashboard (Dec 3). `filters` is { days } or { from, to }, plus country / city.
const qs = (o = {}) => { const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')); return p.toString() ? `?${p}` : '' }
export const founderStats = (filters) => req(`/admin/founder${qs(filters)}`)
export const platformStats = () => req('/admin/platform')
export const financeList = (filters) => req(`/admin/finance${qs(filters)}`)
export const financeAdd = (body) => req('/admin/finance', { method: 'POST', body }).then((d) => d.entry)
export const financeSettle = (id, settled) => req(`/admin/finance/${id}`, { method: 'PATCH', body: { settled } }).then((d) => d.entry)
export const financeDelete = (id) => req(`/admin/finance/${id}`, { method: 'DELETE' })
export const financeCsvUrl = '/api/admin/finance.csv'
export const summaryCsvUrl = (filters) => `/api/admin/report.csv${qs(filters)}`
export const adminAccess = () => req('/admin/access')
export const adminReports = () => req('/admin/reports').then((d) => d.groups)
export const adminReportAction = (id, action) => req(`/admin/reports/${id}`, { method: 'POST', body: { action } })
export const setFounderAccess = (id, founder) => req(`/admin/access/${id}`, { method: 'POST', body: { founder } })
export const setDevAccess = (id, dev) => req(`/admin/access/${id}/dev`, { method: 'POST', body: { dev } })
// Things only the page sees (a stash, an advert shown or tapped). Never blocks anything.
export const track = (name, category) => { fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ name, category }) }).catch(() => {}) }
export const adminAccounts = () => req('/admin/accounts').then((d) => d.accounts)
export const addAdminAccount = (body) => req('/admin/accounts', { method: 'POST', body }).then((d) => d.account)
export const saveAdminAccount = (id, body) => req(`/admin/accounts/${id}`, { method: 'PATCH', body }).then((d) => d.account)
export const deleteAdminAccount = (id) => req(`/admin/accounts/${id}`, { method: 'DELETE' })
// ID checks: a photo of the ID and a selfie, reviewed by the VOIDAJ team.
export const myVerification = () => req('/verification')
export const sendVerification = (body) => req('/verification', { method: 'POST', body }).then((d) => d.check)
export const adminVerifications = () => req('/admin/verifications').then((d) => d.checks)
export const decideVerification = (id, decision, reason) => req(`/admin/verifications/${id}`, { method: 'POST', body: { decision, reason } })
export const revokeVerification = (userId) => req(`/admin/verifications/revoke/${userId}`, { method: 'POST' })

// Communities & people
export const listCommunities = () => req('/communities').then((d) => d.communities)
export const getCommunity = (id) => req(`/communities/${id}`).then((d) => d.community)
export const joinCommunity = (id) => req(`/communities/${id}/join`, { method: 'POST' })
export const leaveCommunity = (id) => req(`/communities/${id}/leave`, { method: 'POST' })
export const connect = (id) => req(`/users/${id}/connect`, { method: 'POST' }).then((d) => d.user)
export const follow = (id) => req(`/users/${id}/follow`, { method: 'POST' })
export const people = (id, list) => req(`/users/${id}/people?list=${list}`).then((d) => d.people)
export const getUser = (id) => req(`/users/${id}`).then((d) => d.user)
export const createCommunity = (body) => req('/communities', { method: 'POST', body })
export const setModRules = (id, rules) => req(`/communities/${id}/mod-rules`, { method: 'PUT', body: { rules } }).then((d) => d.community)

// Events members create (the seeded demo events live in data/seed.js)
export const listEvents = (params = {}) => {
  const q = new URLSearchParams(params).toString()
  return req('/events' + (q ? `?${q}` : '')).then((d) => d.events)
}
export const listRsvps = () => req('/rsvps')
export const socialNotifications = () => req('/notifications')
export const notificationCount = () => req('/notifications/count').then((d) => d.count || 0)
export const notificationsSeen = () => req('/notifications/seen', { method: 'POST' })
// Recently viewed / sparked posts (Dec 3).
export const myPosts = (kind = 'viewed') => req(`/me/posts?kind=${kind}`).then((d) => d.posts)
// body: { status: 'going' | 'interested', visible, visibleOnly } — all optional.
export const rsvp = (id, body = {}) => req(`/events/${id}/rsvp`, { method: 'POST', body })
export const reportEvent = (id, reason) => req(`/events/${encodeURIComponent(id)}/report`, { method: 'POST', body: { reason } })
export const uploadImage = (image, kind) => withRetry('Uploading photo', () => req('/uploads', { method: 'POST', body: { image, kind } })).then((d) => d.url)
export const setCommunityPhoto = (id, photo) => req(`/communities/${id}/photo`, { method: 'PUT', body: { photo } }).then((d) => d.community)
export const setCommunityCover = (id, cover) => req(`/communities/${id}/cover`, { method: 'PUT', body: { cover } }).then((d) => d.community)
export const createEvent = (communityId, body) => req(`/communities/${communityId}/events`, { method: 'POST', body }).then((d) => d.event)
export const createOpenEvent = (body) => req('/events', { method: 'POST', body }).then((d) => d.event)

// Posts, comments, votes
export const listPosts = (params = {}) => {
  const q = new URLSearchParams(params).toString()
  return req('/posts' + (q ? `?${q}` : '')).then((d) => d.posts)
}
export const deletePost = (id) => req(`/posts/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const deleteComment = (id) => req(`/comments/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const hidePost = (id) => req(`/posts/${encodeURIComponent(id)}/hide`, { method: 'POST' })
export const unhidePost = (id) => req(`/posts/${encodeURIComponent(id)}/hide`, { method: 'DELETE' })
export const suggestions = () => req('/suggestions')
// Attachments are uploaded first; the post carries only their links (src/upload.js).
const withMedia = async (body, purpose) => (body?.media?.length ? { ...body, media: await prepareMedia(body.media, purpose) } : body)
export const editPost = async (id, body) => req(`/posts/${encodeURIComponent(id)}`, { method: 'PATCH', body: await withMedia(body, 'post') }).then((d) => d.post)
// The newest ones for a page that shows a mix of everything.
export const newestPosts = () => listPosts({ limit: 300 })
export const createPost = async (body) => req('/posts', { method: 'POST', body: await withMedia(body, 'post') }).then((d) => d.post)
// Saved drafts and scheduled posts (server/drafts.js).
export const listDrafts = () => req('/drafts')
export const getDraft = (id) => req(`/drafts/${encodeURIComponent(id)}`).then((d) => d.draft)
export const saveDraft = async (body, id) => req(id ? `/drafts/${encodeURIComponent(id)}` : '/drafts', { method: id ? 'PUT' : 'POST', body: await withMedia(body, 'post') }).then((d) => d.draft)
export const timeDraft = (id, publishAt) => req(`/drafts/${encodeURIComponent(id)}`, { method: 'PUT', body: { publishAt } }).then((d) => d.draft)
export const postDraft = (id) => req(`/drafts/${encodeURIComponent(id)}/post`, { method: 'POST' }).then((d) => d.post)
export const deleteDraft = (id) => req(`/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const feed = (tab = 'foryou') => req(`/feed?tab=${tab}`).then((d) => d.posts)
export const listStatuses = () => req('/statuses').then((d) => d.groups)
export const postStatus = (body) => req('/statuses', { method: 'POST', body })
export const viewStatus = (id) => req(`/statuses/${id}/view`, { method: 'POST' })
export const deleteStatus = (id) => req(`/statuses/${id}`, { method: 'DELETE' })
export const reactToStatus = (id, emoji) => req(`/statuses/${id}/react`, { method: 'POST', body: { emoji } }).then((d) => d.reaction)
export const statusViewers = (id) => req(`/statuses/${id}/viewers`).then((d) => d.viewers)
// Which of these posts can still be opened, with their titles (src/favorites.js).
export const stashPosts = (ids) => req(`/stash/posts?ids=${ids.map(encodeURIComponent).join(',')}`).then((d) => d.posts)
export const getPost = (id) => req(`/posts/${id}`)
export const addComment = (postId, body) => req(`/posts/${postId}/comments`, { method: 'POST', body })
export const vote = (targetType, targetId, value) =>
  req('/vote', { method: 'POST', body: { targetType, targetId, value } })

// Reporting & moderation
export const report = (targetType, targetId, reason) =>
  req('/reports', { method: 'POST', body: { targetType, targetId, reason } })
export const modReports = () => req('/mod/reports')
export const modDashboard = () => req('/mod/dashboard')
export const modHistory = () => req('/mod/history').then((d) => d.entries)
export const setRole = (communityId, userId, role) => req(`/communities/${communityId}/roles`, { method: 'POST', body: { userId, role } })
export const resolveReport = (id, action) => req(`/reports/${id}/resolve`, { method: 'POST', body: { action } })

// Community ratings
export const rateCommunity = (id, stars, review) => req(`/communities/${id}/rate`, { method: 'POST', body: { stars, review } })

// Quick Jobs
export const listPros = () => req('/pros').then((d) => d.pros)
export const listJobs = (params = {}) => {
  const q = new URLSearchParams(params).toString()
  return req('/jobs' + (q ? `?${q}` : '')).then((d) => d.jobs)
}
export const createJob = (body) => req('/jobs', { method: 'POST', body }).then((d) => d.job)
export const makeOffer = (id, offer, note) => req(`/jobs/${id}/offer`, { method: 'POST', body: { offer, note } }).then((d) => d.job)
export const toggleJobInterest = (id) => req(`/jobs/${id}/interest`, { method: 'POST' }).then((d) => d.job)

// Job history — the applicant's own tracker
export const myJobs = () => req('/me/jobs')
export const updateApplication = (jobId, body) => req(`/jobs/${jobId}/application`, { method: 'PATCH', body })

// Voices — extra, separately shareable versions of a profile
export const listVoices = () => req('/voices')
export const createVoice = (body) => req('/voices', { method: 'POST', body }).then((d) => d.voice)
export const updateVoice = (id, body) => req(`/voices/${id}`, { method: 'PATCH', body }).then((d) => d.voice)
export const deleteVoice = (id) => req(`/voices/${id}`, { method: 'DELETE' })
export const getVoice = (handle) => req(`/v/${encodeURIComponent(handle)}`)

// Direct messages
export const listConversations = () => req('/messages').then((d) => d.conversations)
export const getThread = (userId) => req(`/messages/${userId}`)
export const sharedInThread = (userId) => req(`/messages/${userId}/shared`)
export const setVanish = (userId, seconds) => req(`/messages/${userId}/vanish`, { method: 'POST', body: { seconds } }).then((d) => d.vanish)
export const sendMessage = async (userId, body, media = [], context = null, replyTo = null) => req(`/messages/${userId}`, { method: 'POST', body: { body, media: await prepareMedia(media, 'message'), context, replyTo } }).then((d) => d.message)

// Group chats
export const listChats = () => req('/chats').then((d) => d.chats)
export const communityChats = (id) => req(`/chats?community=${encodeURIComponent(id)}`).then((d) => d.chats)
export const createChat = (body) => req('/chats', { method: 'POST', body }).then((d) => d.chat)
export const joinChat = (id) => req(`/chats/${id}/join`, { method: 'POST' }).then((d) => d.chat)
export const chatMembers = (id) => req(`/chats/${id}/members`)
export const addToChat = (id, userId) => req(`/chats/${id}/members`, { method: 'POST', body: { userId } }).then((d) => d.chat)
export const removeFromChat = (id, userId) => req(`/chats/${id}/members/${userId}`, { method: 'DELETE' })
export const deleteChat = (id) => req(`/chats/${id}`, { method: 'DELETE' })
export const sharedInChat = (id) => req(`/chats/${id}/shared`)
export const listChatMessages = (id) => req(`/chats/${id}/messages`).then((d) => d.messages)
export const sendChatMessage = async (id, body, media = [], replyTo = null) => req(`/chats/${id}/messages`, { method: 'POST', body: { body, media: await prepareMedia(media, 'chat'), replyTo } }).then((d) => d.message)

// Ads
export const listAds = (params = {}) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
  return req(`/ads${qs ? `?${qs}` : ''}`).then((d) => d.ads)
}
export const getAd = (id) => req(`/ads/${id}`).then((d) => d.ad)
export const mapItems = (params) => req(`/map?${new URLSearchParams(params)}`)
export const mapPlace = (words) => req(`/map/place?q=${encodeURIComponent(words)}`).then((d) => d.place)
export const adminPaySafety = () => req('/admin/pay-safety')
export const savePaySafety = (body) => req('/admin/pay-safety', { method: 'PUT', body })
export const decidePayHold = (id, allow) => req(`/admin/pay-holds/${id}`, { method: 'POST', body: { allow } })
export const adminMap = () => req('/admin/map')
export const saveAdminMap = (body) => req('/admin/map', { method: 'PUT', body })
export const footer = () => req('/footer')
export const adminFooter = () => req('/admin/footer')
export const saveAdminFooter = (body) => req('/admin/footer', { method: 'PUT', body })
export const adFeed = () => req('/ads') // { ads, popup }
export const createAd = (body) => req('/ads', { method: 'POST', body }).then((d) => d.ad)
export const payAd = (id) => req(`/ads/${id}/pay`, { method: 'POST' })
export const myAds = () => req('/ads/mine').then((d) => d.ads)
export const adminAds = () => req('/admin/ads').then((d) => d.ads)
export const decideAd = (id, decision, note, days, free) => req(`/admin/ads/${id}`, { method: 'POST', body: { decision, note, ...(days ? { days } : {}), ...(free ? { free: true } : {}) } }).then((d) => d.ad)
export const deleteAd = (id) => req(`/admin/ads/${id}`, { method: 'DELETE' })

// Live streaming
export const listLive = () => req('/live').then((d) => d.streams)
export const getCommunityLive = (id) => req(`/communities/${id}/live`) // { stream, ready }
export const startLive = (communityId, body) => req(`/communities/${communityId}/live/start`, { method: 'POST', body }).then((d) => d.stream)
export const stopLive = (id) => req(`/live/${id}/stop`, { method: 'POST' })
export const joinLive = (id) => req(`/live/${id}/join`, { method: 'POST' })
export const liveRoom = (id) => req(`/live/${id}`)
export const liveBeat = (id) => req(`/live/${id}/beat`, { method: 'POST' })
export const liveSay = (id, body) => req(`/live/${id}/say`, { method: 'POST', body: { body } }).then((d) => d.said)
export const liveHand = (id, up) => req(`/live/${id}/hand`, { method: 'POST', body: { up } })
export const livePerson = (id, userId, action) => req(`/live/${id}/people/${userId}`, { method: 'POST', body: { action } })

// Companion
export const companion = (message) => req('/companion', { method: 'POST', body: { message } })

// The engagement system: Spark (react), Loom (spread), #tags and @handles.
export const spark = (postId, kind) => req(`/posts/${postId}/spark`, { method: 'POST', body: { kind } }).then((d) => d.post)
export const postsSeen = (ids) => req('/posts/seen', { method: 'POST', body: { ids } })
export const loom = (postId, body) => req(`/posts/${postId}/loom`, { method: 'POST', body }).then((d) => d.post)
export const tagPosts = (tag) => req(`/tags/${encodeURIComponent(tag)}`)
export const eventsMap = () => req('/events/map').then((d) => d.events)
export const searchPeople = (q = '', { city, checked } = {}) => req(`/people/search?${new URLSearchParams({ q, ...(city ? { city } : {}), ...(checked ? { checked: '1' } : {}) })}`).then((d) => d.people)
export const searchHandles = (q) => req(`/handles?q=${encodeURIComponent(q)}`).then((d) => d.users)
// Hashtags in use now, most used first, for the # suggestions (src/components/Mentions.jsx).
export const popularTags = (q = '') => req(`/hashtags?q=${encodeURIComponent(q)}`).then((d) => d.tags)
export const eventPeople = (id, params = {}) => req(`/events/${encodeURIComponent(id)}/people?${new URLSearchParams(params)}`)
// Citizen level and badges.
export const badgesFor = (ids) => req(`/badges?ids=${ids.map(encodeURIComponent).join(',')}`).then((d) => d.badges)
export const journey = (userId = 'me') => req(`/users/${encodeURIComponent(userId)}/journey`)
export const createBadge = (name, style, image = '') => req('/badges', { method: 'POST', body: { name, style, image } })
// Which badge (or your level) sits on your photo: a badge id, 'level', 'none' or '' for the usual.
export const setPhotoBadge = (id) => req('/me/photo-badge', { method: 'PUT', body: { id } }).then((d) => d.user)
export const setBadgeHidden = (id, hidden) => req(`/badges/${encodeURIComponent(id)}/visibility`, { method: 'POST', body: { hidden } })
export const deleteBadge = (id) => req(`/badges/${encodeURIComponent(id)}`, { method: 'DELETE' })

// Business on VOIDAJ (server/business.js)
export const businessMeta = () => req('/business-meta')
export const listBusinesses = (params = {}) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
  return req(`/businesses${qs ? `?${qs}` : ''}`).then((d) => d.businesses)
}
export const myBusinesses = () => req('/businesses/mine').then((d) => d.businesses)
// The businesses you can post a service as: yours, and ones you help run.
export const postAsBusinesses = () => req('/businesses/post-as').then((d) => d.businesses)
export const promotedListings = (city) => req(`/businesses/promoted${city ? `?city=${encodeURIComponent(city)}` : ''}`).then((d) => d.listings)
export const getBusiness = (id) => req(`/businesses/${id}`).then((d) => d.business)
export const createBusiness = (body) => req('/businesses', { method: 'POST', body }).then((d) => d.business)
export const updateBusiness = (id, body) => req(`/businesses/${id}`, { method: 'PATCH', body }).then((d) => d.business)
export const deleteBusiness = (id) => req(`/businesses/${id}`, { method: 'DELETE' })
export const followBusiness = (id, follow = true) => req(`/businesses/${id}/follow`, { method: 'POST', body: { follow } })
export const addListing = (id, body) => req(`/businesses/${id}/listings`, { method: 'POST', body }).then((d) => d.listing)
export const deleteListing = (id, listingId) => req(`/businesses/${id}/listings/${listingId}`, { method: 'DELETE' })
export const viewListing = (id, listingId) => req(`/businesses/${id}/listings/${listingId}/view`, { method: 'POST' }).catch(() => {})
export const businessReviews = (id) => req(`/businesses/${id}/reviews`).then((d) => d.reviews)
export const reviewBusiness = (id, body) => req(`/businesses/${id}/reviews`, { method: 'POST', body })
export const promoteListing = (id, body) => req(`/businesses/${id}/promote`, { method: 'POST', body })
export const businessPromotions = (id) => req(`/businesses/${id}/promotions`).then((d) => d.promotions)

// ── Nov 12 plan (PLAN-NOTES-AND-GLOBAL.md) ──────────────────────────
// Security: email confirmation codes and blocking.
export const confirmEmail = (code) => req('/auth/confirm-email', { method: 'POST', body: { code } }).then((d) => d.user)
export const resendEmailCode = () => req('/auth/email-code', { method: 'POST' })
export const toggleBlock = (userId) => req(`/users/${userId}/block`, { method: 'POST' })
export const myBlocks = () => req('/me/blocks').then((d) => d.people)
export const activeFriends = () => req('/friends/active').then((d) => d.people)
// Events: the organisers' side.
const ev = (id) => `/events/${encodeURIComponent(id)}`
export const manageEvent = (id) => req(`${ev(id)}/manage`)
export const updateEvent = (id, body) => req(ev(id), { method: 'PATCH', body }).then((d) => d.event)
export const addEventHost = (id, handle, role) => req(`${ev(id)}/hosts`, { method: 'POST', body: { handle, role } })
export const removeEventHost = (id, userId) => req(`${ev(id)}/hosts/${userId}`, { method: 'DELETE' })
export const eventAnnouncements = (id) => req(`${ev(id)}/announcements`)
export const announce = (id, body) => req(`${ev(id)}/announcements`, { method: 'POST', body: { body } }).then((d) => d.announcement)
export const deleteAnnouncement = (id, aid) => req(`${ev(id)}/announcements/${aid}`, { method: 'DELETE' })
export const answerRequest = (id, userId, decision) => req(`${ev(id)}/requests/${userId}`, { method: 'POST', body: { decision } })
export const inviteToEvent = (id, handle) => req(`${ev(id)}/invite`, { method: 'POST', body: { handle } })
export const removeAttendee = (id, userId) => req(`${ev(id)}/attendees/${userId}`, { method: 'DELETE' })
export const eventCircle = (id) => req(`${ev(id)}/circle`).then((d) => d.chatId)
export const myHosting = () => req('/me/hosting').then((d) => d.events)
// Jobs: hiring, agreements, stages, disputes, reviews.
export const jobFlow = (id) => req(`/jobs/${id}`)
export const jobApplicant = (id, userId, action, extra = {}) => req(`/jobs/${id}/applicants/${userId}`, { method: 'POST', body: { action, ...extra } })
export const answerAgreement = (id, accept) => req(`/jobs/${id}/agreement`, { method: 'POST', body: { accept } })
export const jobStage = (id, to, extra = {}) => req(`/jobs/${id}/stage`, { method: 'POST', body: { to, ...extra } })
// Quick Job payments (server/payments.js, Paystack)
export const paymentsConfig = () => req('/payments/config')
export const myPayments = () => req('/payments/me')
export const paymentQuote = (price, currency) => req(`/payments/quote?price=${encodeURIComponent(price)}&currency=${encodeURIComponent(currency || 'NGN')}`)
export const payoutBanks = () => req('/payments/banks').then((d) => d.banks)
export const savePayout = (bankCode, accountNumber, legalName) => req('/payments/payout', { method: 'POST', body: { bankCode, accountNumber, legalName } })
export const saveLegalName = (legalName) => req('/payments/payout/legal-name', { method: 'POST', body: { legalName } })
export const confirmPayout = (code) => req('/payments/payout/confirm', { method: 'POST', body: { code } })
export const cancelPayout = () => req('/payments/payout/cancel', { method: 'POST' })
export const startCardSetup = (jobId, country) => req('/payments/card', { method: 'POST', body: { jobId, country } }).then((d) => d.url)
export const removeCard = (provider) => req(`/payments/card${provider ? `?provider=${provider}` : ''}`, { method: 'DELETE' })
// Canadian and US bank accounts are added on Stripe's own page.
export const startStripeAccount = (country) => req('/payments/stripe/account', { method: 'POST', body: { country } }).then((d) => d.url)
export const syncStripeAccount = () => req('/payments/stripe/sync', { method: 'POST' })
export const eventFunds = (id) => req(`/events/${encodeURIComponent(id)}/funds`)
export const setEventFunds = (id, body) => req(`/events/${encodeURIComponent(id)}/funds`, { method: 'PUT', body })
export const eventFundCheckout = (id, amount) => req(`/events/${encodeURIComponent(id)}/funds/checkout`, { method: 'POST', body: { amount } })
export const verifyPayment = (reference) => req('/payments/verify', { method: 'POST', body: { reference } })
export const chargeJob = (id, paymentId) => req(`/jobs/${id}/payment/charge`, { method: 'POST', body: { paymentId } })
export const checkoutJob = (id, paymentId) => req(`/jobs/${id}/payment/checkout`, { method: 'POST', body: { paymentId } }).then((d) => d.url)
export const jobDispute = (id, reason, extra = {}) => req(`/jobs/${id}/dispute`, { method: 'POST', body: { reason, ...extra } })
export const answerDispute = (id, response, photos) => req(`/jobs/${id}/dispute/respond`, { method: 'POST', body: { response, photos } })
export const proposePrice = (id, price, note) => req(`/jobs/${id}/price`, { method: 'POST', body: { price, note } })
export const answerPrice = (id, changeId, body) => req(`/jobs/${id}/price/${changeId}`, { method: 'POST', body })
export const askForChanges = (id, note) => req(`/jobs/${id}/changes`, { method: 'POST', body: { note } })
export const reportNoShow = (id) => req(`/jobs/${id}/no-show`, { method: 'POST' })
export const jobReview = (id, rating, body) => req(`/jobs/${id}/review`, { method: 'POST', body: { rating, body } })
export const userReviews = (userId) => req(`/users/${userId}/reviews`)
export const adminDisputes = () => req('/admin/disputes').then((d) => d.disputes)
export const resolveDispute = (id, body) => req(`/admin/disputes/${id}/resolve`, { method: 'POST', body: typeof body === 'string' ? { outcome: body } : body })
export const adminDispute = (id) => req(`/admin/disputes/${id}`)
export const adminFlags = () => req('/admin/flags').then((d) => d.flags)
export const clearFlag = (id) => req(`/admin/flags/${id}/clear`, { method: 'POST' })

// Services: what people can do, with proof photos and availability.
export const listServices = (params = {}) => req(`/services?${new URLSearchParams(Object.entries(params).filter(([, v]) => v))}`).then((d) => d.services)
export const myServices = () => req('/services/mine').then((d) => d.services)
export const getService = (id) => req(`/services/${id}`).then((d) => d.service)
export const createService = (body) => req('/services', { method: 'POST', body }).then((d) => d.service)
export const updateService = (id, body) => req(`/services/${id}`, { method: 'PATCH', body }).then((d) => d.service)
export const deleteService = (id) => req(`/services/${id}`, { method: 'DELETE' })
export const checkHandle = (h) => req(`/handle-check?h=${encodeURIComponent(h)}`)

export const getBell = (id) => req(`/users/${encodeURIComponent(id)}/bell`).then((d) => d.on)
export const toggleBell = (id) => req(`/users/${encodeURIComponent(id)}/bell`, { method: 'POST', body: {} }).then((d) => d.on)
export const communitySettings = (id, body) => req(`/communities/${id}/settings`, { method: 'PATCH', body }).then((d) => d.community)
export const joinRequests = (id) => req(`/communities/${id}/requests`).then((d) => d.requests)
export const answerJoinRequest = (id, userId, accept) => req(`/communities/${id}/requests/${encodeURIComponent(userId)}`, { method: 'POST', body: { accept } })
export const deleteCommunity = (id, reason) => req(`/communities/${id}`, { method: 'DELETE', body: { reason } })

// ── Dec 18 (server/dec18.js) ──
export const twoStepStatus = () => req('/admin/two-step')
export const twoStepSend = () => req('/admin/two-step/send', { method: 'POST' })
export const twoStepVerify = (code) => req('/admin/two-step/verify', { method: 'POST', body: { code } })
export const myTickets = () => req('/support/mine').then((d) => d.tickets)
export const adminTickets = (status = 'open') => req(`/admin/tickets?status=${status}`)
export const updateTicket = (id, status, reply) => req(`/admin/tickets/${id}`, { method: 'POST', body: { status, reply } })
export const notices = () => req('/notices').then((d) => d.notices)
export const readNotices = () => req('/notices/read', { method: 'POST' })
export const myVerificationRequests = () => req('/verification/requests/mine')
export const requestVerification = (body) => req('/verification/requests', { method: 'POST', body }).then((d) => d.request)
export const adminVerification = () => req('/admin/verification').then((d) => d.requests)
export const decideVerificationRequest = (id, decision, note) => req(`/admin/verification/${id}`, { method: 'POST', body: { decision, note } })
export const policies = () => req('/policies').then((d) => d.policies)
export const savePolicy = (id, title, body) => req(`/admin/policies/${id}`, { method: 'PUT', body: { title, body } })
export const adminLimits = () => req('/admin/limits').then((d) => d.limits)
export const myArchive = () => req('/posts/archive/mine').then((d) => d.posts)
export const renewPost = (id) => req(`/posts/${id}/renew`, { method: 'POST' })
export const restorePost = (id) => req(`/posts/${id}/restore`, { method: 'POST' })
// The year-in-review globe (server/globe.js).
export const myYear = (year) => req(`/me/year${year ? `?year=${year}` : ''}`)
export const globeCities = () => req('/globe')

// ── Dec 24: tickets, prices and plans, chat extras ──
const ticketsOf = (id) => `/events/${encodeURIComponent(id)}/tickets`
export const eventTickets = (id) => req(ticketsOf(id))
export const setEventTickets = (id, types) => req(ticketsOf(id), { method: 'PUT', body: { types } })
export const ticketQuote = (id, type, quantity) => req(`${ticketsOf(id)}/quote?type=${encodeURIComponent(type)}&quantity=${quantity}`)
export const buyTickets = (id, typeId, quantity) => req(`${ticketsOf(id)}/checkout`, { method: 'POST', body: { typeId, quantity } })
export const ticketsSold = (id) => req(`${ticketsOf(id)}/sold`)
export const checkInTicket = (id, code) => req(`${ticketsOf(id)}/check-in`, { method: 'POST', body: { code } })
export const eventTicketsIHold = () => req('/me/tickets').then((d) => d.events)

export const prices = () => req('/prices')
export const planCheckout = (plan, period, extra) => req('/plans/checkout', { method: 'POST', body: { plan, period, ...extra } })
export const myPlan = () => req('/me/plan')
export const saveAdSettings = (body, currency) => req(`/admin/ad-settings?currency=${currency}`, { method: 'PUT', body })
export const adminPrices = (currency = 'NGN') => req(`/admin/prices?currency=${currency}`)
export const saveAdminPrices = (list, currency = 'NGN') => req('/admin/prices', { method: 'PUT', body: { prices: list, currency } })
export const promotionOffer = () => req('/promotions/offer')

export const reactToMessage = (kind, id, emoji) => req(`/chat-messages/${kind}/${id}/reaction`, { method: 'PUT', body: { emoji } }).then((d) => d.message)
export const editMessage = (kind, id, body) => req(`/chat-messages/${kind}/${id}`, { method: 'PATCH', body: { body } }).then((d) => d.message)
export const votePoll = (id, choice) => req(`/posts/${id}/poll`, { method: 'POST', body: { choice } }).then((d) => d.poll)
export const communityMembers = (id) => req(`/communities/${id}/members`)
export const deleteMessage = (kind, id, forEveryone) => req(`/chat-messages/${kind}/${id}?for=${forEveryone ? 'everyone' : 'me'}`, { method: 'DELETE' }).then((d) => d.message)
export const deleteChatForMe = (kind, id) => req(`/chat-prefs/${kind}/${id}`, { method: 'DELETE' })
export const businessCount = (city, country) => req(`/businesses/count?${new URLSearchParams({ city, country })}`)
export const setChatPrefs = (kind, id, prefs) => req(`/chat-prefs/${kind}/${id}`, { method: 'PUT', body: prefs })
export const knownPeople = () => req('/people/known').then((d) => d.people)
export const chatPreview = (id) => req(`/communities/${id}/chat-preview`).then((d) => d.messages)

// ── Dec 24, evening: subscriptions, business team ──
export const slotCheckout = (entitlement, quantity, extra) => req('/slots/checkout', { method: 'POST', body: { entitlement, quantity, ...extra } })
export const bumpListing = (id, reward = false) => req(`/jobs/${encodeURIComponent(id)}/bump`, { method: 'POST', body: { reward } })
export const cancelPlan = (cancelled) => req('/plans/cancel', { method: 'POST', body: { cancelled } })
export const saveTicketRate = (body) => req('/admin/ticket-rates', { method: 'PUT', body })
export const removeTicketRate = (scope, ref) => req(`/admin/ticket-rates/${scope}/${encodeURIComponent(ref)}`, { method: 'DELETE' })
export const addonCheckout = (addon, extra) => req('/addons/checkout', { method: 'POST', body: { addon, ...extra } })
export const eventInsights = (id) => req(`/events/${encodeURIComponent(id)}/insights`)
export const setLook = (body) => req('/me/look', { method: 'PUT', body }).then((d) => d.user)
export const saveAdminPlans = (body) => req('/admin/plans', { method: 'PUT', body })
export const myInsights = () => req('/me/insights')
export const businessTeam = (id) => req(`/businesses/${id}/team`)
export const addToTeam = (id, userId) => req(`/businesses/${id}/team`, { method: 'POST', body: { userId } })
export const removeFromTeam = (id, userId) => req(`/businesses/${id}/team/${encodeURIComponent(userId)}`, { method: 'DELETE' })
export const businessPerformance = (id) => req(`/businesses/${id}/performance`)

// ── Dec 28: site switches (server/site-switches.js) ──
export const siteStatus = () => req('/site')
export const adminSite = () => req('/admin/site')
export const saveSite = (body) => req('/admin/site', { method: 'PUT', body })

// ── Dec 28: privacy (server/privacy.js) ──
export const setMute = (id, kind) => req(`/users/${encodeURIComponent(id)}/mute`, { method: 'PUT', body: { kind } })
export const myMutes = () => req('/me/mutes').then((d) => d.people)

// ── Dec 28: handing things over (server/handover.js) ──
export const myHandovers = () => req('/handovers').then((d) => d.handovers)
export const handoversOf = (kind, id) => req(`/handovers/${kind}/${encodeURIComponent(id)}`)
export const offerHandover = (body) => req('/handovers', { method: 'POST', body }).then((d) => d.handover)
export const cancelHandover = (id) => req(`/handovers/${id}/cancel`, { method: 'POST' })
export const answerHandover = (id, accept) => req(`/handovers/${id}/answer`, { method: 'POST', body: { accept } })
export const adminHandovers = () => req('/admin/handovers').then((d) => d.handovers)
export const decideHandover = (id, allow, note) => req(`/admin/handovers/${id}`, { method: 'POST', body: { allow, note } })

// ── Dec 28: notifications someone controls (server/alerts.js) ──
export const pushState = () => req('/push')
export const pushOn = (subscription) => req('/push', { method: 'POST', body: { subscription } })
export const pushOff = (endpoint) => req('/push/off', { method: 'POST', body: { endpoint } })
export const pushTest = () => req('/push/test', { method: 'POST' })
export const pushSaved = () => { try { return localStorage.getItem('voidaj-push-key') } catch { return null } }
export const clearNotifications = () => req('/notifications/clear', { method: 'POST' })
export const adminAlerts = () => req('/admin/alerts')
export const saveAdminAlerts = (body) => req('/admin/alerts', { method: 'PUT', body })

// ── Dec 28: notices around the site (server/site-notes.js) ──
export const siteNotes = () => req('/notes')
export const agreeNote = (id, version) => req(`/notes/${id}/agree`, { method: 'POST', body: { version } })
export const adminNotes = () => req('/admin/notes')
export const addNote = (body) => req('/admin/notes', { method: 'POST', body })
export const editNote = (id, body) => req(`/admin/notes/${id}`, { method: 'PUT', body })
export const deleteNote = (id) => req(`/admin/notes/${id}`, { method: 'DELETE' })
export const noteAgreed = (id) => req(`/admin/notes/${id}/agreed`)

// ── Dec 28: questions a few at a time (server/asks.js) ──
export const interestChoices = () => req('/interests')
export const asksHere = (place) => req(`/asks?place=${encodeURIComponent(place)}`)
export const answerAsk = (id, picked) => req(`/asks/${id}`, { method: 'POST', body: { picked } })
export const myAsks = () => req('/me/asks')
export const adminAsks = () => req('/admin/asks')
export const addAsk = (body) => req('/admin/asks', { method: 'POST', body })
export const editAsk = (id, body) => req(`/admin/asks/${id}`, { method: 'PUT', body })
export const deleteAsk = (id) => req(`/admin/asks/${id}`, { method: 'DELETE' })
export const saveInterests = (body) => req('/admin/interests', { method: 'PUT', body })

// ── Dec 28: emails to a group of members (server/mailings.js) ──
export const mailings = () => req('/admin/mailings')
export const mailingDomain = () => req('/admin/mailings/domain')
export const mailingSettings = (body) => req('/admin/mailings/settings', { method: 'PUT', body })
export const previewMailing = (body) => req('/admin/mailings/preview', { method: 'POST', body })
export const addMailing = (body) => req('/admin/mailings', { method: 'POST', body })
export const saveMailing = (id, body) => req(`/admin/mailings/${id}`, { method: 'PUT', body })
export const testMailing = (id) => req(`/admin/mailings/${id}/test`, { method: 'POST' })
export const sendMailing = (id, body) => req(`/admin/mailings/${id}/send`, { method: 'POST', body })
export const stopMailing = (id) => req(`/admin/mailings/${id}/stop`, { method: 'POST' })
export const deleteMailing = (id) => req(`/admin/mailings/${id}`, { method: 'DELETE' })

// ── Dec 28: VOIDAJ Journey (server/journey.js) ──
export const journeyLevels = () => req('/journey')
export const myJourney = () => req('/me/journey')
export const claimReward = (id) => req(`/me/journey/claim/${id}`, { method: 'POST' })
export const wearFrame = (id) => req('/me/journey/frame', { method: 'PUT', body: { id } })
export const adminJourney = () => req('/admin/journey')
export const saveJourney = (part, value) => req(`/admin/journey/${part}`, { method: 'PUT', body: { value } })
export const decideInvite = (id, body) => req(`/admin/journey/invites/${id}`, { method: 'POST', body })
export const journeyPerson = (who) => req(`/admin/journey/person?who=${encodeURIComponent(who)}`)
export const journeyAct = (id, body) => req(`/admin/journey/person/${id}`, { method: 'POST', body })

// Discount codes, renewals and plans the team gives (server/plan-money.js).
export const checkCode = (code) => req('/codes/check', { method: 'POST', body: { code } })
export const setRenewal = (body) => req('/plans/renewal', { method: 'POST', body })
export const adminCodes = () => req('/admin/codes')
export const addCode = (body) => req('/admin/codes', { method: 'POST', body })
export const switchCode = (id, on) => req(`/admin/codes/${id}`, { method: 'PUT', body: { on } })
export const givePlan = (body) => req('/admin/plan-gifts', { method: 'POST', body })
