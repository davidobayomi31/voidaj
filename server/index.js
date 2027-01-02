// ── VOIDAJ API server ────────────────────────────────────────
import 'dotenv/config'
import express from 'express'
import cookieParser from 'cookie-parser'
import crypto from 'crypto'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import q, { SEEN_DM, SEEN_GROUP, TAKE_SHOWN, lastLine,
  init, selfUser, publicUser, ACTIVE_WINDOW_MS, getUserByEmail, getUserByLogin, getUserById,
  serializeCommunity, serializePost, threadForPost,
  bumpedFirst, serializeJob, serializeChat, serializeChatMessage, serializeDm,
  serializeAd, serializeEvent, SPARK_KINDS, journey, parseJson, timeAgo,
  ROLE_RANK, STAFF_SQL, isStaff, readSettings, DEFAULT_SETTINGS, transaction,
  pool, expiryFor,
} from './db.js'
import { cleanCategory } from './categories.js'
import { cleanCountry, cleanCurrency, currencyOf, normalisePhone, isTimeZone, findCountry, DEFAULT_COUNTRY } from './countries.js'
import * as guard from './guard.js'
import { liveRoutes, endRoomsOf } from './live.js'
import { cleanPoll, pollRoutes } from './polls.js'
import { draftRoutes } from './drafts.js'
import { findCity } from './cities.js'
import { applyNoticeFilter, cleanNoticeFilter } from '../src/noticeKinds.js'
import { mapRoutes } from './map.js'
import { footerRoutes } from './footer.js'
import { paySafetyRoutes } from './pay-safety.js'
import { siteGate, siteRoutes, switchedOff, offWords } from './site-switches.js'
import { eventInsightRoutes } from './event-insights.js'
import { eventRoutes, eventRole, joinEventCircle, findByHandle, lockPlaces, isFull, fillPlaces, leaveEventCircle, removeFromEvents } from './events-extra.js'
import { geocodeEvent, placeLater } from './geocode.js'
import { jobFlowRoutes } from './jobs-flow.js'
import { noticeEmail } from './email-templates.js'
import { paymentRoutes } from './payments.js'
import { pricingRoutes, adSettings } from './pricing.js'
import { entitlementsFor, needsRoom, can, catalogue, LOOKS, DECOR } from './plans.js'
import { ticketRoutes, cleanTicketTypes, saveTicketTypes, hasTicket } from './tickets.js'
import { chatExtraRoutes, withExtras, replyTarget, prefsFor, prefView } from './chat-extras.js'
import { mailingRoutes } from './mailings.js'
import { askRoutes } from './asks.js'
import { journeyRoutes } from './journey.js'
import { noteGate, noteRoutes } from './site-notes.js'
import { alertRoutes, alertsReady, cleanAlerts, push, pushAll, mutedHere } from './alerts.js'
import { handoverRoutes, handOnAtErase } from './handover.js'
import { privacyRoutes, allows, refusal, canSeeProfile, tagRefused, quietIds, muteOf } from './privacy.js'
import { apartSql, loomTitle, titlesFor, openSql, openArgs, canSeePost, visibleSql, viewerArgs, NOT_FOLLOWERS_ONLY, privateSql, closedEvent, eventOpenSql, eventArgs } from './post-access.js'
import { stateOf } from './regions.js'
import { idCheckRoutes, deleteChecksFor } from './id-checks.js'
import { serviceRoutes } from './services.js'
import { suggestionRoutes } from './suggestions.js'
import { uniqueHandle, isHandleClash, usernameTaken, USERNAME_RE, USERNAME_RULE, CHANGE_LIMIT, nextChangeAt, tidyCity, reservedReason } from './handles.js'
import { sharedInDm, sharedInGroup } from './chat-info.js'
import { registerUsernameAdmin, recordHandle } from './usernames.js'
import { adRoutes } from './ads.js'
import { buildAnalytics } from './analytics.js'
import { textAllowed } from './content-filter.js'
import { seedIfEmpty, seedExtras, keepDemoStatuses } from './seed.js'
import { samplesShown, realUser, notBySample, realCommunity } from './samples.js'
import { hashPassword, checkPassword, issueSession, rememberSignIn, clearSession, attachUser, requireAuth } from './auth.js'
import { companionReply } from './companion.js'
import * as social from './social.js'
import { businessRoutes, businessContext, countEnquiry } from './business.js'
import { accountCareRoutes, comeBack, isBarred, deleteOwn, deleteCommunity, deleteProfile, ticketsSoldIn, purgeAllOf } from './account-care.js'
import { enforcementGate, enforcementRoutes, suspendedWords, keepBlocks, carryBlocks } from './enforcement.js'
import { emailChoiceRoutes, wantsEmail, offLink, offHeaders } from './email-choices.js'
import { founderRoutes, trackingMiddleware, audit, isFounder } from './founder.js'
import { adminSafetyRoutes, isBannedEmail } from './admin-safety.js'
import { previewRoutes } from './previews.js'
import { unlockRoutes, requireUnlock, hasUnlock, lockedMessage } from './unlocks.js'
import { dec18Routes, twoStepPassed, startLifespan, notice } from './dec18.js'
import { storeImage, cleanCover, isStoredLink, storeDataUrl, startUpload, appendChunk, finishUpload, imageInfo, loadRange, typeForExt, sweepUploads, maxBytes } from './storage.js'
import { requestLogger, errorHandler, healthHandler } from './monitoring.js'
import { VERIFICATION_IS_REAL } from './verification.js'
import globeRoutes from './globe.js'

const app = express()
// Request id on every response, and a JSON log line for every 5xx
// (server/monitoring.js).
app.use(requestLogger)
// Uploads arrive in pieces of at most 3 MB (base64 in JSON), and older
// pages may still send a photo inline, so the body limit sits above the
// default (see cleanMedia and /api/media/uploads below).
app.use(express.json({
  limit: '25mb',
  // Paystack signs the exact bytes it sent, so the webhook needs them as-is.
  verify: (req, _res, buf) => { if (/^\/api\/(paystack|resend)\/webhook/.test(req.originalUrl || '')) req.rawBody = buf },
}))
app.use(cookieParser())

// Creating the schema and seeding used to happen once at startup, when the
// server was a long-lived process. A serverless function has no startup —
// it is created and destroyed around requests — so it happens on the first
// request of each cold start instead. Every caller awaits the same promise,
// so concurrent first requests don't each try to seed.
let bootstrap = null
function ready() {
  if (!bootstrap) {
    bootstrap = (async () => {
      await init()
      await seedIfEmpty()
      await seedExtras()
    })().catch((e) => {
      bootstrap = null // let the next request retry rather than wedging forever
      throw e
    })
  }
  return bootstrap
}

// Registered before the bootstrap below, so it answers (with a 503) even
// when the database is down and the schema can't be set up.
app.get('/api/health', healthHandler(pool))

app.use(async (_req, _res, next) => {
  try { await ready(); next() } catch (e) { next(e) }
})
// What founders set each plan to give, ready for everyone sent to the app
// (publicUser and selfUser can't wait for it). If it can't be read the
// starting values are used: this must never stop anyone signing in.
app.use('/api', async (_req, _res, next) => { await catalogue().catch(() => {}); next() })
app.use(attachUser)
// Counts meaningful actions for the Founder Dashboard (server/founder.js).
app.use(trackingMiddleware(q))

// Keeping VOIDAJ from being copied (Nuel, Dec 1: "we don't want someone or
// people stealing our product"). Signed-out visitors can still open public
// pages, but scripts that announce themselves as scraping tools are turned
// away from the data, and one address reading the API very fast while
// signed out is slowed down. Members are never limited here.
const SCRAPER_UA = /python-requests|python-urllib|aiohttp|httpx|scrapy|curl\/|wget|go-http-client|java\/|okhttp|libwww|httpclient|headlesschrome|phantomjs|puppeteer|playwright|selenium|node-fetch|axios\/|undici|colly|crawler4j|petalbot|ahrefs|semrush|mj12bot|dotbot|bytespider|gptbot|ccbot|claudebot|anthropic-ai|perplexitybot|dataforseo/i
const ANON_API = { max: 240, windowMs: 60 * 1000 }
const anonHits = new Map()
app.use('/api', (req, res, next) => {
  if (req.userId || req.method !== 'GET' || !guard.limitsOn()) return next()
  // Our own schedulers (GitHub Actions' curl, Vercel cron) call these with a
  // secret; they check it themselves, so the scraper filter must not answer
  // first (it did, with a 403, which failed the payments cron every run).
  if (/^\/(cron|health)(\/|$)/.test(req.path)) return next()
  if (SCRAPER_UA.test(String(req.headers['user-agent'] || ''))) return err(res, 403, 'Sign in to VOIDAJ to see this.')
  const ip = guard.ipOf(req)
  const at = Date.now()
  const seen = (anonHits.get(ip) || []).filter((t) => at - t < ANON_API.windowMs)
  seen.push(at)
  anonHits.set(ip, seen)
  if (anonHits.size > 5000) anonHits.clear()
  if (seen.length > ANON_API.max) return err(res, 429, 'Too many requests. Sign in to keep browsing.')
  next()
})

// Admins named in ADMIN_EMAILS (comma-separated) get /admin without
// anyone editing the database. Only once that address is confirmed: by its
// emailed code, or by Google or Apple handing over the same address (which
// marks it confirmed, see socialSignIn below).
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
app.use(async (req, _res, next) => {
  const row = req.userRow
  if (row && !row.is_admin && row.email && ADMIN_EMAILS.includes(String(row.email).toLowerCase()) && row.email_confirmed_at) {
    row.is_admin = 1
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', row.id).catch(() => {})
  }
  next()
})

// Parts of the site founders have switched off, and read-only and
// maintenance mode (server/site-switches.js).
siteGate(app)
alertsReady(app)
noteGate(app)

// Communities and events the VOIDAJ team has suspended (Nuel, Dec 27). One
// gate for every route under them: only admins get through until it's lifted.
// Reading an event answers for itself below ("taken down").
app.use('/api/communities/:id', async (req, res, next) => {
  if (req.userRow?.is_admin) return next()
  const c = await q.get('SELECT suspended_at, suspended_reason, created_by FROM communities WHERE id = ? AND suspended_at IS NOT NULL', req.params.id)
  if (!c) return next()
  const why = c.suspended_reason && c.created_by === req.userId ? ` Reason: ${c.suspended_reason}` : ''
  err(res, 403, `This community is paused while the VOIDAJ team looks into it.${why}`)
})
app.use('/api/events/:id', async (req, res, next) => {
  if (req.method === 'GET' || req.userRow?.is_admin) return next()
  const e = await q.get('SELECT 1 FROM events WHERE id = ? AND (suspended_at IS NOT NULL OR removed_at IS NOT NULL)', req.params.id)
  if (!e) return next()
  err(res, 403, 'This event is paused or has been taken down by the VOIDAJ team.')
})
// An event in a private community is for its members, on every route under it
// (server/post-access.js). The pages that read one get an empty answer.
app.use('/api/events/:id', async (req, res, next) => {
  const closed = await closedEvent(req.params.id, req.userId)
  if (!closed) return next()
  if (req.method === 'GET') {
    if (req.path === '/people') return res.json({ event: null, membersOnly: { id: closed.id, name: closed.name }, organizers: [], going: [], hiddenGoing: 0, totals: null })
    if (req.path === '/tickets') return res.json({ paid: false, types: [], mine: [] })
    if (req.path === '/announcements') return res.json({ announcements: [], canSee: false, total: 0 })
  }
  err(res, 403, `Only members of ${closed.name} can see this event.`)
})

// Things the team has stopped this person from doing (server/enforcement.js).
enforcementGate(app)

// Presence. Any signed-in request counts as being around; the write is
// skipped if we already noted them in the last minute.
const SEEN_EVERY_MS = 60 * 1000
app.use(async (req, _res, next) => {
  const row = req.userRow
  if (row && (!row.last_seen_at || Date.now() - row.last_seen_at > SEEN_EVERY_MS)) {
    row.last_seen_at = Date.now()
    await q.run('UPDATE users SET last_seen_at = ? WHERE id = ?', row.last_seen_at, row.id).catch(() => {})
  }
  next()
})

const uid = (p) => `${p}-${crypto.randomUUID().slice(0, 8)}`
const now = () => Date.now()
const NEW_USER_COLORS = ['#D8A63A', '#4A90E8', '#27AE60', '#9B59B6', '#E8734A', '#4AE8D4', '#E84A8A']

const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra })

// ── Media attachments ────────────────────────────────────────────────
// Photos (compressed in the browser), GIFs, videos and voice messages.
// Rows keep only a link to each file (server/storage.js): the browser
// uploads first and sends the link. An older page may still send a file
// inline as a data URL; it is stored here and replaced by its link, so
// nothing heavy is ever saved inside a post or message row again (that is
// what used up the Supabase egress quota, Dec 11).
const MEDIA_MAX = 10
const MEDIA_TYPES = {
  image: /^image\/(jpeg|png|webp|gif)$/,
  video: /^video\/(webm|mp4|quicktime)$/,
  audio: /^audio\/(webm|ogg|mp4|mpeg)$/,
}
async function cleanMedia(list, ownerId = null, folder = 'posts') {
  if (list == null) return []
  if (!Array.isArray(list)) throw new Error('Attachments are not in a format we understand.')
  if (list.length > MEDIA_MAX) throw new Error(`Up to ${MEDIA_MAX} attachments at a time.`)
  if (list.filter((m) => m?.kind === 'video').length > 1) throw new Error('One video per post.')
  const keep = async (src, type) => {
    if (isStoredLink(src)) return src
    if (src.startsWith(`data:${type}`)) return storeDataUrl(src, folder, ownerId)
    throw new Error('That attachment didn’t upload properly. Add it again.')
  }
  return Promise.all(list.map(async (m) => {
    const kind = m?.kind
    const type = String(m?.type || '').split(';')[0]
    if (!MEDIA_TYPES[kind]?.test(type)) throw new Error('That file type isn’t supported.')
    const out = { kind, type, src: await keep(String(m?.src || ''), type) }
    if (m.poster && kind === 'video') {
      const poster = String(m.poster)
      if (isStoredLink(poster)) out.poster = poster
      else if (poster.startsWith('data:image/')) out.poster = await storeDataUrl(poster, folder, ownerId)
    }
    if (m.width) out.width = Math.round(Number(m.width)) || undefined
    if (m.height) out.height = Math.round(Number(m.height)) || undefined
    if (m.duration) out.duration = Math.round(Number(m.duration)) || undefined
    return out
  }))
}

// ── Roles + moderation history ───────────────────────────────────────
const roleIn = async (userId, communityId) =>
  (await q.get('SELECT role FROM memberships WHERE user_id = ? AND community_id = ?', userId, communityId))?.role ?? null

// Write one line to a community's moderation history.
async function logAction(communityId, actorId, action, { targetType = null, targetId = null, targetUserId = null, summary = '' } = {}) {
  await q.run(`INSERT INTO mod_log (id, community_id, actor_id, action, target_type, target_id, target_user_id, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, uid('log'), communityId, actorId, action, targetType, targetId, targetUserId, String(summary).slice(0, 240), now())
}

// ── Auth ─────────────────────────────────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase()
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) return err(res, 400, 'Enter a valid email address.')
  // The second call, with the emailed code, makes the account from what was
  // kept when the code was sent. So someone who closed the page can finish
  // later from the sign-in screen, where only their email and password are
  // known. The password is always the one sent with the code, never the kept
  // one: somebody else could have started a sign-up with this email.
  const finishing = guard.signupCodeFirst() && !!req.body?.code
  const { password } = req.body || {}
  let { name } = req.body || {}
  let birthDate = null
  let country = cleanCountry(req.body?.country) || DEFAULT_COUNTRY
  let ref = req.body?.ref
  if (!finishing) {
    if (!name?.trim()) return err(res, 400, 'Please enter your name.')
    const ageError = checkAge(req.body)
    if (ageError) return err(res, 400, ageError)
    birthDate = req.body.over16 === true ? null : String(req.body.birthDate)
  }
  if (!password || password.length < 6) return err(res, 400, 'Password must be at least 6 characters.')
  if (!(await guard.registerGuard(req, res))) return
  if (await isBannedEmail(q, email)) return err(res, 403, 'This email can’t be used on VOIDAJ.')
  if (await getUserByEmail(email)) return err(res, 409, 'You already have an account with that email. Tap Sign in, or “Forgot password?” if you can’t remember your password.', { code: 'have_account' })

  // With email set up, nothing is made until the emailed code comes back:
  // the first call keeps the sign-up and sends the code, the second (with
  // the code) makes the account.
  let confirmedNow = false
  if (guard.signupCodeFirst()) {
    if (!finishing) {
      const { sent, code } = await guard.stageSignup({ email, name: name.trim(), passwordHash: hashPassword(password), birthDate, country, ref })
      return res.json({ needsCode: true, email, sent, ...(sent || process.env.NODE_ENV === 'production' ? {} : { devCode: code }) })
    }
    const checked = await guard.checkSignupCode(email, req.body.code)
    if (checked.error) return err(res, 400, checked.error)
    const p = checked.pending
    name = name?.trim() ? name : p.name; birthDate = p.birth_date || null
    country = cleanCountry(p.country) || country; ref = p.ref || ref
    confirmedNow = true
  }

  const id = uid('u')
  const color = NEW_USER_COLORS[Math.floor(Math.random() * NEW_USER_COLORS.length)]
  for (let attempt = 0; ; attempt++) {
    try {
      await q.run(`INSERT INTO users (id, email, password_hash, name, handle, title, color, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, email, hashPassword(password), name.trim(), await uniqueHandle(name), 'New citizen of VOIDAJ', color, now())
      break
    } catch (e) { if (!isHandleClash(e) || attempt >= 4) throw e }
  }
  // The city starts empty: it's asked in onboarding rather than assumed.
  await q.run("UPDATE users SET birth_date = ?, age_confirmed_at = ?, referred_by = ?, country = ?, city = '' WHERE id = ?",
    birthDate, birthDate ? null : now(), await referrerId(ref, id), country, id)
  if (confirmedNow) {
    await q.run('UPDATE users SET email_confirmed_at = ? WHERE id = ?', now(), id)
    await guard.clearSignup(email)
  } else {
    // A code to confirm the email address (server/guard.js).
    await guard.sendEmailCode(await getUserById(id))
  }
  // A block still running on this email address comes along.
  await carryBlocks(id, email)
  issueSession(res, id)
  rememberSignIn(res, 'email')
  await recordLogin(req, id)
  res.json({ user: await selfUser(await getUserById(id)) })
})

app.post('/api/auth/register/resend', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase()
  if (!guard.signupCodeFirst()) return err(res, 400, 'Nothing to resend.')
  if (await guard.over(`signupcode:${email}`, guard.LIMITS.emailCode)) return err(res, 429, 'We’ve sent a few codes already. Please wait a while before asking for another.')
  // This was checked but never counted, so "Send a new code" had no limit.
  if (guard.limitsOn()) await guard.record(`signupcode:${email}`)
  const r = await guard.resendSignupCode(email)
  if (r.error) return err(res, 400, r.error)
  res.json({ ok: true, sent: r.sent, ...(r.sent || process.env.NODE_ENV === 'production' ? {} : { devCode: r.code }) })
})

// Age comes before anything else, and the minimum is 16 for now (Nuel,
// Nov 10: "Ask about age before anything", "Our limit is 16 for now").
const MIN_AGE = 16
function ageOn(birthDate, today = new Date()) {
  const [y, m, d] = String(birthDate).split('-').map(Number)
  let age = today.getFullYear() - y
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age -= 1
  return age
}
// Nuel, Dec 5: "make it just a tick box that I'm above 16". The tick is
// what the app sends now; a date of birth is still accepted from older
// versions of the page.
function checkAge(body) {
  if (body?.over16 === true) return null
  const birthDate = body?.birthDate
  if (!birthDate) return `Tick the box to confirm you’re ${MIN_AGE} or older.`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(birthDate || '')) || Number.isNaN(Date.parse(birthDate))) return 'Enter your date of birth.'
  const age = ageOn(birthDate)
  if (age > 120 || age < 0) return 'Enter your real date of birth.'
  if (age < MIN_AGE) return `You need to be at least ${MIN_AGE} to join VOIDAJ.`
  return null
}

// Who invited someone: their invite link carries the inviter's handle or id
// (/auth?ref=…). Nobody can refer themselves.
async function referrerId(ref, selfId) {
  const r = String(ref || '').trim().replace(/^@/, '').slice(0, 60)
  if (!r) return null
  const row = await q.get('SELECT id FROM users WHERE (id = ? OR handle = ?) AND deleted_at IS NULL', r, '@' + r)
  return row && row.id !== selfId ? row.id : null
}

// Accounts made with Google or Apple (and older ones) are asked for their
// date of birth before they can carry on. An invite link they arrived on
// counts if the account is new.
app.put('/api/me/age', requireAuth, async (req, res) => {
  const ageError = checkAge(req.body)
  if (ageError) return err(res, 400, ageError)
  if (req.body.over16 === true) await q.run('UPDATE users SET age_confirmed_at = ? WHERE id = ?', now(), req.userId)
  else await q.run('UPDATE users SET birth_date = ? WHERE id = ?', String(req.body.birthDate), req.userId)
  // Picked on the sign-up page before going to Google or Apple.
  if (cleanCountry(req.body?.country)) await q.run('UPDATE users SET country = ? WHERE id = ?', cleanCountry(req.body.country), req.userId)
  const fresh = Date.now() - (req.userRow.created_at || 0) < 24 * 60 * 60 * 1000
  if (fresh && !req.userRow.referred_by) {
    const by = await referrerId(req.body?.ref, req.userId)
    if (by) await q.run('UPDATE users SET referred_by = ? WHERE id = ?', by, req.userId)
  }
  res.json({ user: await selfUser(await getUserById(req.userId)) })
})

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {}
  const row = await getUserByLogin(email || '')
  const who = row?.id || email || ''
  if (await guard.loginBlocked(req, who)) return err(res, 429, 'Too many wrong passwords. Tap “Forgot password?” to get in now with a code by email, or wait 15 minutes.')
  if (!row || row.is_seed || row.deleted_at || !checkPassword(password || '', row.password_hash)) {
    await guard.loginFailed(req, who)
    // Someone who closed the page before typing their sign-up code has no
    // account yet. "Wrong email or password" sent them in circles; the page
    // sends a new code and opens the code step (src/pages/Auth.jsx).
    if (!row && await guard.pendingSignup(email)) return err(res, 401, 'You haven’t finished creating this account. Type the code we emailed you.', { code: 'unfinished_signup' })
    // Made with Google or Apple, so there is no password to get right (most
    // members, Dec 24). Say which button to use.
    if (row && !row.is_seed && !row.deleted_at && !row.password_hash && (row.google_sub || row.apple_sub)) {
      const label = row.google_sub ? 'Google' : 'Apple'
      return err(res, 401, `This account signs in with ${label}. Go back and tap “Continue with ${label}”, or tap “Forgot password?” to set a password.`, { code: 'use_social' })
    }
    return err(res, 401, 'Wrong email, username or password.')
  }
  if (isBarred(row)) return err(res, 403, await suspendedWords(row), { code: 'suspended' })
  await guard.loginSucceeded(req, who)
  // Signing in is how a paused account comes back.
  const { row: me, back } = await comeBack(row)
  issueSession(res, me.id, me.token_version)
  rememberSignIn(res, 'email')
  await recordLogin(req, me.id)
  res.json({ user: await selfUser(me), back })
})

// Forgot password (Nuel, Dec 3: "If someone forgot password?"). Step one
// emails a code; it always answers the same, so nobody can use it to find
// out whether an email has an account. Step two checks the code, sets the
// new password, signs out every other session and signs this one in. Works
// with an email or a username, like signing in; the code only ever goes to
// the account's own email.
//
// An account that signs in with Google or Apple, and whose email was never
// confirmed, gets no code: we can't say that inbox is theirs, and they have
// their own way in.
const canReset = (row) => !!row && !row.is_seed && !row.deleted_at && !isBarred(row) && !(!row.email_confirmed_at && (row.google_sub || row.apple_sub))
const FORGOT = { perPerson: { max: 6, windowMs: 15 * 60 * 1000 }, perAddress: { max: 60, windowMs: 15 * 60 * 1000 } }
app.post('/api/auth/forgot', async (req, res) => {
  const typed = String(req.body?.email || '').trim().toLowerCase().slice(0, 200)
  if (!/^(\S+@\S+\.\S+|@?[a-z0-9_.]{2,30})$/.test(typed)) return err(res, 400, 'Enter your email address or username.')
  const row = await getUserByLogin(typed)
  // Counted per person first: one shared Wi-Fi used to get 8 between everyone.
  const mine = `forgot:who:${row?.id || typed}`
  const address = `forgot:${guard.ipOf(req)}`
  if (await guard.over(mine, FORGOT.perPerson) || await guard.over(address, FORGOT.perAddress)) return err(res, 429, 'We’ve sent a few codes already. Use the newest one, or wait 15 minutes and try again.')
  await guard.record(mine)
  await guard.record(address)
  let dev = null
  if (canReset(row)) {
    const r = await guard.sendResetCode(row)
    if (!r.sent && process.env.NODE_ENV !== 'production') dev = r.code
  }
  res.json({ ok: true, ...(dev ? { devCode: dev } : {}) })
})

app.post('/api/auth/reset', async (req, res) => {
  const { email, code, password } = req.body || {}
  if (!password || password.length < 6) return err(res, 400, 'Password must be at least 6 characters.')
  const row = await getUserByLogin(email)
  if (!canReset(row)) return err(res, 400, 'That code isn’t right. Check the email and try again.')
  const check = await guard.checkResetCode(row, code)
  if (check.error) return err(res, 400, check.error)
  await q.run(`UPDATE users SET password_hash = ?,
    email_confirmed_at = COALESCE(email_confirmed_at, ?), token_version = COALESCE(token_version, 0) + 1 WHERE id = ?`, hashPassword(password), now(), row.id)
  // A new address asked for before the reset has to be asked for again.
  await guard.dropEmailChange(row.id)
  const { row: fresh, back } = await comeBack(await getUserById(row.id))
  await guard.loginSucceeded(req, row.id)
  issueSession(res, fresh.id, fresh.token_version)
  rememberSignIn(res, 'email')
  await recordLogin(req, fresh.id)
  res.json({ user: await selfUser(fresh), back })
})

app.post('/api/auth/logout', async (req, res) => { clearSession(res); res.json({ ok: true }) })

// ── Sign in with Google / Apple (server/social.js) ───────────────────
// Which buttons work: a provider is on once its keys are set.
app.get('/api/auth/providers', (_req, res) => res.json(social.providers()))

// Find the member this Google or Apple account belongs to: first by the
// provider's own id, then by email (an account that has confirmed the same
// address gets the provider linked to it), and otherwise make a new account.
// An address nobody confirmed doesn't tie an account to its owner.
async function socialSignIn(req, provider, profile) {
  const col = provider === 'google' ? 'google_sub' : 'apple_sub'
  let row = await q.get(`SELECT * FROM users WHERE ${col} = ?`, profile.sub)
  if (!row && profile.email) {
    row = await getUserByEmail(profile.email)
    if (row && !row.is_seed && !row.deleted_at && !row.email_confirmed_at && !isBarred(row)) {
      // With only a password, they confirm the address first and then this works.
      if (!row.google_sub && !row.apple_sub) throw new Error('There’s an account with this email that isn’t confirmed yet. Sign in with its password, or tap “Forgot password?” to confirm it’s your email. After that you can sign in this way too.')
      // Another Google or Apple account asked for this address and never
      // confirmed it. That account keeps its own way in, without the address.
      await q.run('UPDATE users SET email = NULL WHERE id = ? AND email = ? AND email_confirmed_at IS NULL', row.id, profile.email)
      row = null
    }
    if (row?.email_confirmed_at && !row.is_seed && !row.deleted_at) await q.run(`UPDATE users SET ${col} = ? WHERE id = ?`, profile.sub, row.id)
  }
  if (row && (row.is_seed || row.deleted_at)) throw new Error('That account can’t be used to sign in.')
  if (isBarred(row)) throw new Error(`${(await suspendedWords(row)).replace('ask us to look again', 'email hello@voidaj.com')}`)
  if (!row && await isBannedEmail(q, profile.email)) throw new Error('This email can’t be used on VOIDAJ.')
  if (!row && await switchedOff('signups')) throw new Error(await offWords('signups'))
  if (!row) {
    const id = uid('u')
    const name = (profile.name || profile.email?.split('@')[0] || 'New member').trim().slice(0, 80)
    const color = NEW_USER_COLORS[Math.floor(Math.random() * NEW_USER_COLORS.length)]
    for (let attempt = 0; ; attempt++) {
      try {
        await q.run(`INSERT INTO users (id, email, password_hash, name, handle, title, color, photo, ${col}, created_at, city)
          VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, '')`, id, profile.email, name, await uniqueHandle(name), 'New citizen of VOIDAJ', color, profile.photo || '', profile.sub, now())
        break
      } catch (e) { if (!isHandleClash(e) || attempt >= 4) throw e }
    }
    row = await getUserById(id)
    await carryBlocks(id, profile.email)
  }
  // Google and Apple only hand over an email they've confirmed themselves.
  if (profile.email && !row.email_confirmed_at && row.email === profile.email) {
    await q.run('UPDATE users SET email_confirmed_at = ?, email_code = NULL WHERE id = ?', now(), row.id)
    row = await getUserById(row.id)
  }
  return row
}

for (const provider of ['google', 'apple']) {
  const label = provider === 'google' ? 'Google' : 'Apple'
  app.get(`/api/auth/${provider}/start`, (req, res) => {
    if (!social.providers()[provider]) return res.redirect(`${social.baseUrl(req)}/auth?error=${encodeURIComponent(`Sign in with ${label} isn’t set up yet.`)}`)
    const state = social.newState(res, provider, social.baseUrl(req).startsWith('https://'))
    res.redirect(provider === 'google' ? social.googleAuthUrl(req, state) : social.appleAuthUrl(req, state))
  })

  // Google comes back with a GET; Apple posts a form (response_mode=form_post).
  const callback = async (req, res) => {
    const base = social.baseUrl(req)
    const input = provider === 'apple' ? { ...req.query, ...(req.body || {}) } : req.query
    const fail = (msg) => res.redirect(`${base}/auth?mode=login&error=${encodeURIComponent(msg)}`)
    if (input.error) return fail(input.error === 'access_denied' || input.error === 'user_cancelled_authorize' ? 'Sign-in was cancelled.' : `${label} sign-in didn’t finish.`)
    if (!social.providers()[provider]) return fail(`Sign in with ${label} isn’t set up yet.`)
    if (!social.checkState(req, res, provider, input.state)) return fail('That sign-in link expired. Please try again.')
    try {
      const profile = provider === 'google'
        ? await social.googleProfile(req, String(input.code || ''))
        : await social.appleProfile(req, String(input.code || ''), input.user)
      const { row, back } = await comeBack(await socialSignIn(req, provider, profile))
      issueSession(res, row.id, row.token_version)
      rememberSignIn(res, provider)
      await recordLogin(req, row.id)
      res.redirect(`${base}${row.onboarded ? `/home${back ? `?back=${back}` : ''}` : '/welcome'}`)
    } catch (e) {
      fail(e.message || `${label} sign-in didn’t finish.`)
    }
  }
  app.get(`/api/auth/${provider}/callback`, callback)
  app.post(`/api/auth/${provider}/callback`, express.urlencoded({ extended: false }), callback)
}

app.get('/api/auth/me', async (req, res) => {
  // Here often means staying signed in (server/auth.js).
  if (req.sessionIsOld) issueSession(res, req.userId, req.userRow.token_version)
  res.json({ user: req.userId ? await selfUser(req.userRow) : null })
})

// Confirm your email with the 6-digit code (server/guard.js).
app.post('/api/auth/confirm-email', requireAuth, async (req, res) => {
  const change = await guard.pendingEmail(req.userId)
  const result = change ? await guard.finishEmailChange(req.userRow, change, req.body?.code) : await guard.checkEmailCode(req.userRow, req.body?.code)
  if (result.error) return err(res, 400, result.error)
  res.json({ user: await selfUser(await getUserById(req.userId)) })
})
app.post('/api/auth/email-code', requireAuth, async (req, res) => {
  const change = await guard.pendingEmail(req.userId)
  if (!change && req.userRow.email_confirmed_at) return res.json({ ok: true, confirmed: true })
  const key = `emailcode:${req.userId}`
  if (await guard.over(key, guard.LIMITS.emailCode)) return err(res, 429, 'We’ve sent a few codes already. Please wait a while before asking for another.')
  if (guard.limitsOn()) await guard.record(key)
  const { sent } = change ? await guard.startEmailChange(req.userRow, change.email) : await guard.sendEmailCode(req.userRow)
  res.json({ ok: true, sent })
})

const PRIVACY_LEVELS = ['exact', 'city-only', 'hidden']
const MESSAGE_LEVELS = ['everyone', 'connections', 'nobody']

// Sign-in history, so "where am I logged in" and "log out others" mean
// something. It holds an IP and a user agent, so it is not kept for ever:
// rows older than LOGIN_HISTORY_DAYS are swept now and then, the way
// rate_hits prunes itself (server/guard.js).
export const LOGIN_HISTORY_DAYS = 90
async function recordLogin(req, userId) {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim()
  await q.run('INSERT INTO login_events (id, user_id, at, user_agent, ip) VALUES (?, ?, ?, ?, ?)',
    uid('login'), userId, now(), String(req.headers['user-agent'] || '').slice(0, 300), ip.slice(0, 64)).catch(() => {})
  if (Math.random() < 0.05) {
    await q.run('DELETE FROM login_events WHERE at < ?', now() - LOGIN_HISTORY_DAYS * 24 * 60 * 60 * 1000).catch(() => {})
  }
}

// Colour themes (src/dec24.css). 'mono' is the usual black and white.
const ACCENTS = ['mono', 'blue', 'violet', 'green', 'orange', 'rose']
// Only known preference keys, with the right types, are ever stored.
// `picked` is what they've chosen about emails themselves; the rest stays on
// the usual setting, so it follows the job switch (readSettings).
function cleanSettings(input, current, picked = {}) {
  if (!input || typeof input !== 'object') return null
  const next = { ...current, notify: { ...current.notify } }
  if (MESSAGE_LEVELS.includes(input.messages)) next.messages = input.messages
  for (const k of ['reduceMotion', 'largeText', 'workPrivate', 'activityPublic', 'journeyNews']) if (typeof input[k] === 'boolean') next[k] = input[k]
  if (['system', 'light', 'dark'].includes(input.theme)) next.theme = input.theme
  if (ACCENTS.includes(input.accent)) next.accent = input.accent
  if (typeof input.language === 'string' && /^[a-z]{2}$/.test(input.language)) next.language = input.language
  next.who = { ...current.who }
  for (const k of Object.keys(DEFAULT_SETTINGS.who)) if ((k === 'profile' ? ['everyone', 'members', 'connections'] : MESSAGE_LEVELS).includes(input.who?.[k])) next.who[k] = input.who[k]
  next.show = { ...current.show }
  for (const k of Object.keys(DEFAULT_SETTINGS.show)) if (typeof input.show?.[k] === 'boolean') next.show[k] = input.show[k]
  for (const k of Object.keys(DEFAULT_SETTINGS.notify)) {
    if (typeof input.notify?.[k] === 'boolean') next.notify[k] = input.notify[k]
  }
  next.email = { ...picked }
  for (const k of Object.keys(DEFAULT_SETTINGS.email)) if (typeof input.email?.[k] === 'boolean') next.email[k] = input.email[k]
  if (input.noticeFilter) next.noticeFilter = cleanNoticeFilter(input.noticeFilter)
  cleanAlerts(input, next)
  return next
}

// Portfolio pieces: capped, trimmed, and only http(s) links survive.
function cleanPortfolio(v) {
  if (!Array.isArray(v)) return null
  return v.slice(0, 12).map((p) => {
    const link = String(p?.link || '').trim()
    return {
      title: String(p?.title || '').trim().slice(0, 80),
      description: String(p?.description || '').trim().slice(0, 280),
      link: /^https?:\/\//i.test(link) ? link.slice(0, 300) : '',
    }
  }).filter((p) => p.title)
}

// Social links. Platforms take a handle (a pasted https link to the
// profile also works); website and other take a full https link, so
// nothing but an ordinary web address can end up behind a profile link.
const SOCIAL_KINDS = ['instagram', 'x', 'tiktok', 'linkedin', 'youtube', 'facebook', 'whatsapp', 'snapchat', 'website', 'other']
function cleanSocials(v) {
  if (!Array.isArray(v)) return null
  return v.slice(0, 12).map((s) => {
    const kind = SOCIAL_KINDS.includes(s?.kind) ? s.kind : null
    let value = String(s?.value || '').trim().slice(0, 300)
    if (!kind || !value) return null
    if (/^https?:\/\//i.test(value)) return { kind, value }
    if (kind === 'website' || kind === 'other') return null
    if (kind === 'whatsapp') value = value.replace(/[^0-9+]/g, '')
    else value = value.replace(/^@/, '').replace(/[^A-Za-z0-9._-]/g, '')
    return value ? { kind, value } : null
  }).filter(Boolean)
}

app.patch('/api/auth/me', requireAuth, async (req, res) => {
  const b = req.body || {}
  const cur = req.userRow
  if (b.privacy != null && !PRIVACY_LEVELS.includes(b.privacy)) return err(res, 400, 'Unknown privacy setting.')
  if (['name', 'title', 'area', 'bio', 'worksAt'].some((k) => b[k] != null && typeof b[k] !== 'string')) return err(res, 400, 'Type that in as words.')
  const portfolio = cleanPortfolio(b.portfolio)
  const socials = cleanSocials(b.socials)
  // Interests, goals and skills: short lines of text, and not endless.
  const arr = (v, fallbackJson) => JSON.stringify(Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => x.slice(0, 80)).slice(0, 50) : JSON.parse(fallbackJson))

  // Usernames are how people find and mention you, so they must be unique.
  let handle = cur.handle
  if (b.handle != null) {
    const h = String(b.handle).trim().replace(/^@/, '').toLowerCase()
    // Saving other details sends the same username back: nothing to check.
    if ('@' + h !== String(cur.handle || '').toLowerCase()) {
      if (!USERNAME_RE.test(h)) return err(res, 400, `Usernames are ${USERNAME_RULE}.`)
      if (await usernameTaken(h, cur.id)) return err(res, 409, `@${h} is already taken.`)
      const why = await reservedReason(h, cur.id)
      if (why) return err(res, 409, why)
      const next = await nextChangeAt(cur.id)
      if (next) {
        const on = new Date(next).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
        return err(res, 429, `You can change your username ${CHANGE_LIMIT.max} times in ${CHANGE_LIMIT.days} days. You can change it again on ${on}.`)
      }
      handle = '@' + h
    }
  }
  let country = cur.country || DEFAULT_COUNTRY
  if (b.country != null) {
    country = cleanCountry(b.country)
    if (!country) return err(res, 400, 'Pick a country from the list.')
  }
  // Saved in the international format (+234…, +44…), from the number and
  // the dialling code of the country picked beside it.
  let phone = cur.phone || ''
  if (b.phone != null) {
    phone = normalisePhone(b.phone, cleanCountry(b.phoneCountry) || country)
    if (phone === null) return err(res, 400, 'Enter a valid phone number.')
  }
  const settings = cleanSettings(b.settings, readSettings(cur), parseJson(cur.settings, {})?.email)
  const city = b.city != null ? (tidyCity(b.city) || cur.city) : cur.city
  let photo = cur.photo || ''
  let cover = cur.cover || ''
  try {
    if (b.photo != null) { photo = cleanCover(b.photo); if (photo === null) return err(res, 400, 'That photo link isn’t one we stored.') }
    if (b.cover != null) { cover = cleanCover(b.cover); if (cover === null) return err(res, 400, 'That photo link isn’t one we stored.') }
  } catch (e) { return err(res, 400, e.message) }
  await q.run('UPDATE users SET photo = ?, cover = ? WHERE id = ?', photo, cover, cur.id)

  await q.run(`UPDATE users SET handle=?, phone=?, settings=?, city=?, country=?, socials=? WHERE id=?`,
    handle, phone, JSON.stringify(settings ?? readSettings(cur)), city, country,
    socials ? JSON.stringify(socials) : (cur.socials || '[]'), cur.id)
  if (settings) await q.run('UPDATE users SET profile_scope = ?, summary_every = ? WHERE id = ?', settings.who.profile === 'everyone' ? '' : settings.who.profile, !settings.summary || settings.summary === 'off' ? '' : settings.summary, cur.id)
  if (handle !== cur.handle) await recordHandle({ userId: cur.id, handle, oldHandle: cur.handle, action: 'changed', actorId: cur.id })
  await q.run(`UPDATE users SET portfolio=?, name=?, title=?, area=?, bio=?, privacy=?, interests=?, goals=?, skills=?, job_skills=?, onboarded=? WHERE id=?`,
      portfolio ? JSON.stringify(portfolio) : (cur.portfolio || '[]'),
      b.name?.trim() || cur.name,
      b.title ?? cur.title,
      b.area ?? cur.area,
      b.bio ?? cur.bio,
      b.privacy ?? cur.privacy,
      arr(b.interests, cur.interests),
      arr(b.goals, cur.goals),
      arr(b.skills, cur.skills),
      arr(b.jobSkills, cur.job_skills),
      b.onboarded != null ? (b.onboarded ? 1 : 0) : cur.onboarded,
      cur.id,)
  if (b.worksAt != null) await q.run('UPDATE users SET works_at = ? WHERE id = ?', String(b.worksAt).trim().slice(0, 80), cur.id)
  if (PROFILE_TYPES.includes(b.profileType)) await q.run('UPDATE users SET profile_type = ? WHERE id = ?', b.profileType, cur.id)
  if (b.gender != null) {
    const g = cleanGender(b.gender)
    if (g === null) return err(res, 400, 'Gender can be up to 30 letters.')
    await q.run('UPDATE users SET gender = ? WHERE id = ?', g, cur.id)
  }
  if (b.genderPublic != null) await q.run('UPDATE users SET gender_public = ? WHERE id = ?', b.genderPublic ? 1 : 0, cur.id)
  res.json({ user: await selfUser(await getUserById(cur.id)) })
})
const PROFILE_TYPES = ['individual', 'creator', 'business', 'organisation']
const GENDER_CODES = ['woman', 'man', 'non-binary', 'prefer-not']
// A gender is one of the listed codes, or the person's own words (letters,
// spaces and hyphens, up to 30). Blank clears it. Returns null if invalid.
export function cleanGender(v) {
  const t = String(v ?? '').trim()
  if (!t) return ''
  if (GENDER_CODES.includes(t)) return t
  return /^[\p{L}][\p{L} '-]{0,29}$/u.test(t) ? t : null
}

// ── Settings: account, security, data (VOIDAJ-Blueprint.md §10) ─────
// Changing how you sign in always asks for the current password. A new
// address takes over once the code sent to it is typed in (confirm-email).
app.post('/api/auth/email', requireAuth, async (req, res) => {
  const { password } = req.body || {}
  const email = String(req.body?.email || '').trim().toLowerCase()
  if (req.userRow.password_hash && !checkPassword(password || '', req.userRow.password_hash)) return err(res, 401, 'That password isn’t right.')
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) return err(res, 400, 'Enter a valid email address.')
  const other = await getUserByEmail(email)
  if (other && other.id !== req.userId) return err(res, 409, 'Another account already uses that email.')
  if (email === req.userRow.email) await guard.dropEmailChange(req.userId) // keeping the one they have
  else {
    const key = `emailcode:${req.userId}`
    if (await guard.over(key, guard.LIMITS.emailCode)) return err(res, 429, 'We’ve sent a few codes already. Please wait a while before asking for another.')
    if (guard.limitsOn()) await guard.record(key)
    await guard.startEmailChange(req.userRow, email)
  }
  res.json({ user: await selfUser(await getUserById(req.userId)) })
})

app.post('/api/auth/password', requireAuth, async (req, res) => {
  const { current, next } = req.body || {}
  // An account made with Google or Apple sets its first password without one.
  if (req.userRow.password_hash && !checkPassword(current || '', req.userRow.password_hash)) return err(res, 401, 'Your current password isn’t right.')
  if (!next || next.length < 6) return err(res, 400, 'New password must be at least 6 characters.')
  // A new password signs out every other session; this one gets a fresh token.
  const version = (req.userRow.token_version || 0) + 1
  await q.run('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?', hashPassword(next), version, req.userId)
  issueSession(res, req.userId, version)
  res.json({ ok: true })
})

app.get('/api/auth/sessions', requireAuth, async (req, res) => {
  const rows = await q.all('SELECT * FROM login_events WHERE user_id = ? ORDER BY at DESC LIMIT 15', req.userId)
  res.json({ logins: rows.map((r) => ({ id: r.id, at: Number(r.at), userAgent: r.user_agent, ip: r.ip })) })
})

app.post('/api/auth/logout-others', requireAuth, async (req, res) => {
  const version = (req.userRow.token_version || 0) + 1
  await q.run('UPDATE users SET token_version = ? WHERE id = ?', version, req.userId)
  issueSession(res, req.userId, version)
  res.json({ ok: true })
})

// Everything Voidaj holds about you, as one JSON file.
app.get('/api/me/export', requireAuth, async (req, res) => {
  const id = req.userId
  const [memberships, connections, posts, comments, messages, jobs, applications, voices, events, ratings, logins, muted, handovers, businesses, agreements, answers, devices, achievements, rewards, renewals, codes, gifts] = await Promise.all([
    q.all('SELECT community_id, role, created_at FROM memberships WHERE user_id = ?', id),
    q.all('SELECT other_id, created_at FROM connections WHERE user_id = ?', id),
    q.all('SELECT id, community_id, title, body, loom_of, created_at FROM posts WHERE author_id = ?', id),
    q.all('SELECT id, post_id, body, created_at FROM comments WHERE author_id = ?', id),
    q.all('SELECT from_id, to_id, body, created_at FROM dm_messages WHERE from_id = ? OR to_id = ? ORDER BY created_at', id, id),
    q.all('SELECT * FROM jobs WHERE poster_id = ?', id),
    q.all('SELECT job_id, status, note, created_at FROM job_interests WHERE user_id = ?', id),
    q.all('SELECT name, handle, headline, sections, content, created_at FROM voices WHERE user_id = ?', id),
    q.all('SELECT * FROM events WHERE creator_id = ?', id),
    q.all('SELECT community_id, stars, review FROM ratings WHERE user_id = ?', id),
    q.all('SELECT at, user_agent, ip FROM login_events WHERE user_id = ? ORDER BY at DESC', id),
    q.all('SELECT other_id, kind, created_at FROM user_mutes WHERE user_id = ?', id),
    q.all('SELECT kind, item_id, title, from_id, to_id, status, created_at, closed_at FROM handovers WHERE from_id = ? OR to_id = ?', id, id),
    q.all('SELECT * FROM businesses WHERE owner_id = ?', id),
    q.all('SELECT note_id, version, words, at FROM note_acks WHERE user_id = ?', id),
    q.all('SELECT question_id, picked, at FROM ask_answers WHERE user_id = ?', id),
    q.all('SELECT agent, created_at FROM push_subs WHERE user_id = ?', id),
    q.all('SELECT achievement_id, points, at, revoked_at, reason FROM journey_earned WHERE user_id = ?', id),
    q.all('SELECT name, type, status, source, at, claimed_at, until, used_on, reason FROM journey_grants WHERE user_id = ?', id),
    q.all('SELECT plan, period, amount, currency, brand, last4, status, words, agreed_at FROM plan_renewals WHERE user_id = ?', id),
    q.all('SELECT c.code, u.off, u.status, u.at FROM code_uses u JOIN discount_codes c ON c.id = u.code_id WHERE u.user_id = ?', id),
    q.all('SELECT plan, days, reason, at FROM plan_gifts WHERE user_id = ?', id),
  ])
  const titled = await titlesFor(posts.map((p) => p.loom_of), id)
  for (const p of posts) p.title = titled(p.title, p.loom_of)
  // Sign-in secrets (the password, session number, linked accounts and any
  // emailed code) aren't part of the copy.
  const account = Object.fromEntries(Object.entries(req.userRow).filter(([k]) => !/^(password|token)_|_sub$|_code($|_)/.test(k)))
  res.setHeader('Content-Disposition', `attachment; filename="voidaj-data-${new Date().toISOString().slice(0, 10)}.json"`)
  res.json({ exportedAt: new Date().toISOString(), account, memberships, connections, posts, comments, messages, jobs, applications, voices, events, ratings, logins, muted, handovers, businesses, agreements, answers, devices, achievements, rewards, renewals, codes, gifts })
})

// Deleting an account removes the person: their sign-in, profile, private
// messages, memberships and votes. What they wrote in public threads stays,
// credited to "Former member", so other people's conversations still read.
// Removes an account: their sign-in, profile, private messages, memberships
// and votes. Used when someone deletes their own account and when an admin
// removes one. Returns { owes: true } (and changes nothing) while a paid job
// is unfinished.
// When an admin removes or bans someone, what they put on VOIDAJ goes too:
// their businesses and listings, events, statuses, live streams and ads. (Posts
// and takes are hidden by the caller.) Deleting your own account keeps the
// older rules in Privacy and Terms until those are changed.
async function removeOwnedContent(id) {
  for (const t of ['business_listings', 'business_follows', 'business_reviews', 'business_promotions']) {
    await q.run(`DELETE FROM ${t} WHERE business_id IN (SELECT id FROM businesses WHERE owner_id = ?)`, id)
  }
  await q.run('DELETE FROM businesses WHERE owner_id = ?', id)
  await q.run('DELETE FROM events WHERE creator_id = ?', id)
  await q.run('DELETE FROM statuses WHERE user_id = ?', id)
  await endRoomsOf(id)
  await q.run('DELETE FROM live_streams WHERE host_id = ?', id)
  await q.run('DELETE FROM ads WHERE owner_id = ?', id)
}

async function eraseAccount(id, { onlyCheck = false } = {}) {
  // Deleting the account isn't a way out of a paid job: not while someone is
  // waiting to be paid by you, you're waiting to be paid, or a job you're on
  // is still going or being looked at by the team (server/job-safety.js).
  const owes = await q.get(`SELECT 1 FROM job_payments WHERE (payer_id = ? OR payee_id = ?) AND status IN ('awaiting', 'pending', 'charging', 'due') LIMIT 1`, id, id)
    || await q.get(`SELECT 1 FROM jobs j JOIN job_agreements a ON a.job_id = j.id WHERE (j.poster_id = ? OR j.worker_id = ?) AND a.amount IS NOT NULL
      AND j.status IN ('selected', 'in_progress', 'disputed') LIMIT 1`, id, id)
  if (owes) return { owes: true }
  // Nor from people who've paid for tickets to an event still to come.
  if (await q.get(`SELECT 1 FROM purchases p JOIN events e ON e.id = p.item_id WHERE p.kind = 'ticket' AND p.status = 'paid' AND e.creator_id = ? AND e.date >= ? LIMIT 1`,
    id, new Date().toISOString().slice(0, 10))) return { owes: true, tickets: true }
  if (onlyCheck) return {}
  const { email } = await getUserById(id)
  const owned = await q.all("SELECT community_id FROM memberships WHERE user_id = ? AND role = 'owner'", id)
  // Their places at events still to come are given up, unless they paid for
  // a ticket. Who went to a past event stays as its history.
  const theirs = `user_id = ? AND event_id NOT IN (SELECT id FROM events WHERE date < ?)
    AND NOT EXISTS (SELECT 1 FROM event_tickets k WHERE k.event_id = event_rsvps.event_id AND k.user_id = event_rsvps.user_id)`
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const places = await q.all(`SELECT event_id FROM event_rsvps WHERE ${theirs} AND status = 'going'`, id, yesterday)
  let tellHeirs
  await transaction(async (t) => {
    tellHeirs = await handOnAtErase(t, id)
    // A community shouldn't lose its owner: hand it to the most senior,
    // longest-standing person left.
    for (const { community_id: cid } of owned) {
      const heir = await t.get(`SELECT user_id FROM memberships WHERE community_id = ? AND user_id <> ?
        ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END, created_at LIMIT 1`, cid, id)
      if (heir) {
        await t.run("UPDATE memberships SET role = 'owner', role_set_at = ? WHERE community_id = ? AND user_id = ?", now(), cid, heir.user_id)
        await t.run('UPDATE communities SET created_by = ? WHERE id = ? AND created_by = ?', heir.user_id, cid, id)
        await t.run(`INSERT INTO mod_log (id, community_id, actor_id, action, target_user_id, summary, created_at)
          VALUES (?, ?, ?, 'owner.left', ?, '', ?)`, uid('log'), cid, id, heir.user_id, now())
      }
    }
    for (const sql of [
      'DELETE FROM memberships WHERE user_id = ?',
      'DELETE FROM connections WHERE user_id = ? OR other_id = ?',
      'DELETE FROM dm_messages WHERE from_id = ? OR to_id = ?',
      'DELETE FROM chat_members WHERE user_id = ?',
      'DELETE FROM job_interests WHERE user_id = ?',
      'DELETE FROM voices WHERE user_id = ?',
      'DELETE FROM message_reactions WHERE user_id = ?',
      'DELETE FROM chat_prefs WHERE user_id = ?',
      'DELETE FROM votes WHERE user_id = ?',
      'DELETE FROM poll_votes WHERE user_id = ?',
      'DELETE FROM post_drafts WHERE user_id = ?',
      'DELETE FROM live_said WHERE user_id = ?',
      'DELETE FROM message_hidden WHERE user_id = ?',
      'DELETE FROM ratings WHERE user_id = ?',
      'DELETE FROM login_events WHERE user_id = ?',
      'DELETE FROM email_changes WHERE user_id = ?',
      'DELETE FROM user_mutes WHERE user_id = ? OR other_id = ?',
      'DELETE FROM push_subs WHERE user_id = ?',
      'DELETE FROM note_acks WHERE user_id = ?',
      'DELETE FROM ask_answers WHERE user_id = ?',
      'DELETE FROM mailing_sends WHERE user_id = ?',
      'DELETE FROM invite_checks WHERE user_id = ?', 'DELETE FROM journey_earned WHERE user_id = ?', 'DELETE FROM journey_grants WHERE user_id = ?',
      // The saved card token and payout details (server/payments.js).
      'DELETE FROM payment_cards WHERE user_id = ?', 'DELETE FROM plan_renewals WHERE user_id = ?', 'UPDATE code_uses SET card = NULL WHERE user_id = ?', "UPDATE plan_gifts SET reason = '' WHERE user_id = ?",
      'DELETE FROM payout_accounts WHERE user_id = ?',
      'DELETE FROM payout_changes WHERE user_id = ?',
      // The team's note on a payout check has their legal name in it.
      "UPDATE risk_flags SET detail = '' WHERE user_id = ? AND kind = 'name_mismatch'",
      // Photos of work and evidence they added to jobs (server/job-safety.js).
      'DELETE FROM job_photos WHERE user_id = ?',
      // What they put up for others to see goes with them (Nuel, Dec 20:
      // "I deleted an account but the things posted by them still shows").
      'DELETE FROM business_listings WHERE business_id IN (SELECT id FROM businesses WHERE owner_id = ?)',
      'DELETE FROM business_follows WHERE business_id IN (SELECT id FROM businesses WHERE owner_id = ?)',
      'DELETE FROM business_reviews WHERE business_id IN (SELECT id FROM businesses WHERE owner_id = ?)',
      'DELETE FROM business_promotions WHERE business_id IN (SELECT id FROM businesses WHERE owner_id = ?)',
      'DELETE FROM businesses WHERE owner_id = ?',
      'DELETE FROM ads WHERE owner_id = ?',
      'DELETE FROM statuses WHERE user_id = ?',
      'UPDATE posts SET hidden = 1 WHERE author_id = ?',
    ]) await t.run(sql, ...Array((sql.match(/\?/g) || []).length).fill(id))
    await t.run(`DELETE FROM event_rsvps WHERE ${theirs}`, id, yesterday)
    await t.run('DELETE FROM event_hosts WHERE user_id = ?', id)
    await t.run("UPDATE jobs SET status = 'closed' WHERE poster_id = ?", id)
    await t.run('DELETE FROM service_photos WHERE job_id IN (SELECT id FROM jobs WHERE poster_id = ?)', id)
    await deleteChecksFor(t, id)
    await keepBlocks(t, id, email)
    // Nothing personal survives on the row. birth_date, city, country, the
    // photos and who invited them used to be left behind; keeping someone's
    // date of birth after they have deleted their account isn't defensible.
    await t.run(`UPDATE users SET email = NULL, password_hash = NULL, google_sub = NULL, apple_sub = NULL, works_at = '', name = 'Former member', handle = NULL,
      title = '', bio = '', area = NULL, city = NULL, country = NULL, phone = '', birth_date = NULL,
      photo = '', cover = '', referred_by = NULL, last_seen_at = NULL, verified_at = NULL,
      email_confirmed_at = NULL, email_code = NULL, email_code_expires = NULL, email_code_tries = 0,
      interests = '[]', goals = '[]', skills = '[]',
      job_skills = '[]', portfolio = '[]', socials = '[]', settings = '{}', profile_scope = '', summary_every = '', id_verified = 0, photo_badge = '', plan = '', plan_until = NULL,
      paused_at = NULL, delete_after = NULL, token_version = COALESCE(token_version, 0) + 1, deleted_at = ? WHERE id = ?`, now(), id)
  })
  await tellHeirs()
  for (const p of places) await fillPlaces(p.event_id)
  // What they'd deleted and was still waiting goes for good too.
  await purgeAllOf(id)
  return { ok: true }
}

app.delete('/api/auth/me', requireAuth, async (req, res) => {
  const { password } = req.body || {}
  if (req.userRow.password_hash && !checkPassword(password || '', req.userRow.password_hash)) return err(res, 401, 'That password isn’t right.')
  const done = await eraseAccount(req.userId)
  if (done.tickets) return err(res, 400, 'People have paid for tickets to an event you’re hosting. You can delete your account once it’s over.')
  if (done.owes) return err(res, 400, 'You have a paid job that isn’t finished or paid yet. Finish it, cancel it, or wait for the VOIDAJ team to decide it, then you can delete your account.')
  clearSession(res)
  res.json({ ok: true })
})

// Report a problem: server/dec18.js (tickets, Dec 18).

// ── Admin (the CEO's view of every account) ───────────────────────────
// Admins also confirm an emailed code before the dashboard answers
// (server/dec18.js); the code routes themselves are open to them.
const requireAdmin = (req, res, next) => {
  if (!req.userRow?.is_admin) return err(res, 403, 'Only admins can see this.')
  if (!req.path.startsWith('/api/admin/two-step') && !twoStepPassed(req)) return err(res, 403, 'Confirm the code we emailed you first.', { code: 'two_step' })
  next()
}

async function adminUsers() {
  const rows = await q.all(`SELECT u.*,
      (SELECT COUNT(*)::int FROM memberships m WHERE m.user_id = u.id) AS n_communities,
      (SELECT COUNT(*)::int FROM posts p WHERE p.author_id = u.id) AS n_posts,
      (SELECT COUNT(*)::int FROM jobs j WHERE j.poster_id = u.id) AS n_jobs
    FROM users u WHERE u.deleted_at IS NULL ORDER BY u.created_at DESC NULLS LAST`)
  return rows.map((u) => ({
    id: u.id, name: u.name, handle: u.handle, email: u.email || '', phone: u.phone || '',
    city: u.city || '', area: u.area || '', joinedAt: u.created_at, lastActiveAt: u.last_seen_at,
    idVerified: !!u.id_verified, onboarded: !!u.onboarded, sample: !!u.is_seed, admin: !!u.is_admin,
    suspended: !!u.suspended_at && !u.paused_at, suspendedReason: u.suspended_reason || '', suspendedUntil: Number(u.suspended_until) || null,
    paused: !!u.paused_at, leaving: Number(u.delete_after) || null,
    communities: u.n_communities, posts: u.n_posts, jobsPosted: u.n_jobs,
    // For the dashboard's avatars; old inline photos are too big to list.
    color: u.color || '', photo: u.photo && u.photo.length < 600 ? u.photo : '',
  }))
}

app.get('/api/admin/users', requireAuth, requireAdmin, async (_req, res) => {
  res.json({ users: await adminUsers() })
})

// An admin removes an account (Nuel, Nov 27: "there are some accounts I'd
// like deleted"). Their posts and takes are taken down too, since this is
// for fake and spam accounts. Admins can't be removed from here.
app.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const row = await getUserById(req.params.id)
  if (!row || row.deleted_at) return err(res, 404, 'That account is already gone.')
  if (row.id === req.userId) return err(res, 400, 'Delete your own account from Settings.')
  if (row.is_admin) return err(res, 400, 'Take away their admin role before removing this account.')
  await q.run('UPDATE posts SET hidden = 1 WHERE author_id = ?', row.id)
  await q.run('UPDATE comments SET hidden = 1 WHERE author_id = ?', row.id)
  const done = await eraseAccount(row.id)
  if (!done.owes) await removeOwnedContent(row.id)
  if (done.tickets) return err(res, 400, 'People have paid for tickets to an event this account is hosting. Settle those first.')
  if (done.owes) return err(res, 400, 'This account has a paid job that isn’t finished. Settle it under Disputes first.')
  await audit(q, req, 'member.removed', `${row.name} (${row.id})`)
  res.json({ ok: true })
})

// The Admin dashboard's first screen (Nuel, Dec 1: "a new admin dashboard
// display", desktop and mobile): what's waiting for an admin, and how much
// there is on VOIDAJ. One request so the overview loads at once.
const SEEDLESS = (col) => `${col} NOT IN (SELECT id FROM users WHERE COALESCE(is_seed, 0) = 1)`
app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  const n = async (sql, ...args) => Number((await q.get(sql, ...args))?.n || 0)
  const week = Date.now() - 7 * 24 * 3600 * 1000
  const [ids, ads, disputes, flags, reports, handovers, tickets, posts, postsWeek, events, communities, businesses, jobs] = await Promise.all([
    n("SELECT COUNT(*) AS n FROM id_checks WHERE status = 'pending'"),
    n("SELECT COUNT(*) AS n FROM ads WHERE status = 'pending'"),
    n("SELECT COUNT(*) AS n FROM job_disputes WHERE status = 'open'"),
    n('SELECT COUNT(*) AS n FROM risk_flags WHERE cleared_at IS NULL'),
    n("SELECT COUNT(*) AS n FROM reports WHERE status = 'open' AND community_id = 'site'"),
    n("SELECT COUNT(*) AS n FROM handovers WHERE status = 'review'"),
    // "Report a problem" and appeals not yet marked fixed.
    n("SELECT COUNT(*) AS n FROM support_requests WHERE COALESCE(status, 'open') = 'open'"),
    // Real content only: sample accounts' posts, events, businesses and jobs,
    // and the built-in communities, are left out (always, whatever
    // SHOW_SAMPLES says), like the user counts on the dashboards.
    n(`SELECT COUNT(*) AS n FROM posts WHERE COALESCE(hidden, 0) = 0 AND ${SEEDLESS('author_id')}`),
    n(`SELECT COUNT(*) AS n FROM posts WHERE COALESCE(hidden, 0) = 0 AND created_at > ? AND ${SEEDLESS('author_id')}`, week),
    n(`SELECT COUNT(*) AS n FROM events WHERE ${SEEDLESS('creator_id')}`),
    n('SELECT COUNT(*) AS n FROM communities WHERE created_by IS NOT NULL'),
    n(`SELECT COUNT(*) AS n FROM businesses WHERE ${SEEDLESS('owner_id')}`),
    n(`SELECT COUNT(*) AS n FROM jobs WHERE status = 'open' AND ${SEEDLESS('poster_id')}`),
  ])
  res.json({
    waiting: { ids, ads, disputes: disputes + flags, reports, handovers, tickets },
    content: { posts, postsWeek, events, communities, businesses, jobs },
  })
})

// Reports on jobs and people, for the VOIDAJ team (Admin → Safety →
// Reports). Grouped by what was reported, newest first, open ones on top.
app.get('/api/admin/reports', requireAuth, requireAdmin, async (_req, res) => {
  const rows = await q.all("SELECT * FROM reports WHERE community_id = 'site' ORDER BY (status = 'open') DESC, created_at DESC LIMIT 300")
  const groups = new Map()
  for (const r of rows) {
    const k = `${r.target_type}:${r.target_id}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(r)
  }
  const out = []
  for (const [, list] of groups) {
    const r = list[0]
    let target = null
    if (r.target_type === 'job') {
      const j = await q.get('SELECT id, title, status, poster_id, description FROM jobs WHERE id = ?', r.target_id)
      if (j) target = { id: j.id, title: j.title, status: j.status, about: (j.description || '').slice(0, 200), owner: publicUser(await getUserById(j.poster_id)) }
    } else {
      const u = await getUserById(r.target_id)
      if (u) target = { ...publicUser(u), deleted: !!u.deleted_at, joinedAt: u.created_at }
    }
    out.push({
      key: `${r.target_type}:${r.target_id}`, targetType: r.target_type, targetId: r.target_id, target,
      open: list.some((x) => x.status === 'open'), count: list.length,
      reports: await Promise.all(list.map(async (x) => ({ id: x.id, reason: x.reason, status: x.status, action: x.action, createdAt: Number(x.created_at), reporter: publicUser(await getUserById(x.reporter_id)) }))),
    })
  }
  res.json({ groups: out })
})

// Deal with a report: 'resolve' (handled), 'dismiss' (nothing wrong), or
// 'remove_job' (take the listing down, which also resolves it). Every open
// report on the same thing is closed together.
app.post('/api/admin/reports/:id', requireAuth, requireAdmin, async (req, res) => {
  const action = req.body?.action
  if (!['resolve', 'dismiss', 'remove_job'].includes(action)) return err(res, 400, 'Pick resolve, dismiss or remove the job.')
  const r = await q.get("SELECT * FROM reports WHERE id = ? AND community_id = 'site'", req.params.id)
  if (!r) return err(res, 404, 'Report not found.')
  if (action === 'remove_job') {
    if (r.target_type !== 'job') return err(res, 400, 'That report isn’t about a job.')
    await q.run("UPDATE jobs SET status = 'removed', status_at = ? WHERE id = ?", now(), r.target_id)
  }
  await q.run("UPDATE reports SET status = ?, action = ?, resolved_at = ?, resolver_id = ? WHERE community_id = 'site' AND target_type = ? AND target_id = ? AND status = 'open'",
    action === 'dismiss' ? 'dismissed' : 'resolved', action, now(), req.userId, r.target_type, r.target_id)
  await audit(q, req, `report.${action}`, `${r.target_type} ${r.target_id}`)
  res.json({ ok: true })
})

// Suspend, ban and take down (Dec 3, server/admin-safety.js).
adminSafetyRoutes(app, { q, requireAuth, requireAdmin, err, audit, eraseAccount, removeOwnedContent, publicUser, getUserById })

// The Founder Dashboard's numbers, money, exports and access (Dec 3).
founderRoutes(app, { q, requireAuth, requireAdmin, err, publicUser })
// Referral unlocks: the tiers, where you stand, and the custom title.
unlockRoutes(app, { requireAuth, requireAdmin, err, publicUser, audit })

// Growth and usage numbers for the Admin → Analytics tab.
app.get('/api/admin/analytics', requireAuth, requireAdmin, async (_req, res) => {
  res.json(await buildAnalytics(q))
})

// The same list as a spreadsheet file. Cells that start with = + - @ are
// prefixed with ' so Excel/Sheets show them as text instead of running them.
app.get('/api/admin/users.csv', requireAuth, requireAdmin, async (req, res) => {
  const day = (ts) => (ts ? new Date(ts).toISOString().slice(0, 10) : '')
  // Phone numbers are validated to digits, spaces and + ( ) - on save, so
  // they can't hold a formula and keep their leading +.
  const cell = (v, trusted = false) => {
    let t = String(v ?? '')
    if (!trusted && /^[=+\-@\t\r]/.test(t)) t = `'${t}`
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  const head = ['Name', 'Username', 'Email', 'Phone', 'City', 'Area', 'Joined', 'Last active', 'ID verified', 'Finished sign-up', 'Communities', 'Posts', 'Jobs posted', 'Sample account']
  await audit(q, req, 'export.members', 'members CSV')
  const lines = (await adminUsers()).map((u) => [u.name, u.handle, u.email, [u.phone], u.city, u.area, day(u.joinedAt), day(u.lastActiveAt),
    u.idVerified ? 'yes' : 'no', u.onboarded ? 'yes' : 'no', u.communities, u.posts, u.jobsPosted, u.sample ? 'yes' : 'no'].map((v) => (Array.isArray(v) ? cell(v[0], true) : cell(v))).join(','))
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="voidaj-users-${new Date().toISOString().slice(0, 10)}.csv"`)
  res.send('\uFEFF' + [head.join(','), ...lines].join('\r\n'))
})

// Company accounts: which login controls each service the company uses.
// Plain text fields only; the page and this check both refuse anything
// that looks like a password.
const ACCOUNT_FIELDS = { service: 80, purpose: 200, login: 160, url: 300, owner: 120, plan: 120, notes: 600 }
function cleanAccount(b = {}) {
  const out = {}
  for (const [k, max] of Object.entries(ACCOUNT_FIELDS)) out[k] = String(b[k] ?? '').trim().slice(0, max)
  if (out.url && !/^https?:\/\//i.test(out.url)) out.url = `https://${out.url}`
  return out
}
const looksLikePassword = (a) => /\b(pass(word)?|pwd|pin)\s*[:=]/i.test(`${a.login} ${a.notes} ${a.plan}`)
const accountOut = (r) => ({ id: r.id, service: r.service, purpose: r.purpose, login: r.login, url: r.url, owner: r.owner, plan: r.plan, notes: r.notes, updatedAt: r.updated_at })

app.get('/api/admin/accounts', requireAuth, requireAdmin, async (_req, res) => {
  res.json({ accounts: (await q.all('SELECT * FROM company_accounts ORDER BY lower(service)')).map(accountOut) })
})
app.post('/api/admin/accounts', requireAuth, requireAdmin, async (req, res) => {
  const a = cleanAccount(req.body)
  if (!a.service) return err(res, 400, 'Give the service a name.')
  if (looksLikePassword(a)) return err(res, 400, 'Passwords don’t go here. Keep them in your password manager.')
  const id = uid('acct')
  await q.run('INSERT INTO company_accounts (id, service, purpose, login, url, owner, plan, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, a.service, a.purpose, a.login, a.url, a.owner, a.plan, a.notes, now(), now())
  res.json({ account: accountOut(await q.get('SELECT * FROM company_accounts WHERE id = ?', id)) })
})
app.patch('/api/admin/accounts/:id', requireAuth, requireAdmin, async (req, res) => {
  const a = cleanAccount(req.body)
  if (!a.service) return err(res, 400, 'Give the service a name.')
  if (looksLikePassword(a)) return err(res, 400, 'Passwords don’t go here. Keep them in your password manager.')
  const r = await q.run('UPDATE company_accounts SET service=?, purpose=?, login=?, url=?, owner=?, plan=?, notes=?, updated_at=? WHERE id=?',
    a.service, a.purpose, a.login, a.url, a.owner, a.plan, a.notes, now(), req.params.id)
  if (!r.changes) return err(res, 404, 'That account isn’t listed any more.')
  res.json({ account: accountOut(await q.get('SELECT * FROM company_accounts WHERE id = ?', req.params.id)) })
})
app.delete('/api/admin/accounts/:id', requireAuth, requireAdmin, async (req, res) => {
  await q.run('DELETE FROM company_accounts WHERE id = ?', req.params.id)
  res.json({ ok: true })
})

// The old one-tap badge. ID checks are reviewed by a person now
// (server/id-checks.js: POST /api/verification), so this route no longer
// hands anything out.
app.post('/api/auth/verify-id', requireAuth, (_req, res) =>
  err(res, 410, 'Send a photo of your ID from Settings → Verification instead.'))

// ── Communities ──────────────────────────────────────────────────────
app.get('/api/communities', async (req, res) => {
  const rows = await q.all(`SELECT * FROM communities c WHERE (c.expires_at IS NULL OR c.expires_at > ?) AND ${req.userRow?.is_admin ? 'TRUE' : 'c.suspended_at IS NULL'} AND ${realCommunity('c')}`, now())
  res.json({ communities: await Promise.all(rows.map((c) => serializeCommunity(c, req.userId))) })
})

app.get('/api/communities/:id', async (req, res) => {
  const row = await q.get(`SELECT * FROM communities c WHERE c.id = ? AND ${realCommunity('c')}`, req.params.id)
  if (!row) return err(res, 404, 'Community not found.')
  res.json({ community: await serializeCommunity(row, req.userId) })
})

// Start a community. Whoever starts it moderates it.
const COMMUNITY_ICONS = ['community', 'users', 'briefcase', 'camera', 'code', 'store', 'leaf', 'book', 'megaphone', 'heart', 'globe', 'star', 'wrench', 'smile']
const COMMUNITY_ACCENTS = ['#C0342A', '#1F5FA8', '#1B7F3B', '#6B3FA0', '#B45309', '#0F6E6E', '#8A5D0B', '#A8306A']
const cleanList = (v, max, len) => (Array.isArray(v) ? v : [])
  .map((x) => String(x).trim().slice(0, len)).filter(Boolean).slice(0, max)

// Starting one is a referral unlock (Local Voice, server/unlocks.js);
// joining stays open to everyone.
app.post('/api/communities', requireAuth, guard.requireConfirmed, requireUnlock('start-community'), needsRoom('communities'), async (req, res) => {
  const b = req.body || {}
  const name = String(b.name || '').trim().slice(0, 60)
  if (name.length < 3) return err(res, 400, 'Give the community a name (at least 3 letters).')
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'community'
  const id = `${slug}-${crypto.randomUUID().slice(0, 4)}`
  const scope = b.scope === 'global' ? 'global' : 'local'
  const city = scope === 'global' ? 'Global' : (String(b.city || req.userRow.city || '').trim().slice(0, 40) || 'Local')
  const accent = COMMUNITY_ACCENTS.includes(b.accent) ? b.accent : COMMUNITY_ACCENTS[0]
  const icon = COMMUNITY_ICONS.includes(b.icon) ? b.icon : 'community'
  const tags = cleanList(b.tags, 6, 24).map((t) => t.toLowerCase())
  const rules = cleanList(b.rules, 8, 160)
  if (!rules.some((r) => /charter/i.test(r))) rules.push('Follow the VOIDAJ Charter at all times.')
  let cover
  try { cover = cleanCover(b.cover) } catch (e) { return err(res, 400, e.message) }
  if (cover === null) return err(res, 400, 'That cover photo can’t be used. Upload it again.')
  await q.run(`INSERT INTO communities (id, name, tagline, description, scope, city, accent, icon, tags, rules, member_count, trending, created_by, created_at, cover)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)`,
    id, name, String(b.tagline || '').trim().slice(0, 120), String(b.description || '').trim().slice(0, 1000),
    scope, city, accent, icon, JSON.stringify(tags), JSON.stringify(rules), req.userId, now(), cover)
  await q.run('UPDATE communities SET category = ?, country = ?, expires_at = ? WHERE id = ?', cleanCategory(b.category), req.userRow.country || DEFAULT_COUNTRY, expiryFor(b.keepFor), id)
  if (b.needsApproval) await q.run('UPDATE communities SET needs_approval = 1 WHERE id = ?', id)
  await q.run('UPDATE communities SET chat_off = ?, staff_posts = ?, preview_from = 0 WHERE id = ?', b.chatOff ? 1 : 0, b.staffPosts ? 1 : 0, id)
  await q.run("INSERT INTO memberships (user_id, community_id, role, created_at) VALUES (?, ?, 'owner', ?)", req.userId, id, now())
  await logAction(id, req.userId, 'community.created', { summary: name })
  const row = await q.get('SELECT * FROM communities WHERE id = ?', id)
  res.json({ community: await serializeCommunity(row, req.userId), user: await selfUser(await getUserById(req.userId)) })
})

// Moderators can add rules of their own. They sit beside the community's
// standing rules rather than replacing them.
app.put('/api/communities/:id/mod-rules', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Community not found.')
  if (!isStaff(await roleIn(req.userId, row.id))) return err(res, 403, 'Only moderators can change the rules.')
  const rules = cleanList(req.body?.rules, 10, 160)
  await q.run('UPDATE communities SET mod_rules = ? WHERE id = ?', JSON.stringify(rules), row.id)
  await logAction(row.id, req.userId, 'rules.updated', { summary: rules.length ? rules.join(' · ') : 'Cleared the moderators’ rules' })
  res.json({ community: await serializeCommunity(await q.get('SELECT * FROM communities WHERE id = ?', row.id), req.userId) })
})

// Owners, admins and moderators can change the community's cover photo.
app.put('/api/communities/:id/photo', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Community not found.')
  if (!isStaff(await roleIn(req.userId, row.id))) return err(res, 403, 'Only moderators can change the picture.')
  let photo
  try { photo = cleanCover(req.body?.photo) } catch (e) { return err(res, 400, e.message) }
  if (photo === null) return err(res, 400, 'That picture can’t be used. Upload it again.')
  await q.run('UPDATE communities SET photo = ? WHERE id = ?', photo, row.id)
  await logAction(row.id, req.userId, 'photo.updated', { summary: photo ? 'Changed the community picture' : 'Removed the community picture' })
  res.json({ community: await serializeCommunity({ ...row, photo }, req.userId) })
})
app.put('/api/communities/:id/cover', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Community not found.')
  if (!isStaff(await roleIn(req.userId, row.id))) return err(res, 403, 'Only moderators can change the cover photo.')
  let cover
  try { cover = cleanCover(req.body?.cover) } catch (e) { return err(res, 400, e.message) }
  if (cover === null) return err(res, 400, 'That cover photo can’t be used. Upload it again.')
  await q.run('UPDATE communities SET cover = ? WHERE id = ?', cover, row.id)
  await logAction(row.id, req.userId, 'cover.updated', { summary: cover ? 'Changed the cover photo' : 'Removed the cover photo' })
  res.json({ community: await serializeCommunity(await q.get('SELECT * FROM communities WHERE id = ?', row.id), req.userId) })
})

// ── Photo uploads ────────────────────────────────────────────────────
// Takes a photo the browser has already shrunk (a data URL) and returns a
// link to store as a cover. With Supabase Storage set up the photo goes to
// the bucket; locally without it, the data URL comes straight back.
// Far more than anyone posting by hand needs, and a stop for a script
// filling the storage.
const UPLOADS = { max: 200, windowMs: 60 * 60 * 1000 }
async function uploadAllowed(req, res) {
  const key = `upload:${req.userId}`
  if (await guard.over(key, UPLOADS)) { err(res, 429, 'That’s a lot of uploads. Try again in a while.'); return false }
  await guard.record(key)
  return true
}
const UPLOAD_FOLDERS = { badge: 'badges', community: 'communities', event: 'events', avatar: 'avatars', 'profile-cover': 'profile-covers', 'business-logo': 'business-logos', 'business-cover': 'business-covers', listing: 'listings' }
app.post('/api/uploads', requireAuth, async (req, res) => {
  const folder = UPLOAD_FOLDERS[req.body?.kind]
  if (!folder) return err(res, 400, 'Unknown upload type.')
  if (!(await uploadAllowed(req, res))) return
  try {
    res.json({ url: await storeImage(req.body?.image, folder, req.userId) })
  } catch (e) { err(res, 400, e.message) }
})

// Uploads the browser makes before it posts (photos, GIFs, videos, voice
// notes). start → then either a direct upload to Supabase Storage through
// the signed link it returns, or pieces of at most 3 MB to /chunk → finish.
// The post or message then carries only the link (server/storage.js).
const MEDIA_FOLDERS = { post: 'posts', message: 'messages', chat: 'chats', status: 'statuses', ticket: 'tickets', verification: 'verification', ad: 'ads' }
// The largest video this server takes right now (50 MB with cloud storage,
// 25 MB through the database), so the picker can say no before the person
// writes their post instead of failing at Post.
app.get('/api/media/limits', requireAuth, (req, res) => {
  res.json({ videoMaxBytes: maxBytes('video'), gifMaxBytes: maxBytes('image', 'image/gif') })
})
app.post('/api/media/uploads', requireAuth, async (req, res) => {
  if (!(await uploadAllowed(req, res))) return
  try {
    res.json(await startUpload({ type: req.body?.type, size: req.body?.size, folder: MEDIA_FOLDERS[req.body?.for] || 'posts', ownerId: req.userId, fallback: !!req.body?.fallback }))
  } catch (e) { err(res, 400, e.message) }
})
app.post('/api/media/uploads/:id/chunk', requireAuth, async (req, res) => {
  try { res.json(await appendChunk(req.params.id, req.userId, req.body?.data)) } catch (e) { err(res, 400, e.message) }
})
app.post('/api/media/uploads/:id/finish', requireAuth, async (req, res) => {
  try { res.json(await finishUpload(req.params.id, req.userId)) } catch (e) { err(res, 400, e.message) }
})

// Files kept in the database (see storage.js). Links never change, so
// browsers and Vercel's CDN keep them for a year (s-maxage is what lets the
// CDN cache a function's answer), and each file leaves the database about
// once instead of on every view. Videos and voice notes are answered in
// ranges of at most 4 MB (Vercel caps a response at 4.5 MB, and phones ask
// for videos in ranges anyway).
const RANGE_MAX = 4 * 1024 * 1024
app.get('/api/images/:file', async (req, res) => {
  const m = /^([0-9a-f-]{36})\.([a-z0-9]{2,4})$/.exec(req.params.file)
  const info = m && typeForExt(m[2]) && await imageInfo(m[1]).catch(() => null)
  if (!info) return err(res, 404, 'File not found.')
  const size = Number(info.size)
  res.set('Content-Type', info.type)
  // Never read as anything but the file it is, and never run as a page.
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Content-Security-Policy', "default-src 'none'; sandbox")
  res.set('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable')
  res.set('Accept-Ranges', 'bytes')
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''))
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    let end = range[1] && range[2] ? Number(range[2]) : size - 1
    if (start >= size || start > end) { res.set('Content-Range', `bytes */${size}`); return res.status(416).end() }
    end = Math.min(end, size - 1, start + RANGE_MAX - 1)
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`)
    return res.send(await loadRange(m[1], start, end - start + 1))
  }
  if (size > RANGE_MAX) {
    // Too big for one answer: send the first part as a range; players carry on from there.
    res.status(206).set('Content-Range', `bytes 0-${RANGE_MAX - 1}/${size}`)
    return res.send(await loadRange(m[1], 0, RANGE_MAX))
  }
  res.send(await loadRange(m[1], 0, size))
})

// ── Events ───────────────────────────────────────────────────────────
// Not suspended, and not in a community that is.
// Events by someone who paused their account, is leaving, or was suspended
// stay off the lists too, like their posts, jobs and businesses (Dec 28: the
// events were still there). The event's own page still opens for people going.
const HOST_HERE = "(COALESCE(creator_id, '') NOT IN (SELECT id FROM users WHERE deleted_at IS NOT NULL OR suspended_at IS NOT NULL))"
const OPEN_EVENT = `(suspended_at IS NULL AND ${HOST_HERE} AND (community_id IS NULL OR community_id NOT IN (SELECT id FROM communities WHERE suspended_at IS NOT NULL)))`
app.get('/api/events', async (req, res) => {
  const { community } = req.query
  const today = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10) // a day's grace, for people behind UTC
  // Events past their "keep up" time are taken down from the lists.
  const rows = community
    ? await q.all(`SELECT * FROM events WHERE community_id = ? AND suspended_at IS NULL AND ${HOST_HERE} AND (expires_at IS NULL OR expires_at > ?) AND ${eventOpenSql()} ORDER BY date, created_at`, community, now(), ...eventArgs(req.userId))
    // What's coming up first, then the latest that have passed. The 50 oldest
    // were picked before, so after 50 events new ones would never have shown.
    : (await q.all(`SELECT * FROM events WHERE (expires_at IS NULL OR expires_at > ?) AND ${OPEN_EVENT} AND ${eventOpenSql()}
        ORDER BY (date < ?), CASE WHEN date < ? THEN NULL ELSE date END, date DESC, created_at LIMIT 200`, now(), ...eventArgs(req.userId), today, today))
      .sort((a, b) => a.date.localeCompare(b.date) || Number(a.created_at) - Number(b.created_at))
  res.json({ events: rows.map(serializeEvent) })
})

// Upcoming events with a place on the map, near a point. Each call also
// looks up a couple of events that haven't been placed yet, so older ones
// fill in over time.
app.get('/api/events/map', async (req, res) => {
  placeLater('events', async () => {
    const todo = await q.all("SELECT id FROM events WHERE geo_q IS NULL AND COALESCE(format, 'in-person') <> 'online' AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT 2", now())
    for (const t of todo) await geocodeEvent(t.id)
  })
  const today = new Date().toISOString().slice(0, 10)
  const rows = await q.all(`SELECT * FROM events WHERE lat IS NOT NULL AND date >= ? AND COALESCE(invite_only, 0) = 0 AND ${OPEN_EVENT}
    AND (expires_at IS NULL OR expires_at > ?) AND ${eventOpenSql()} ORDER BY date LIMIT 200`, today, now(), ...eventArgs(req.userId))
  res.json({ events: rows.map(serializeEvent) })
})

// Events can be for everyone ('public'), the creator's city ('city'), or
// one community they belong to ('community'), the same as posts.
const EVENT_FORMATS = ['in-person', 'online', 'hybrid']

// Event Circle (Events note): a group chat for the people going, made with
// the event. The creator is in it from the start; going adds you.
async function createEventCircle(eventId, title, creatorId) {
  const id = uid('gc')
  await q.run('INSERT INTO chats (id, name, description, community_id, creator_id, created_at, event_id) VALUES (?, ?, ?, NULL, ?, ?, ?)',
    id, `${title.slice(0, 60)} · Event Circle`, 'For everyone going to this event.', creatorId, now(), eventId)
  await q.run('INSERT INTO chat_members (chat_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', id, creatorId, now())
  return id
}
async function createEvent(req, res, audience, communityId) {
  let city = ''
  if (audience === 'community') {
    const community = await q.get('SELECT id, city FROM communities WHERE id = ? AND suspended_at IS NULL', communityId)
    if (!community) return err(res, 404, 'Community not found.')
    const member = await q.get('SELECT 1 FROM memberships WHERE user_id = ? AND community_id = ?', req.userId, community.id)
    if (!member) return err(res, 403, 'Join the community to create an event in it.')
    city = community.city || ''
  } else {
    city = (await getUserById(req.userId))?.city || ''
  }
  const b = req.body || {}
  const title = String(b.title || '').trim().slice(0, 100)
  if (title.length < 3) return err(res, 400, 'Give the event a title.')
  const date = String(b.date || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return err(res, 400, 'Pick a date for the event.')
  // A day's grace: it can still be yesterday here when it's today for them.
  if (date < new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)) return err(res, 400, 'That date has passed. Pick today or later.')
  let cover
  try { cover = cleanCover(b.cover) } catch (e) { return err(res, 400, e.message) }
  if (cover === null) return err(res, 400, 'That cover photo can’t be used. Upload it again.')
  const format = EVENT_FORMATS.includes(b.format) ? b.format : 'in-person'
  const capacity = Number.isInteger(Number(b.capacity)) && Number(b.capacity) > 0 ? Math.min(Number(b.capacity), 100000) : null
  // Tickets and co-organisers are checked before anything is saved.
  let tickets = []
  try { if (b.tickets?.length) tickets = cleanTicketTypes(b.tickets) } catch (e) { return err(res, 400, e.message) }
  const cohosts = []
  for (const h of cleanList(b.cohosts, 8, 40)) {
    const person = await findByHandle(h)
    if (!person || await guard.eitherBlocked(req.userId, person.id)) return err(res, 400, `No one has the username ${h.startsWith('@') ? h : `@${h}`}.`)
    const no = await refusal(person, req.userId, 'invites')
    if (no) return err(res, 403, no)
    if (person.id !== req.userId) cohosts.push(person.id)
  }
  if (!(await guard.writeGuard(req, res))) return
  const id = uid('ev')
  await q.run(`INSERT INTO events (id, community_id, creator_id, title, date, time, venue, description, attending, created_at, cover, audience, city)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`, id, audience === 'community' ? communityId : null, req.userId, title, date,
    String(b.time || '').trim().slice(0, 20), String(b.venue || '').trim().slice(0, 200), String(b.description || '').trim().slice(0, 600), now(), cover,
    audience, city)
  const creator = await getUserById(req.userId)
  const country = creator?.country || DEFAULT_COUNTRY
  // The time zone the event's time is in: the creator's device sends it;
  // otherwise their country's main one.
  const timezone = isTimeZone(b.timezone) ? b.timezone : (findCountry(country)?.tz || 'Africa/Lagos')
  await q.run('UPDATE events SET category = ?, format = ?, capacity = ?, country = ?, timezone = ?, invite_only = ?, end_time = ? WHERE id = ?',
    cleanCategory(b.category), format, capacity, country, timezone, b.inviteOnly ? 1 : 0, String(b.endTime || '').trim().slice(0, 20), id)
  if (b.coverFit === 'contain') await q.run("UPDATE events SET cover_fit = 'contain' WHERE id = ?", id)
  // Up for the chosen time after the event's own date (the day itself counts).
  await q.run('UPDATE events SET expires_at = ? WHERE id = ?', expiryFor(b.keepFor, Date.parse(date) + 24 * 60 * 60 * 1000), id)
  await createEventCircle(id, title, req.userId)
  if (tickets.length) await saveTicketTypes(id, tickets)
  for (const userId of cohosts) {
    await q.run("INSERT INTO event_hosts (event_id, user_id, role, added_at) VALUES (?, ?, 'cohost', ?) ON CONFLICT DO NOTHING", id, userId, now())
    await joinEventCircle(id, userId)
  }
  placeLater(`event:${id}`, () => geocodeEvent(id))
  res.json({ event: serializeEvent(await q.get('SELECT * FROM events WHERE id = ?', id)) })
}

app.post('/api/communities/:id/events', requireAuth, guard.requireConfirmed, (req, res) => createEvent(req, res, 'community', req.params.id))

app.post('/api/events', requireAuth, guard.requireConfirmed, needsRoom('events'), (req, res) => {
  const audience = ['public', 'city', 'community'].includes(req.body?.audience) ? req.body.audience : 'public'
  return createEvent(req, res, audience, req.body?.communityId)
})

app.post('/api/communities/:id/join', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Community not found.')
  // Joining makes you a member. Staff roles are given by a community's
  // owner or admins (see /roles), or come from starting a community.
  // ON CONFLICT makes two quick taps (or two tabs) safe: only the insert
  // that actually adds the membership bumps the member count.
  const already = await q.get('SELECT 1 FROM memberships WHERE user_id = ? AND community_id = ?', req.userId, row.id)
  if (row.needs_approval && !already) {
    await q.run('INSERT INTO join_requests (user_id, community_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', req.userId, row.id, now())
    pushAll(`SELECT user_id FROM memberships WHERE community_id = ? AND role IN ${STAFF_SQL}`, [row.id], 'community', { title: row.name, body: `${req.userRow.name} asked to join`, link: `/community/${row.id}?tab=manage`, from: req.userId, once: `join:${row.id}:${req.userId}` }, mutedHere('communities', row.id))
    return res.json({ community: await serializeCommunity(row, req.userId), user: await selfUser(req.userRow), requested: true })
  }
  const { changes } = await q.run("INSERT INTO memberships (user_id, community_id, role, created_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING", req.userId, row.id, now())
  if (changes) await q.run('UPDATE communities SET member_count = member_count + 1 WHERE id = ?', row.id)
  // Read again, so the count they get back includes them.
  res.json({ community: await serializeCommunity(await q.get('SELECT * FROM communities WHERE id = ?', row.id), req.userId), user: await selfUser(req.userRow) })
})

app.post('/api/communities/:id/leave', requireAuth, async (req, res) => {
  // A community always needs its owner (server/handover.js).
  if (await roleIn(req.userId, req.params.id) === 'owner') return err(res, 400, 'Owners can’t leave their own community. Hand it over to someone first.')
  await q.run('DELETE FROM join_requests WHERE user_id = ? AND community_id = ?', req.userId, req.params.id)
  const existed = await q.run('DELETE FROM memberships WHERE user_id = ? AND community_id = ?', req.userId, req.params.id)
  if (existed.changes) await q.run('UPDATE communities SET member_count = GREATEST(0, member_count - 1) WHERE id = ?', req.params.id)
  // Its chats are for members, so leaving the community leaves those too.
  await q.run('DELETE FROM chat_members WHERE user_id = ? AND chat_id IN (SELECT id FROM chats WHERE community_id = ?)', req.userId, req.params.id)
  const row = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  res.json({ community: row ? await serializeCommunity(row, req.userId) : null, user: await selfUser(await getUserById(req.userId)) })
})

// ── Join requests and community settings (Nuel, Dec 5) ──────────────
// Owners and admins choose whether new members need approval; any staff
// member can accept or decline the people waiting.
const ownerOrAdmin = (role) => role === 'owner' || role === 'admin'

app.patch('/api/communities/:id/settings', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Community not found.')
  if (!ownerOrAdmin(await roleIn(req.userId, row.id))) return err(res, 403, 'Only the owner or an admin can change this.')
  if (typeof req.body?.needsApproval === 'boolean') {
    await q.run('UPDATE communities SET needs_approval = ? WHERE id = ?', req.body.needsApproval ? 1 : 0, row.id)
    await logAction(row.id, req.userId, 'settings.updated', { summary: req.body.needsApproval ? 'New members now need approval' : 'Anyone can join now' })
    // Turning approval off lets everyone waiting straight in.
    if (!req.body.needsApproval) {
      const waiting = await q.all('SELECT user_id FROM join_requests WHERE community_id = ?', row.id)
      for (const w of waiting) await addMember(row.id, w.user_id)
      await q.run('DELETE FROM join_requests WHERE community_id = ?', row.id)
    }
  }
  // Becoming open to everyone never shows visitors what was said before.
  if (row.needs_approval && req.body?.needsApproval === false) await q.run('UPDATE communities SET preview_from = ? WHERE id = ?', now(), row.id)
  for (const [key, column, on, off] of [
    ['chatOff', 'chat_off', 'Chat switched off', 'Chat switched on'],
    ['staffPosts', 'staff_posts', 'Only staff can post now', 'Every member can post now'],
    ['previewOff', 'preview_off', 'Visitors no longer see recent chat', 'Visitors can see recent chat'],
  ]) {
    if (typeof req.body?.[key] !== 'boolean' || !!row[column] === req.body[key]) continue
    await q.run(`UPDATE communities SET ${column} = ? WHERE id = ?`, req.body[key] ? 1 : 0, row.id)
    if (key === 'previewOff' && !req.body[key]) await q.run('UPDATE communities SET preview_from = ? WHERE id = ?', now(), row.id)
    await logAction(row.id, req.userId, 'settings.updated', { summary: req.body[key] ? on : off })
  }
  res.json({ community: await serializeCommunity(await q.get('SELECT * FROM communities WHERE id = ?', row.id), req.userId) })
})

async function addMember(communityId, userId) {
  const { changes } = await q.run("INSERT INTO memberships (user_id, community_id, role, created_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING", userId, communityId, now())
  if (changes) await q.run('UPDATE communities SET member_count = member_count + 1 WHERE id = ?', communityId)
}

app.get('/api/communities/:id/requests', requireAuth, async (req, res) => {
  if (!isStaff(await roleIn(req.userId, req.params.id))) return err(res, 403, 'Only this community’s staff can see requests.')
  const rows = await q.all(`SELECT u.*, r.created_at AS asked_at FROM join_requests r JOIN users u ON u.id = r.user_id
    WHERE r.community_id = ? AND u.deleted_at IS NULL ORDER BY r.created_at ASC`, req.params.id)
  res.json({ requests: rows.map((r) => ({ user: publicUser(r), at: Number(r.asked_at) })) })
})

app.post('/api/communities/:id/requests/:userId', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Community not found.')
  if (!isStaff(await roleIn(req.userId, row.id))) return err(res, 403, 'Only this community’s staff can answer requests.')
  const asked = await q.get('SELECT 1 FROM join_requests WHERE user_id = ? AND community_id = ?', req.params.userId, row.id)
  if (!asked) return err(res, 404, 'That request has already been answered.')
  await q.run('DELETE FROM join_requests WHERE user_id = ? AND community_id = ?', req.params.userId, row.id)
  const accept = req.body?.accept === true
  if (accept) await addMember(row.id, req.params.userId)
  await logAction(row.id, req.userId, accept ? 'request.accepted' : 'request.declined', { targetUserId: req.params.userId, summary: '' })
  res.json({ ok: true, accepted: accept })
})

// Delete a community: its owner, or the VOIDAJ team. Its posts, members,
// events, chats and requests go with it, into Recently deleted
// (server/account-care.js), and come back with it.
app.delete('/api/communities/:id', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Community not found.')
  const role = await roleIn(req.userId, row.id)
  if (role !== 'owner' && !req.userRow.is_admin) return err(res, 403, 'Only the owner can delete this community.')
  if (await ticketsSoldIn(row.id)) return err(res, 400, 'People have paid for tickets to an event in this community. You can delete it once the event is over.')
  const owner = await q.get("SELECT user_id FROM memberships WHERE community_id = ? AND role = 'owner' LIMIT 1", row.id)
  const { days } = await deleteCommunity({ ...row, owner: owner?.user_id }, req.userId)
  const reason = String(req.body?.reason || '').trim().slice(0, 200)
  await audit(q, req, 'community.deleted', `${row.name} (${row.id})${reason ? `: ${reason}` : ''}`)
  res.json({ ok: true, days, user: await selfUser(await getUserById(req.userId)) })
})

// Community ratings — a light trust signal so members can vouch that a
// community is real and active, not just a claimed member count.
app.post('/api/communities/:id/rate', requireAuth, async (req, res) => {
  const community = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!community) return err(res, 404, 'Community not found.')
  const stars = Number(req.body?.stars)
  if (![1, 2, 3, 4, 5].includes(stars)) return err(res, 400, 'Rating must be 1-5 stars.')
  await q.run(`INSERT INTO ratings (user_id, community_id, stars, review, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, community_id) DO UPDATE SET stars = excluded.stars, review = excluded.review`, req.userId, community.id, stars, (req.body?.review || '').trim(), now())
  res.json({ community: await serializeCommunity(community, req.userId) })
})

// Paused by themselves, or suspended or banned by the team: nobody can reach
// them until they're back.
const isAway = (u) => !!u.deleted_at || (!!u.suspended_at && !(u.suspended_until && Number(u.suspended_until) <= now()))

// ── Connections ──────────────────────────────────────────────────────
// Connections are the people you pick out; tapping again removes them.
app.post('/api/users/:id/connect', requireAuth, async (req, res) => {
  const target = await getUserById(req.params.id)
  if (!target) return err(res, 404, 'Person not found.')
  if (target.id === req.userId) return err(res, 400, 'That’s you.')
  if (await guard.eitherBlocked(req.userId, target.id)) {
    await q.run('DELETE FROM connections WHERE user_id = ? AND other_id = ?', req.userId, target.id)
    return err(res, 403, 'You can’t connect with this person.')
  }
  const { changes } = await q.run('DELETE FROM connections WHERE user_id = ? AND other_id = ?', req.userId, target.id)
  const no = !changes && (isAway(target) ? `${target.name} isn’t available right now.` : await refusal(target, req.userId, 'connect'))
  if (no) return err(res, 403, no)
  if (!changes) await q.run('INSERT INTO connections (user_id, other_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', req.userId, target.id, now())
  if (!changes) push(target.id, 'people', { title: 'New connection', body: `${req.userRow.name} added you as a connection`, link: `/profile/${req.userId}`, from: req.userId, once: `connect:${req.userId}` })
  res.json({ user: await selfUser(await getUserById(req.userId)) })
})

// Follow or unfollow. Anyone can follow anyone.
app.post('/api/users/:id/follow', requireAuth, async (req, res) => {
  const target = await getUserById(req.params.id)
  if (!target || target.deleted_at) return err(res, 404, 'Person not found.')
  if (target.id === req.userId) return err(res, 400, 'That’s you.')
  if (await guard.eitherBlocked(req.userId, target.id)) return err(res, 403, 'You can’t follow this person.')
  const { changes } = await q.run('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?', req.userId, target.id)
  if (!changes && isAway(target)) return err(res, 404, `${target.name} isn’t available right now.`)
  if (!changes) await q.run('INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', req.userId, target.id, now())
  if (!changes) push(target.id, 'people', { title: 'New follower', body: `${req.userRow.name} started following you`, link: `/profile/${req.userId}`, from: req.userId, once: `follow:${req.userId}` })
  const followers = (await q.get('SELECT COUNT(*)::int AS n FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND u.deleted_at IS NULL AND ' + realUser('u'), target.id)).n
  res.json({ user: await selfUser(await getUserById(req.userId)), followers, following: !changes })
})

// A person's followers, who they follow, or their connections.
// Block someone (tap again to unblock). They can't message you, and you
// stop seeing their posts. Blocking also drops any connection or follow
// between you.
app.post('/api/users/:id/block', requireAuth, async (req, res) => {
  const other = await getUserById(req.params.id)
  if (!other || other.deleted_at) return err(res, 404, 'Person not found.')
  if (other.id === req.userId) return err(res, 400, 'You can’t block yourself.')
  const { changes } = await q.run('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?', req.userId, other.id)
  if (!changes) {
    await q.run('INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', req.userId, other.id, now())
    await q.run('DELETE FROM connections WHERE (user_id = ? AND other_id = ?) OR (user_id = ? AND other_id = ?)', req.userId, other.id, other.id, req.userId)
    await q.run('DELETE FROM follows WHERE (follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?)', req.userId, other.id, other.id, req.userId)
    await removeFromEvents(req.userId, other.id)
  }
  res.json({ blocked: !changes })
})
// Everyone on either side of a block with this person: they don't see each
// other's statuses, takes or search results (Nuel, Nov 27: "I tried blocking
// and unblocking but no difference was made").
async function blockedEitherWay(userId) {
  if (!userId) return new Set()
  const rows = await q.all('SELECT blocked_id AS id FROM user_blocks WHERE blocker_id = ? UNION SELECT blocker_id AS id FROM user_blocks WHERE blocked_id = ?', userId, userId)
  return new Set(rows.map((r) => r.id))
}

// Friends who are on VOIDAJ right now (Nuel, Nov 29: "a spot that show all
// active friends at the moment"): people you're connected to or follow,
// seen in the last few minutes, never across a block.
app.get('/api/friends/active', requireAuth, async (req, res) => {
  const since = Date.now() - ACTIVE_WINDOW_MS
  const rows = await q.all(`SELECT u.* FROM users u WHERE u.deleted_at IS NULL AND u.id <> ? AND u.last_seen_at > ?
    AND (u.id IN (SELECT other_id FROM connections WHERE user_id = ?) OR u.id IN (SELECT user_id FROM connections WHERE other_id = ?)
      OR u.id IN (SELECT followee_id FROM follows WHERE follower_id = ?))
    ORDER BY u.last_seen_at DESC LIMIT 30`, req.userId, since, req.userId, req.userId, req.userId)
  const blocked = await blockedEitherWay(req.userId)
  res.json({ people: rows.filter((r) => !blocked.has(r.id) && readSettings(r).show.online).map((r) => publicUser(r)) })
})

app.get('/api/me/blocks', requireAuth, async (req, res) => {
  const rows = await q.all('SELECT u.* FROM user_blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC', req.userId)
  res.json({ people: rows.map(publicUser) })
})

app.get('/api/users/:id/people', async (req, res) => {
  const list = req.query.list
  const sql = {
    followers: `SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND u.deleted_at IS NULL AND ${realUser('u')} ORDER BY f.created_at DESC`,
    following: `SELECT u.* FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? AND u.deleted_at IS NULL AND ${realUser('u')} ORDER BY f.created_at DESC`,
    connections: `SELECT u.* FROM connections c JOIN users u ON u.id = c.other_id WHERE c.user_id = ? AND u.deleted_at IS NULL AND ${realUser('u')} ORDER BY c.created_at DESC`,
  }[list]
  if (!sql) return err(res, 400, 'Unknown list.')
  const owner = await getUserById(req.params.id)
  if (owner && owner.id !== req.userId && !req.userRow?.is_admin && (!readSettings(owner).show.connections || !(await canSeeProfile(owner, req.userRow)))) return res.json({ people: [], hidden: true })
  const rows = await q.all(sql, req.params.id)
  res.json({ people: rows.map((r) => publicUser(r)) })
})

// A person's profile: what publicUser shows, plus their communities,
// counts for the profile header, and recent public activity. ":id" can
// also be "@handle", for shareable voidaj.com/u/<handle> links.
app.get('/api/users/:id', async (req, res) => {
  const key = req.params.id
  const row = key.startsWith('@')
    ? await q.get('SELECT * FROM users WHERE LOWER(handle) = LOWER(?)', key)
    : await getUserById(key)
  // Suspended people's profiles are hidden from everyone but admins.
  if (!row || row.deleted_at || (row.suspended_at && !req.userRow?.is_admin)) return err(res, 404, 'Person not found.')
  const id = row.id
  if (!(await canSeeProfile(row, req.userRow))) {
    return res.json({ user: { ...publicUser(row), locked: row.profile_scope, stats: { connections: 0, followers: 0, following: 0, communities: 0, events: 0, posts: 0, jobsPosted: 0, jobsDone: 0 }, communities: [], activity: [], activityHidden: true,
      blockedByMe: !!req.userId && !!(await q.get('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?', req.userId, id)), muted: await muteOf(req.userId, id) } })
  }
  // Which communities they're in, unless they'd rather not say.
  const showComms = id === req.userId || req.userRow?.is_admin || readSettings(row).show.communities
  // Their citizen level, kept fresh whenever someone opens the profile.
  const j = await journey(row)
  row.citizen_level = j.level.level
  const [businesses, comms, conns, followers, following, posts, events, jobs, hired] = await Promise.all([
    q.all('SELECT id, name, logo FROM businesses WHERE owner_id = ? ORDER BY created_at LIMIT 5', id),
    q.all('SELECT m.community_id, m.created_at, c.name FROM memberships m LEFT JOIN communities c ON c.id = m.community_id WHERE m.user_id = ? ORDER BY m.created_at DESC', id),
    // The same people the lists show: closed accounts aren't counted
    // (Nuel, Dec 24: 5 followers on the profile, 1 in the list).
    q.get(`SELECT COUNT(*)::int AS n FROM connections c JOIN users u ON u.id = c.other_id WHERE c.user_id = ? AND u.deleted_at IS NULL AND ${realUser('u')}`, id),
    q.get(`SELECT COUNT(*)::int AS n FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND u.deleted_at IS NULL AND ${realUser('u')}`, id),
    q.get(`SELECT COUNT(*)::int AS n FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? AND u.deleted_at IS NULL AND ${realUser('u')}`, id),
    q.all('SELECT p.id, p.title, p.body, p.loom_of, p.audience, p.created_at, c.name AS community FROM posts p LEFT JOIN communities c ON c.id = p.community_id WHERE p.author_id = ? AND p.hidden = 0 AND ' + visibleSql('p') + ' ORDER BY p.created_at DESC', id, ...viewerArgs(req.userId)),
    q.all(`SELECT e.id, e.title, e.community_id, e.created_at FROM events e WHERE e.creator_id = ? AND ${eventOpenSql('e')} ORDER BY e.created_at DESC`, id, ...eventArgs(req.userId)),
    q.all("SELECT id, title, created_at FROM jobs WHERE poster_id = ? ORDER BY created_at DESC", id),
    q.get("SELECT COUNT(*)::int AS n FROM job_interests WHERE user_id = ? AND status = 'hired'", id),
  ])
  const titled = await titlesFor(posts.slice(0, 6).map((p) => p.loom_of), req.userId)
  // Public things they did, newest first. Offers on jobs stay private.
  const activity = [
    ...posts.slice(0, 6).map((p) => ({ kind: 'post', text: `Posted “${(titled(p.title, p.loom_of) || p.body || 'a photo').slice(0, 60)}”${p.community ? ` in ${p.community}` : p.audience === 'city' ? ' to the city' : ''}`, at: p.created_at, to: `/post/${p.id}` })),
    ...(showComms ? comms : []).slice(0, 6).map((m) => ({ kind: 'community', text: `Joined ${m.name || 'a community'}`, at: m.created_at, to: `/community/${m.community_id}` })),
    ...events.slice(0, 4).map((e) => ({ kind: 'event', text: `Created the event “${e.title}”`, at: e.created_at, to: `/event/${e.id}` })),
    ...jobs.slice(0, 4).map((j) => ({ kind: 'job', text: `Posted a quick job: ${j.title}`, at: j.created_at, to: `/jobs?job=${j.id}` })),
  ].filter((a) => a.at).sort((a, b) => b.at - a.at).slice(0, 10)
  // Activity is private unless the owner chose to show it (Nuel, Nov 27).
  const activityHidden = id !== req.userId && !readSettings(row).activityPublic
  const blockedByMe = req.userId ? !!(await q.get('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?', req.userId, id)) : false
  res.json({ user: {
    ...publicUser(row, { full: true }),
    blockedByMe, muted: await muteOf(req.userId, id),
    communities: showComms ? comms.map((m) => m.community_id) : [], communitiesHidden: !showComms,
    jobSkills: parseJson(row.job_skills),
    joinedAt: row.created_at,
    stats: { connections: conns.n, followers: followers.n, following: following.n, communities: showComms ? comms.length : 0, events: events.length, posts: posts.length, jobsPosted: jobs.length, jobsDone: hired.n },
    activity: activityHidden ? [] : activity,
    businesses: businesses.map((b) => ({ id: b.id, name: b.name, logo: String(b.logo || '').startsWith('data:') ? '' : b.logo || '' })),
    activityHidden,
    journey: { points: j.points, level: j.level, next: j.next, toNext: j.toNext, progress: j.progress,
      badges: [...j.badges, ...j.custom].filter((b) => id === req.userId || !b.hidden) },
  } })
})

// ── Posts + comments ─────────────────────────────────────────────────
app.get('/api/posts', async (req, res) => {
  const { community, pinned, limit, author } = req.query
  let sql = `SELECT * FROM posts WHERE hidden = 0 AND ${notBySample('author_id')}`
  const args = []
  sql += ` AND ${visibleSql()}`; args.push(...viewerArgs(req.userId))
  if (community) { sql += ' AND community_id = ?'; args.push(community) }
  if (author) { sql += ' AND author_id = ?'; args.push(author) }
  if (pinned === '1') sql += ' AND pinned = 1'
  sql += ' ORDER BY pinned DESC, created_at DESC'
  if (limit) { sql += ' LIMIT ?'; args.push(Number(limit)) }
  const blocked = new Set([...await guard.blockedIds(req.userId), ...(author ? [] : await quietIds(req.userId))])
  const skipped = await hiddenPostIds(req.userId)
  const rows = (await q.all(sql, ...args)).filter((p) => !blocked.has(p.author_id) && !skipped.has(p.id))
  res.json({ posts: await Promise.all(rows.map((p) => serializePost(p, req.userId))) })
})

// Posts this member chose to hide from their own view.
async function hiddenPostIds(userId) {
  if (!userId) return new Set()
  return new Set((await q.all('SELECT post_id FROM hidden_posts WHERE user_id = ?', userId)).map((r) => r.post_id))
}

// For a list of posts `p`: leaves out people this member blocked or muted and
// posts they hid. Used in the query, so the list is full before it's cut.
async function wantedSql(userId) {
  const away = [...new Set([...await guard.blockedIds(userId), ...await quietIds(userId)])]
  const skipped = [...await hiddenPostIds(userId)]
  const marks = (list) => list.map(() => '?').join(', ')
  return [`${away.length ? ` AND p.author_id NOT IN (${marks(away)})` : ''}${skipped.length ? ` AND p.id NOT IN (${marks(skipped)})` : ''}`, [...away, ...skipped]]
}

// Post actions (Nuel, Nov 22): the author can delete their own post or
// comment; anyone can hide a post from their own view, and undo it.
// Deleting uses the same switch moderators use, so it leaves every list.
app.delete('/api/posts/:id', requireAuth, async (req, res) => {
  const row = await q.get('SELECT id, author_id, hidden, title, body, loom_of FROM posts WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Post not found.')
  if (row.author_id !== req.userId) return err(res, 403, 'You can only delete your own posts.')
  const kept = await deleteOwn('post', row)
  res.json({ ok: true, days: kept?.days || 0 })
})
// Edit your own post (Nuel, Dec 4: "Can someone edit a post?"). Words and
// photos can change; where it was posted can't. Shows "edited" afterwards.
app.patch('/api/posts/:id', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM posts WHERE id = ?', req.params.id)
  if (!row || row.hidden) return err(res, 404, 'Post not found.')
  if (row.author_id !== req.userId) return err(res, 403, 'You can only edit your own posts.')
  if (row.loom_of) return err(res, 400, 'A loom can’t be edited. Delete it and loom again.')
  if (!(await guard.writeGuard(req, res))) return
  const title = req.body?.title === undefined ? row.title : String(req.body.title || '').trim().slice(0, 140)
  const body = req.body?.body === undefined ? row.body : String(req.body.body || '').trim()
  if (!textAllowed(res, title, body)) return
  const tag = await tagRefused(req.userId, title, body)
  if (tag) return err(res, 403, tag)
  let media
  try { media = req.body?.media === undefined ? JSON.parse(row.media || '[]') : await cleanMedia(req.body.media, req.userId, 'posts') } catch (e) { return err(res, 400, e.message) }
  if (row.audience === 'community' || row.community_id) {
    if (!title) return err(res, 400, 'Give your post a title.')
  } else if (!title && !body && !media.length) return err(res, 400, 'Write something or add a photo first.')
  if (await tooManyPhotos(res, media, req.userRow, JSON.parse(row.media || '[]').length)) return
  const location = req.body?.location === undefined ? row.location : String(req.body.location || '').trim().slice(0, 80)
  if (!textAllowed(res, location)) return
  const category = req.body?.category === undefined ? row.category : cleanCategory(req.body.category)
  const takesOff = typeof req.body?.takesOff === 'boolean' ? (req.body.takesOff ? 1 : 0) : row.takes_off || 0
  await q.run('UPDATE posts SET title = ?, body = ?, media = ?, location = ?, category = ?, takes_off = ? WHERE id = ?', title, body, JSON.stringify(media), location || '', category, takesOff, row.id)
  // "edited" is about what it says, not about switching takes off.
  if (title !== row.title || body !== row.body || req.body?.media !== undefined || (location || '') !== (row.location || '')) await q.run('UPDATE posts SET edited_at = ? WHERE id = ?', now(), row.id)
  res.json({ post: await serializePost(await q.get('SELECT * FROM posts WHERE id = ?', row.id), req.userId) })
})
app.delete('/api/comments/:id', requireAuth, async (req, res) => {
  const row = await q.get('SELECT id, author_id, hidden, body FROM comments WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Comment not found.')
  if (row.author_id !== req.userId) return err(res, 403, 'You can only delete your own comments.')
  const kept = await deleteOwn('take', row)
  res.json({ ok: true, days: kept?.days || 0 })
})
app.post('/api/posts/:id/hide', requireAuth, async (req, res) => {
  const row = await q.get('SELECT id, author_id FROM posts WHERE id = ?', req.params.id)
  if (!row) return err(res, 404, 'Post not found.')
  if (row.author_id === req.userId) return err(res, 400, 'That’s your post. You can delete it instead.')
  await q.run('INSERT INTO hidden_posts (user_id, post_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', req.userId, row.id, now())
  res.json({ ok: true })
})
app.delete('/api/posts/:id/hide', requireAuth, async (req, res) => {
  await q.run('DELETE FROM hidden_posts WHERE user_id = ? AND post_id = ?', req.userId, req.params.id)
  res.json({ ok: true })
})

// A post goes to a community, to the author's city, or to everyone.
// Community posts need a title (they're discussions); city and public
// posts can be just words or a photo, like a status update.
// 'followers' is seen only by people who follow you (server/post-access.js).
const AUDIENCES = ['community', 'city', 'public', 'followers']
// A post holds 5 photos, or 10 on a paid plan. A post that already has more
// keeps what it has when it's edited.
async function tooManyPhotos(res, media, userRow, already = 0) {
  const most = Math.max((await entitlementsFor(userRow)).photos, already)
  if (media.length <= most) return false
  err(res, 400, `A post can have up to ${most} photos.`)
  return true
}
const STAFF_ONLY = 'Only the people who run this community can post in it.'
async function newPost(req, res) {
  const { communityId, title, body } = req.body || {}
  if (!(await guard.writeGuard(req, res))) return
  if (!textAllowed(res, title, body)) return
  const tag = await tagRefused(req.userId, String(title || ''), String(body || ''))
  if (tag) return err(res, 403, tag)
  if (await guard.isDuplicate('posts', 'author_id', req.userId, body)) return err(res, 429, 'You just posted that. Say something new.')
  const audience = AUDIENCES.includes(req.body?.audience) ? req.body.audience : 'community'
  let media
  try { media = await cleanMedia(req.body?.media, req.userId, 'posts') } catch (e) { return err(res, 400, e.message) }
  if (await tooManyPhotos(res, media, req.userRow)) return
  const location = String(req.body?.location || '').trim().slice(0, 80)
  if (!textAllowed(res, location)) return
  let poll
  try { poll = cleanPoll(req.body?.poll) } catch (e) { return err(res, 400, e.message) }
  if (!textAllowed(res, ...poll)) return
  if (poll.length && !title?.trim() && !body?.trim()) return err(res, 400, 'Write the question for your poll.')
  const id = uid('p')
  if (audience === 'community') {
    if (!title?.trim() && !body?.trim() && !media.length) return err(res, 400, 'Write something or add a photo first.')
    const community = await q.get('SELECT id, staff_posts FROM communities WHERE id = ? AND suspended_at IS NULL', communityId)
    if (!community) return err(res, 404, 'Community not found.')
    const role = await roleIn(req.userId, communityId)
    if (!role) return err(res, 403, 'Join the community to post in it.')
    if (community.staff_posts && !isStaff(role)) return err(res, 403, STAFF_ONLY)
    await q.run(`INSERT INTO posts (id, community_id, author_id, title, body, media, audience, created_at) VALUES (?, ?, ?, ?, ?, ?, 'community', ?)`,
      id, communityId, req.userId, (title || '').trim(), (body || '').trim(), JSON.stringify(media), now())
  } else {
    if (!title?.trim() && !body?.trim() && !media.length) return err(res, 400, 'Write something or add a photo first.')
    const me = await getUserById(req.userId)
    await q.run(`INSERT INTO posts (id, community_id, author_id, title, body, media, audience, city, created_at) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      id, req.userId, (title || '').trim(), (body || '').trim(), JSON.stringify(media), audience, me?.city || '', now())
    // Keep Active: public timeline posts stay up for 90 days (dec18.js).
    await startLifespan(id, (await entitlementsFor(req.userRow)).postDays)
  }
  await q.run('UPDATE posts SET location = ?, category = ?, takes_off = ?, poll = ? WHERE id = ?', location, cleanCategory(req.body?.category), req.body?.takesOff ? 1 : 0, poll.length ? JSON.stringify(poll) : '', id)
  const made = { id, author_id: req.userId }
  pushAll('SELECT user_id FROM user_bells WHERE target_id = ?', [req.userId], 'bells', { title: `${req.userRow.name} posted`, body: String(title || body || 'A new post').trim(), link: `/post/${id}`, from: req.userId }, async (userId) => !(await canSeePost(made, userId)))
  res.json({ post: await serializePost(await q.get('SELECT * FROM posts WHERE id = ?', id), req.userId) })
}
app.post('/api/posts', requireAuth, newPost)
const { publishDue } = draftRoutes(app, { newPost, cleanMedia })

pollRoutes(app)

// Home's feed. For You: public posts, posts for your city and posts in
// your communities. Following: posts by people you follow. Guests get
// public posts and Lagos.
app.get('/api/feed', async (req, res) => {
  await publishDue()
  const tab = ['following', 'nearby'].includes(req.query.tab) ? req.query.tab : 'foryou'
  const limit = Math.min(Math.max(Math.floor(Number(req.query.limit)) || 30, 1), 60)
  const me = req.userId ? await getUserById(req.userId) : null
  // `before` is the last post you have ("time_id"), for the older ones after it.
  const [, beforeAt, beforeId] = /^(\d{1,15})_(.{1,80})$/.exec(String(req.query.before || '')) || []
  const older = beforeId ? ' AND (p.created_at, p.id) < (?, ?)' : ''
  const olderArgs = beforeId ? [Number(beforeAt), beforeId] : []
  // One more than asked for is read, to know whether there are older ones.
  let next = null
  const page = (list) => {
    if (list.length <= limit) return list
    const last = list[limit - 1]
    next = `${last.created_at}_${last.id}`
    return list.slice(0, limit)
  }
  // People you've blocked or muted, and posts you've hidden, are left out
  // before the newest are picked. Taken out afterwards, one busy person you'd
  // blocked could use up every place and leave the feed empty (Dec 28).
  const [wanted, wantedArgs] = await wantedSql(req.userId)
  let rows
  if (tab === 'following') {
    if (!me) return res.json({ posts: [], next })
    rows = page(await q.all(`SELECT p.* FROM posts p WHERE p.hidden = 0 AND ${notBySample('p.author_id')}
      AND (p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?) OR (p.author_id = ? AND p.audience = 'followers')) AND ${openSql('p')}${wanted}${older}
      ORDER BY p.created_at DESC, p.id DESC LIMIT ?`, req.userId, req.userId, ...openArgs(req.userId), ...wantedArgs, ...olderArgs, limit + 1))
  } else {
    const city = me?.city || ''
    // Members see their own communities' posts; guests see every community's.
    const communities = me
      ? 'p.community_id IN (SELECT community_id FROM memberships WHERE user_id = ?)'
      : 'p.community_id IS NOT NULL'
    // Demo posts always follow the real ones rather than being pushed off
    // the end by them; they stay until David says to remove them.
    // Nearby is picked here, not out of For You's newest few, or a busy day
    // elsewhere would push your city's posts off it.
    const from = tab === 'nearby'
      ? `(p.audience = 'city' AND LOWER(p.city) = LOWER(?))
        OR (${communities} AND NOT EXISTS (SELECT 1 FROM communities nc WHERE nc.id = p.community_id AND nc.scope = 'global'))`
      : `p.audience = 'public'
        OR (p.audience = 'city' AND LOWER(p.city) = LOWER(?))
        OR ${communities}
        OR (p.audience = 'followers' AND (p.author_id = ? OR EXISTS (SELECT 1 FROM follows ff WHERE ff.follower_id = ? AND ff.followee_id = p.author_id)))`
    const visible = `p.hidden = 0 AND (${from}) AND ${openSql('p')}${wanted}`
    const args = [city, ...(me ? [req.userId] : []), ...(tab === 'nearby' ? [] : [req.userId || '', req.userId || '']), ...openArgs(req.userId), ...wantedArgs]
    const real = page(await q.all(`SELECT p.* FROM posts p LEFT JOIN users u ON u.id = p.author_id
      WHERE ${visible} AND COALESCE(u.is_seed, 0) = 0${older} ORDER BY p.created_at DESC, p.id DESC LIMIT ?`, ...args, ...olderArgs, limit + 1))
    // Sample posts are hidden unless SHOW_SAMPLES=on (server/samples.js), and
    // come after the last of the real ones.
    const demo = !samplesShown() || next ? [] : await q.all(`SELECT p.* FROM posts p LEFT JOIN users u ON u.id = p.author_id
      WHERE ${visible} AND COALESCE(u.is_seed, 0) = 1 ORDER BY p.created_at DESC`, ...args)
    rows = [...real, ...demo]
  }
  res.json({ posts: await Promise.all(rows.map((p) => serializePost(p, req.userId))), next })
})

// ── Notifications: what people did with you and your posts ──────────
// Follows, connections, sparks (likes), looms and takes (replies) on your
// posts, from the last 30 days. Messages stay in Chat (Nuel, Nov 18:
// "Messages shouldn't be there"); jobs and reports have their own endpoints.
app.get('/api/users/:id/bell', requireAuth, async (req, res) => {
  res.json({ on: !!(await q.get('SELECT 1 FROM user_bells WHERE user_id = ? AND target_id = ?', req.userId, req.params.id)) })
})
app.post('/api/users/:id/bell', requireAuth, async (req, res) => {
  if (req.params.id === req.userId) return err(res, 400, 'That’s you.')
  const target = await getUserById(req.params.id)
  if (!target || target.deleted_at) return err(res, 404, 'Person not found.')
  if (await guard.eitherBlocked(req.userId, target.id)) return err(res, 403, 'You can’t do that.')
  const had = await q.get('SELECT 1 FROM user_bells WHERE user_id = ? AND target_id = ?', req.userId, target.id)
  if (had) await q.run('DELETE FROM user_bells WHERE user_id = ? AND target_id = ?', req.userId, target.id)
  else await q.run('INSERT INTO user_bells (user_id, target_id, created_at) VALUES (?, ?, ?)', req.userId, target.id, now())
  res.json({ on: !had })
})

async function notificationsFor(me) {
  const row = await getUserById(me)
  const { notify, noticeFilter } = readSettings(row)
  const wantsJobs = notify.jobs !== false
  // Their own filter (a plan tool, src/noticeKinds.js), so the bell's number
  // and the page agree. More is read when there's one, so what they do want
  // isn't pushed out by what they don't.
  const filter = await can(row, 'noticeFilters') ? noticeFilter : null
  const wide = filter ? 5 : 1
  const since = Math.max(now() - 30 * 24 * 60 * 60 * 1000, Number(row?.notifications_cleared_at) || 0)
  // Nothing from someone on either side of a block, and nothing about a post
  // that's been deleted or taken down: the notification quotes it.
  const apart = apartSql('u.id')
  const POST_UP = 'COALESCE(p.hidden, 0) = 0'
  const [followers, comments, connections, sparks, looms, threads, communityPosts, bellPosts, joinRequests, groupAdds, jobInterest] = await Promise.all([
    q.all(`SELECT u.*, f.created_at AS at FROM follows f JOIN users u ON u.id = f.follower_id
      WHERE f.followee_id = ? AND f.created_at > ? AND u.deleted_at IS NULL AND ${apart} ORDER BY f.created_at DESC LIMIT ${20 * wide}`, me, since, me, me),
    q.all(`SELECT u.*, c.id AS comment_id, c.body AS comment, c.created_at AS at, p.id AS post_id, p.title AS post_title, p.body AS post_body, p.loom_of AS post_loom_of, p.community_id
      FROM comments c JOIN posts p ON p.id = c.post_id JOIN users u ON u.id = c.author_id
      WHERE p.author_id = ? AND c.author_id <> ? AND c.hidden = 0 AND ${POST_UP} AND c.created_at > ? AND u.deleted_at IS NULL AND ${apart} ORDER BY c.created_at DESC LIMIT ${20 * wide}`, me, me, since, me, me),
    q.all(`SELECT u.*, c.created_at AS at FROM connections c JOIN users u ON u.id = c.user_id
      WHERE c.other_id = ? AND c.created_at > ? AND u.deleted_at IS NULL AND ${apart} ORDER BY c.created_at DESC LIMIT ${20 * wide}`, me, since, me, me),
    q.all(`SELECT u.*, s.kind, s.created_at AS at, p.id AS post_id, p.title AS post_title, p.body AS post_body, p.loom_of AS post_loom_of
      FROM post_sparks s JOIN posts p ON p.id = s.post_id JOIN users u ON u.id = s.user_id
      WHERE p.author_id = ? AND s.user_id <> ? AND s.created_at > ? AND ${POST_UP} AND u.deleted_at IS NULL AND ${apart} ORDER BY s.created_at DESC LIMIT ${30 * wide}`, me, me, since, me, me),
    q.all(`SELECT u.*, l.created_at AS at, p.id AS post_id, p.title AS post_title, p.body AS post_body, p.loom_of AS post_loom_of
      FROM posts l JOIN posts p ON p.id = l.loom_of JOIN users u ON u.id = l.author_id
      WHERE p.author_id = ? AND l.author_id <> ? AND l.created_at > ? AND ${POST_UP} AND COALESCE(l.hidden, 0) = 0 AND u.deleted_at IS NULL AND ${apart} ORDER BY l.created_at DESC LIMIT ${20 * wide}`, me, me, since, me, me),
    // New takes on posts you took on (David, Dec 3: "if i comment on a post i
    // should get a notification"). Only ones after your own take.
    q.all(`SELECT u.*, c.id AS comment_id, c.body AS comment, c.created_at AS at, p.id AS post_id, p.title AS post_title, p.body AS post_body, p.loom_of AS post_loom_of
      FROM comments c JOIN posts p ON p.id = c.post_id JOIN users u ON u.id = c.author_id
      WHERE p.author_id <> ? AND c.author_id <> ? AND c.hidden = 0 AND c.created_at > ? AND u.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM comments m WHERE m.post_id = c.post_id AND m.author_id = ? AND m.created_at < c.created_at)
        AND ${POST_UP} AND ${visibleSql('p')} AND ${TAKE_SHOWN('c')} AND ${apart}
      ORDER BY c.created_at DESC LIMIT ${20 * wide}`, me, me, since, me, ...viewerArgs(me), me, me, me, me),
    // New posts in communities you're in ("turn on notifications for communities").
    q.all(`SELECT u.*, p.created_at AS at, p.id AS post_id, p.title AS post_title, p.body AS post_body, p.loom_of AS post_loom_of, c.id AS community_id, c.name AS community_name
      FROM posts p JOIN memberships m ON m.community_id = p.community_id AND m.user_id = ? JOIN communities c ON c.id = p.community_id
      JOIN users u ON u.id = p.author_id
      WHERE p.author_id <> ? AND ${POST_UP} AND p.loom_of IS NULL AND p.created_at > ? AND u.deleted_at IS NULL
        AND ${visibleSql('p')} AND ${apart}
      ORDER BY p.created_at DESC LIMIT ${15 * wide}`, me, me, since, ...viewerArgs(me), me, me),
    // New posts by accounts whose bell you turned on.
    q.all(`SELECT u.*, p.created_at AS at, p.id AS post_id, p.title AS post_title, p.body AS post_body, p.loom_of AS post_loom_of
      FROM posts p JOIN user_bells b ON b.target_id = p.author_id AND b.user_id = ? JOIN users u ON u.id = p.author_id
      WHERE ${POST_UP} AND p.loom_of IS NULL AND p.created_at > ? AND p.created_at > b.created_at AND u.deleted_at IS NULL
        AND ${visibleSql('p')} AND ${apart}
      ORDER BY p.created_at DESC LIMIT ${20 * wide}`, me, since, ...viewerArgs(me), me, me),
    // People asking to join communities you help run. Kept across a block:
    // someone still has to answer them.
    q.all(`SELECT u.*, r.created_at AS at, c.id AS community_id, c.name AS community_name
      FROM join_requests r JOIN memberships m ON m.community_id = r.community_id AND m.user_id = ? AND m.role IN ('owner', 'admin', 'moderator')
      JOIN communities c ON c.id = r.community_id JOIN users u ON u.id = r.user_id
      WHERE u.deleted_at IS NULL ORDER BY r.created_at DESC LIMIT ${30 * wide}`, me),
    // Private groups someone added you to.
    q.all(`SELECT u.*, m.created_at AS at, c.id AS chat_id, c.name AS chat_name
      FROM chat_members m JOIN chats c ON c.id = m.chat_id JOIN users u ON u.id = m.added_by
      WHERE m.user_id = ? AND m.created_at > ? AND u.deleted_at IS NULL AND ${apart} ORDER BY m.created_at DESC LIMIT ${20 * wide}`, me, since, me, me),
    // People who want to do your job, or made an offer (David, Dec 24).
    // Off when Settings → Notifications has jobs switched off.
    wantsJobs ? q.all(`SELECT u.*, i.created_at AS at, i.offer AS job_offer, j.id AS job_id, j.title AS job_title, j.kind AS job_kind
      FROM job_interests i JOIN jobs j ON j.id = i.job_id JOIN users u ON u.id = i.user_id
      WHERE j.poster_id = ? AND i.created_at > ? AND COALESCE(i.status, 'applied') <> 'withdrawn' AND u.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = j.poster_id AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = j.poster_id))
      ORDER BY i.created_at DESC LIMIT ${30 * wide}`, me, since) : [],
  ])
  const titled = await titlesFor([...comments, ...sparks, ...looms, ...threads].map((r) => r.post_loom_of), me)
  const title = (r) => (titled(r.post_title, r.post_loom_of) || r.post_body || '').slice(0, 60)
  const all = {
    followers: followers.map((r) => ({ user: publicUser(r), at: r.at })),
    connections: connections.map((r) => ({ user: publicUser(r), at: r.at })),
    comments: comments.map((r) => ({ user: publicUser(r), at: r.at, commentId: r.comment_id, text: r.comment.slice(0, 120), postId: r.post_id, postTitle: title(r), communityId: r.community_id })),
    sparks: sparks.map((r) => ({ user: publicUser(r), at: r.at, kind: r.kind, postId: r.post_id, postTitle: title(r) })),
    looms: looms.map((r) => ({ user: publicUser(r), at: r.at, postId: r.post_id, postTitle: title(r) })),
    threads: threads.map((r) => ({ user: publicUser(r), at: r.at, commentId: r.comment_id, text: r.comment.slice(0, 120), postId: r.post_id, postTitle: title(r) })),
    joinRequests: joinRequests.map((r) => ({ user: publicUser(r), at: Number(r.at), communityId: r.community_id, communityName: r.community_name })),
    groupAdds: groupAdds.map((r) => ({ user: publicUser(r), at: Number(r.at), chatId: r.chat_id, chatName: r.chat_name })),
    jobInterest: jobInterest.map((r) => ({ user: publicUser(r), at: Number(r.at), jobId: r.job_id, jobTitle: r.job_title, service: r.job_kind === 'service', offer: r.job_offer || '' })),
    bellPosts: bellPosts.map((r) => ({ user: publicUser(r), at: r.at, postId: r.post_id, postTitle: title(r) })),
    communityPosts: communityPosts.map((r) => ({ user: publicUser(r), at: r.at, postId: r.post_id, postTitle: title(r), communityId: r.community_id, communityName: r.community_name })),
  }
  if (notify.community === false) all.communityPosts = []
  const mutedIn = readSettings(row).mute.communities
  if (mutedIn.length) all.communityPosts = all.communityPosts.filter((n) => !mutedIn.includes(n.communityId))
  const quiet = await quietIds(me)
  if (quiet.size) for (const k of Object.keys(all)) if (!['jobInterest', 'joinRequests'].includes(k)) all[k] = all[k].filter((n) => !quiet.has(n.user?.id))
  if (!filter) return all
  const known = filter.from === 'following' ? new Set((await q.all('SELECT followee_id FROM follows WHERE follower_id = ?', me)).map((r) => r.followee_id)) : null
  return applyNoticeFilter(all, filter, known)
}
app.get('/api/notifications', requireAuth, async (req, res) => {
  const seen = Number((await q.get('SELECT notifications_seen_at AS t FROM users WHERE id = ?', req.userId))?.t || 0)
  res.json({ ...await notificationsFor(req.userId), seenAt: seen, clearedAt: Number(req.userRow.notifications_cleared_at) || 0 })
})
// The bell's number (Nuel, Dec 5: "Notifications still not showing you got
// new"): everything above that came in since you last opened Notifications.
app.get('/api/notifications/count', requireAuth, async (req, res) => {
  await publishDue()
  const seen = Number((await q.get('SELECT notifications_seen_at AS t FROM users WHERE id = ?', req.userId))?.t || 0)
  const all = await notificationsFor(req.userId)
  const count = Object.values(all).flat().filter((n) => Number(n.at) > seen).length
  res.json({ count })
})
app.post('/api/notifications/seen', requireAuth, async (req, res) => {
  await q.run('UPDATE users SET notifications_seen_at = ? WHERE id = ?', now(), req.userId)
  res.json({ ok: true })
})

// ── Going to events ──────────────────────────────────────────────────
// Which events you're going to, and how many members are going to each.
app.get('/api/rsvps', async (req, res) => {
  const [counts, mine] = await Promise.all([
    q.all('SELECT event_id, status, COUNT(*)::int AS n FROM event_rsvps WHERE user_id NOT IN (SELECT id FROM users WHERE deleted_at IS NOT NULL) GROUP BY event_id, status'),
    req.userId ? q.all('SELECT event_id, status, visible, approved FROM event_rsvps WHERE user_id = ?', req.userId) : [],
  ])
  const tally = (st) => Object.fromEntries(counts.filter((r) => (r.status || 'going') === st).map((r) => [r.event_id, r.n]))
  res.json({
    counts: tally('going'), interested: tally('interested'), waitlist: tally('waitlist'),
    // `mine` is the events you're going to (or waiting for a place at).
    mine: mine.filter((r) => ['going', 'waitlist', 'requested'].includes(r.status || 'going')).map((r) => r.event_id),
    status: Object.fromEntries(mine.map((r) => [r.event_id, r.status || 'going'])),
    visible: Object.fromEntries(mine.map((r) => [r.event_id, !!r.visible])),
    // Invite-only events a host has already said yes to you for.
    approved: mine.filter((r) => r.approved).map((r) => r.event_id),
    // People you follow who are going, for "Friends are going" on Events
    // (Nuel, Dec 3). Only those who chose to show they're going.
    friends: await friendsGoing(req.userId),
  })
})

async function friendsGoing(userId) {
  if (!userId) return {}
  const rows = await q.all(`SELECT r.event_id, r.user_id FROM event_rsvps r JOIN follows f ON f.followee_id = r.user_id
    WHERE f.follower_id = ? AND COALESCE(r.status, 'going') = 'going' AND COALESCE(r.visible, 0) = 1 ORDER BY r.created_at DESC LIMIT 200`, userId)
  const out = {}
  const people = new Map()
  for (const r of rows) {
    if ((out[r.event_id] ||= []).length >= 3) continue
    if (!people.has(r.user_id)) people.set(r.user_id, publicUser(await getUserById(r.user_id)))
    const u = people.get(r.user_id)
    if (u) out[r.event_id].push(u)
  }
  return out
}

// One event's people, for its details page (Nuel, Oct 29: "when I tap on
// this I would like it to show details about it and the organizers").
// Organisers are whoever created it (or the demo host), then the staff of
// the community it belongs to. Attendance is private by default (Nuel's
// Events notes, Nov 9): the list only shows people who chose to be seen,
// and says how many others are going.
app.get('/api/events/:id/people', async (req, res) => {
  const id = String(req.params.id).slice(0, 80)
  const row = await q.get('SELECT * FROM events WHERE id = ?', id)
  // Taken down by the VOIDAJ team (server/admin-safety.js).
  if ((row?.removed_at || row?.suspended_at) && !req.userRow?.is_admin) return res.json({ event: null, removed: true, organizers: [], going: [], hiddenGoing: 0, totals: null })
  const communityId = row?.community_id || String(req.query.community || '').slice(0, 80) || null
  const hostId = row?.creator_id || String(req.query.host || '').slice(0, 80) || null
  const [host, staff, going, totals] = await Promise.all([
    hostId ? getUserById(hostId) : null,
    communityId ? q.all(`SELECT u.*, m.role FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.community_id = ? AND m.role IN ${STAFF_SQL} AND u.deleted_at IS NULL
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END LIMIT 6`, communityId) : [],
    q.all(`SELECT u.* FROM event_rsvps r JOIN users u ON u.id = r.user_id
      WHERE r.event_id = ? AND r.status = 'going' AND (r.visible = 1 OR r.user_id = ?) AND u.deleted_at IS NULL
      ORDER BY r.created_at DESC LIMIT 40`, id, req.userId || ''),
    q.get(`SELECT COUNT(*) FILTER (WHERE status = 'going')::int AS going, COUNT(*) FILTER (WHERE status = 'interested')::int AS interested,
      COUNT(*) FILTER (WHERE status = 'waitlist')::int AS waitlist FROM event_rsvps WHERE event_id = ? AND user_id NOT IN (SELECT id FROM users WHERE deleted_at IS NOT NULL)`, id),
  ])
  const organizers = []
  if (host) organizers.push({ user: publicUser(host), role: 'Host' })
  // Co-hosts and moderators the host added (server/events-extra.js).
  const helpers = row ? await q.all(`SELECT u.*, h.role AS host_role FROM event_hosts h JOIN users u ON u.id = h.user_id
    WHERE h.event_id = ? AND u.deleted_at IS NULL ORDER BY h.added_at`, row.id) : []
  for (const h of helpers) organizers.push({ user: publicUser(h), role: h.host_role === 'moderator' ? 'Event moderator' : 'Co-host' })
  for (const s of staff) {
    if (organizers.some((o) => o.user.id === s.id)) continue
    organizers.push({ user: publicUser(s), role: s.role === 'owner' ? 'Community owner' : s.role === 'admin' ? 'Community admin' : 'Moderator' })
  }
  // Seeing who chose to be on the list comes with Pro and Prime (Nuel, Dec
  // 26). The hosts always see it, and you always see yourself.
  const everyone = going.map(publicUser).filter(Boolean)
  const canSee = !!req.userId && (organizers.some((o) => o.user?.id === req.userId) || await can(req.userRow, 'attendees'))
  const shown = canSee ? everyone : everyone.filter((u) => u.id === req.userId)
  res.json({
    lockedGoing: everyone.length - shown.length,
    event: row ? serializeEvent(row) : null, organizers: organizers.filter((o) => o.user), going: shown,
    totals, hiddenGoing: Math.max(0, totals.going - everyone.length),
  })
})

// Going, Interested, or neither. `status` is 'going' or 'interested'; the
// same status again takes it back. An event at capacity puts new Going
// answers on the waitlist, and the first person waiting moves up when a
// place opens. `visible` is whether you appear on the attendee list.
app.post('/api/events/:id/rsvp', requireAuth, async (req, res) => {
  const id = String(req.params.id).slice(0, 80)
  const want = req.body?.status === 'interested' ? 'interested' : 'going'
  const event = await q.get('SELECT id, capacity, invite_only, creator_id, paid FROM events WHERE id = ?', id)
  const role = await eventRole(event, req.userId)
  const ticket = !!event?.paid && await hasTicket(id, req.userId)
  const blocked = !!event?.creator_id && event.creator_id !== req.userId && await guard.eitherBlocked(req.userId, event.creator_id)
  const out = await transaction(async (t) => {
    await lockPlaces(t, id)
    const current = await t.get('SELECT status, visible, approved FROM event_rsvps WHERE event_id = ? AND user_id = ?', id, req.userId)
    const visible = typeof req.body?.visible === 'boolean' ? (req.body.visible ? 1 : 0) : (current?.visible ?? 0)
    // Going again (or asking again, on an invite-only event) takes it back.
    const sameAsNow = current && (current.status === want || (want === 'going' && ['waitlist', 'requested'].includes(current.status)))
    if (req.body?.visibleOnly && current) {
      await t.run('UPDATE event_rsvps SET visible = ? WHERE event_id = ? AND user_id = ?', visible, id, req.userId)
      return { body: { status: current.status, visible: !!visible } }
    }
    // A block with the host: you can take your answer back, not give one.
    if (blocked && !sameAsNow) return { code: 403, error: 'You can’t join this event.' }
    // A yes from the host (an invite, or an approved request) is kept while
    // you change between Going and Interested.
    const approved = event?.invite_only && (current?.approved || ['invited', 'going', 'waitlist'].includes(current?.status)) ? 1 : 0
    // With tickets, a ticket is what gets you in: no Going without one, and
    // no un-Going while you hold one.
    if (event?.paid) {
      if (ticket) return { code: 400, error: 'You have a ticket for this event, so you’re going.' }
      if (want === 'going' && !sameAsNow && !role && !(event.invite_only && !approved)) return { code: 400, error: 'Get a ticket to go to this event.', extra: { needsTicket: true } }
    }
    await t.run('DELETE FROM event_rsvps WHERE event_id = ? AND user_id = ?', id, req.userId)
    let status = null
    if (!sameAsNow) {
      status = want
      // Invite-only: Going is a request until a host approves it, unless a
      // host invited you or you're one of the hosts.
      if (want === 'going' && event?.invite_only && !approved && !role) status = 'requested'
      if (status === 'going' && !event?.paid && event && await isFull(t, event)) status = 'waitlist'
    } else if (approved && want === 'interested') status = 'invited'
    if (status) await t.run('INSERT INTO event_rsvps (event_id, user_id, created_at, status, visible, approved) VALUES (?, ?, ?, ?, ?, ?)', id, req.userId, now(), status, visible, approved)
    return { was: current?.status, body: { going: status === 'going', status, visible: !!visible } }
  })
  if (out.error) return err(res, out.code, out.error, out.extra)
  if (out.body.status === 'going') await joinEventCircle(id, req.userId)
  // Someone gave up a place: the first person waiting gets it.
  else if (out.was === 'going') {
    await leaveEventCircle(id, req.userId)
    await fillPlaces(id)
  }
  res.json(out.body)
})

// Report an event to the VOIDAJ team (one report per person per event).
app.post('/api/events/:id/report', requireAuth, async (req, res) => {
  const id = String(req.params.id).slice(0, 80)
  await q.run(`INSERT INTO event_reports (event_id, user_id, reason, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (event_id, user_id) DO UPDATE SET reason = EXCLUDED.reason`, id, req.userId, String(req.body?.reason || '').trim().slice(0, 300), now())
  res.json({ ok: true })
})

// ── Status: photos and lines of text that last 24 hours ─────────────
const STATUS_TTL = 24 * 60 * 60 * 1000
// Nuel's launch limits (Dec 27): five up at once, 500 characters.
const STATUS_MAX = 5
const STATUS_TEXT = 500
// Who sees a status (David, Dec 27: "both"): people who follow you or you
// follow, your connections, and people you've both written to.
const statusCircle = async (me) => new Set(!me ? [] : [me, ...(await q.all(`SELECT followee_id AS id FROM follows WHERE follower_id = ?
  UNION SELECT follower_id FROM follows WHERE followee_id = ?
  UNION SELECT other_id FROM connections WHERE user_id = ? UNION SELECT user_id FROM connections WHERE other_id = ?
  UNION SELECT a.to_id FROM dm_messages a WHERE a.from_id = ? AND EXISTS (SELECT 1 FROM dm_messages b WHERE b.from_id = a.to_id AND b.to_id = a.from_id)`, me, me, me, me, me)).map((x) => x.id)])
app.get('/api/statuses', async (req, res) => {
  await keepDemoStatuses()
  const t = now()
  const [hide, circle, quiet] = await Promise.all([blockedEitherWay(req.userId), statusCircle(req.userId), quietIds(req.userId)])
  const rows = (await q.all(`SELECT * FROM statuses WHERE expires_at > ? AND ${notBySample('user_id')} AND user_id NOT IN (SELECT id FROM users WHERE suspended_at IS NOT NULL) ORDER BY created_at ASC`, t)).filter((r) => circle.has(r.user_id) && !hide.has(r.user_id) && !quiet.has(r.user_id))
  const following = req.userId ? new Set((await q.all('SELECT followee_id FROM follows WHERE follower_id = ?', req.userId)).map((r) => r.followee_id)) : new Set()
  const viewed = req.userId ? new Set((await q.all('SELECT status_id FROM status_views WHERE user_id = ?', req.userId)).map((r) => r.status_id)) : new Set()
  const reacted = req.userId
    ? new Map((await q.all('SELECT status_id, emoji FROM status_reactions WHERE user_id = ?', req.userId)).map((r) => [r.status_id, r.emoji]))
    : new Map()
  const byUser = new Map()
  for (const r of rows) {
    if (!byUser.has(r.user_id)) byUser.set(r.user_id, [])
    byUser.get(r.user_id).push({
      id: r.id, image: r.image, video: r.video || '', text: r.text, bg: r.bg, createdAt: r.created_at,
      ago: timeAgo(r.created_at), viewed: viewed.has(r.id) || r.user_id === req.userId,
      myReaction: reacted.get(r.id) || null,
    })
  }
  const groups = []
  for (const [userId, items] of byUser) {
    const owner = await getUserById(userId)
    if (!owner || !(await canSeeProfile(owner, req.userRow))) continue
    const u = publicUser(owner)
    groups.push({ user: u, statuses: items, mine: userId === req.userId, following: following.has(userId), seen: items.every((i) => i.viewed), latest: items[items.length - 1].createdAt })
  }
  // Yours first, then unseen before seen, people you follow first, newest first.
  groups.sort((a, b) => (b.mine - a.mine) || (a.seen - b.seen) || (b.following - a.following) || (b.latest - a.latest))
  res.json({ groups })
})

// Status extras (Neighbour, a referral unlock): a status can stay up for
// 48 hours instead of 24. The backgrounds are CSS gradients of about 41
// characters, so the limit is 80 (40 cut the last colour off).
const STATUS_EXTRA_TTL = 48 * 60 * 60 * 1000
app.post('/api/statuses', requireAuth, async (req, res) => {
  const text = String(req.body?.text || '').trim()
  if (text.length > STATUS_TEXT) return err(res, 400, `Keep it to ${STATUS_TEXT} characters.`)
  if (!textAllowed(res, text)) return
  const bg = String(req.body?.bg || '').slice(0, 80)
  const longer = Number(req.body?.keepFor) === 48
  if (longer && !(await hasUnlock(req.userRow, 'status-extras'))) return res.status(403).json(lockedMessage('status-extras'))
  let image = ''
  if (req.body?.image) {
    try {
      image = await storeImage(req.body.image, 'statuses', req.userId)
    } catch (e) { return err(res, 400, e.message) }
  }
  // The video was uploaded already (src/upload.js); only its link comes here.
  const video = req.body?.video && isStoredLink(req.body.video) && /\.(mp4|webm|mov|m4v)$/i.test(String(req.body.video)) ? String(req.body.video) : ''
  if (!image && !video && !text) return err(res, 400, 'Add a photo or video, or write something.')
  const up = await q.get('SELECT COUNT(*)::int AS n FROM statuses WHERE user_id = ? AND expires_at > ?', req.userId, now())
  if (up.n >= STATUS_MAX) return err(res, 400, `You have ${STATUS_MAX} statuses up, which is the most at once. Delete one, or wait for one to go.`)
  const me = await getUserById(req.userId)
  const id = uid('st')
  const t = now()
  await q.run('INSERT INTO statuses (id, user_id, image, video, text, bg, city, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, req.userId, image, video, text, bg, me?.city || '', t, t + (longer ? STATUS_EXTRA_TTL : STATUS_TTL))
  res.json({ ok: true, id })
})

app.post('/api/statuses/:id/view', requireAuth, async (req, res) => {
  const st = await q.get('SELECT user_id FROM statuses WHERE id = ?', req.params.id)
  if (!st || !(await statusCircle(req.userId)).has(st.user_id)) return err(res, 404, 'That status has gone.')
  await q.run('INSERT INTO status_views (status_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING', req.params.id, req.userId)
  res.json({ ok: true })
})

// React to a status with one emoji (again, or null, to take it back). The
// first reaction also lands in their chat, so they hear about it.
const STATUS_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏']
app.post('/api/statuses/:id/react', requireAuth, async (req, res) => {
  const st = await q.get('SELECT * FROM statuses WHERE id = ? AND expires_at > ?', req.params.id, now())
  if (!st) return err(res, 404, 'That status has gone.')
  if (st.user_id === req.userId) return err(res, 400, 'You can’t react to your own status.')
  if (!(await statusCircle(req.userId)).has(st.user_id)) return err(res, 404, 'That status has gone.')
  if (await guard.eitherBlocked(req.userId, st.user_id)) return err(res, 403, 'You can’t react to this status.')
  const emoji = req.body?.emoji ?? null
  if (emoji !== null && !STATUS_REACTIONS.includes(emoji)) return err(res, 400, 'Pick one of the reactions.')
  const before = await q.get('SELECT emoji FROM status_reactions WHERE status_id = ? AND user_id = ?', st.id, req.userId)
  if (!emoji) {
    await q.run('DELETE FROM status_reactions WHERE status_id = ? AND user_id = ?', st.id, req.userId)
    return res.json({ reaction: null })
  }
  await q.run(`INSERT INTO status_reactions (status_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (status_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji, created_at = EXCLUDED.created_at`, st.id, req.userId, emoji, now())
  if (!before) {
    await q.run('INSERT INTO dm_messages (id, from_id, to_id, body, media, context, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      uid('dm'), req.userId, st.user_id, `Reacted ${emoji} to your status`, '[]', JSON.stringify(await statusContext(st.id)), now())
  }
  res.json({ reaction: emoji })
})

// Who has seen your status, and how they reacted. Yours only.
app.get('/api/statuses/:id/viewers', requireAuth, async (req, res) => {
  const st = await q.get('SELECT id, user_id FROM statuses WHERE id = ?', req.params.id)
  if (!st || st.user_id !== req.userId) return err(res, 404, 'Status not found.')
  const rows = await q.all(`SELECT u.*, r.emoji FROM status_views v JOIN users u ON u.id = v.user_id
    LEFT JOIN status_reactions r ON r.status_id = v.status_id AND r.user_id = v.user_id
    WHERE v.status_id = ? AND u.deleted_at IS NULL`, st.id)
  res.json({ viewers: rows.map((u) => ({ ...publicUser(u), reaction: u.emoji || null })) })
})

app.delete('/api/statuses/:id', requireAuth, async (req, res) => {
  const { changes } = await q.run('DELETE FROM statuses WHERE id = ? AND user_id = ?', req.params.id, req.userId)
  if (!changes) return err(res, 404, 'Status not found.')
  await q.run('DELETE FROM status_views WHERE status_id = ?', req.params.id)
  await q.run('DELETE FROM status_reactions WHERE status_id = ?', req.params.id)
  res.json({ ok: true })
})

app.get('/api/posts/:id', async (req, res) => {
  const row = await q.get('SELECT * FROM posts WHERE id = ?', req.params.id)
  if (!row || row.hidden || !(await canSeePost(row, req.userId))) return err(res, 404, 'Post not found.')
  // For "Recently viewed" (David, Dec 3).
  if (req.userId) await q.run(`INSERT INTO post_views (user_id, post_id, viewed_at) VALUES (?, ?, ?)
    ON CONFLICT (user_id, post_id) DO UPDATE SET viewed_at = EXCLUDED.viewed_at`, req.userId, row.id, now()).catch(() => {})
  if (req.userId) await markSeen(req.userId, [row.id])
  res.json({ post: await serializePost(row, req.userId), comments: await threadForPost(row.id, req.userId) })
})

// Views (Nuel, Dec 5): each member counts once per post, when it shows on
// their screen in a feed or when they open it. Your own posts don't count.
async function markSeen(userId, ids) {
  for (const id of ids) {
    await q.run(`INSERT INTO post_seen (post_id, user_id, seen_at)
      SELECT id, ?, ? FROM posts WHERE id = ? AND author_id <> ? ON CONFLICT DO NOTHING`, userId, now(), id, userId).catch(() => {})
  }
}
app.post('/api/posts/seen', requireAuth, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].filter((s) => s.length <= 80).slice(0, 50) : []
  await markSeen(req.userId, ids)
  res.json({ ok: true, counted: ids.length })
})

// Your recently viewed posts and the posts you sparked (David, Dec 3: "way
// to see most recent viewed post, and your liked post"). Newest first.
app.get('/api/me/posts', requireAuth, async (req, res) => {
  const kind = req.query.kind === 'sparked' ? 'sparked' : 'viewed'
  const rows = kind === 'sparked'
    ? await q.all(`SELECT p.*, s.created_at AS at FROM post_sparks s JOIN posts p ON p.id = s.post_id
        WHERE s.user_id = ? AND COALESCE(p.hidden, 0) = 0 AND ${visibleSql('p')} ORDER BY s.created_at DESC LIMIT 50`, req.userId, ...viewerArgs(req.userId))
    : await q.all(`SELECT p.*, v.viewed_at AS at FROM post_views v JOIN posts p ON p.id = v.post_id
        WHERE v.user_id = ? AND COALESCE(p.hidden, 0) = 0 AND ${visibleSql('p')} ORDER BY v.viewed_at DESC LIMIT 50`, req.userId, ...viewerArgs(req.userId))
  const hide = await blockedEitherWay(req.userId)
  const posts = []
  for (const r of rows) if (!hide.has(r.author_id)) posts.push({ ...(await serializePost(r, req.userId)), at: Number(r.at) || null })
  res.json({ posts })
})

// The post someone wants to spark, loom or leave a take on, or null once
// they've been told no. Staff can see a post across a block, but not join in.
async function postToActOn(req, res) {
  const post = await q.get('SELECT * FROM posts WHERE id = ?', req.params.id)
  if (!post || post.hidden || !(await canSeePost(post, req.userId))) { err(res, 404, 'Post not found.'); return null }
  if (await guard.eitherBlocked(req.userId, post.author_id)) { err(res, 403, 'You can’t do that on this post.'); return null }
  return post
}

// Which of these posts the viewer can still open, for My Stash: it keeps a
// copy of each title in the browser, and asks before showing them.
app.get('/api/stash/posts', async (req, res) => {
  const ids = [...new Set(String(req.query.ids || '').split(',').filter((s) => /^[\w-]{1,80}$/.test(s)))].slice(0, 50)
  if (!ids.length) return res.json({ posts: [] })
  const open = (list) => (!list.length ? [] : q.all(`SELECT id, title, body, loom_of FROM posts WHERE id IN (${list.map(() => '?').join(', ')}) AND COALESCE(hidden, 0) = 0 AND ${visibleSql()}`, ...list, ...viewerArgs(req.userId)))
  const rows = await open(ids)
  // A loom with no words of its own is named after the post it spreads, if
  // that can still be opened too.
  const originals = new Map((await open([...new Set(rows.map((p) => p.loom_of).filter(Boolean))])).map((p) => [p.id, p]))
  const titled = await titlesFor(rows.map((p) => p.loom_of), req.userId)
  const words = (p) => p && (titled(p.title, p.loom_of) || String(p.body || '').slice(0, 60))
  res.json({ posts: rows.map((p) => ({ id: p.id, title: words(p) || words(originals.get(p.loom_of)) || 'Post' })) })
})

// The same for everything else that can be stashed: which of these can still
// be opened, and what each is called now. `keys` is kind:id, comma apart.
const HERE = 'NOT IN (SELECT id FROM users WHERE deleted_at IS NOT NULL OR suspended_at IS NOT NULL)'
const STASHED = {
  job: [`SELECT id, title FROM jobs WHERE id IN (#) AND status NOT IN ('removed', 'suspended') AND poster_id ${HERE} AND ${apartSql('poster_id')}`],
  event: [`SELECT id, title FROM events WHERE id IN (#) AND removed_at IS NULL AND suspended_at IS NULL AND ${apartSql("COALESCE(creator_id, '')")} AND ${eventOpenSql()}`, 'members'],
  community: ['SELECT id, name AS title FROM communities WHERE id IN (#) AND suspended_at IS NULL', 'anyone'],
  person: [`SELECT id, name AS title FROM users WHERE id IN (#) AND deleted_at IS NULL AND suspended_at IS NULL AND ${apartSql('id')}`],
  business: [`SELECT id, name AS title FROM businesses WHERE id IN (#) AND owner_id ${HERE} AND ${apartSql('owner_id')}`,
    `SELECT l.id, l.title FROM business_listings l JOIN businesses b ON b.id = l.business_id WHERE l.id IN (#) AND b.owner_id ${HERE} AND ${apartSql('b.owner_id')}`],
}
app.get('/api/stash/items', async (req, res) => {
  const keys = [...new Set(String(req.query.keys || '').split(',').filter((s) => /^[a-z]+:[\w-]{1,80}$/.test(s)))].slice(0, 50)
  const me = req.userId || ''
  const items = []
  for (const [kind, [...queries]] of Object.entries(STASHED)) {
    const ids = keys.filter((k) => k.startsWith(`${kind}:`)).map((k) => k.slice(kind.length + 1))
    if (!ids.length) continue
    // A last word after the query says what else it's given.
    const note = ['anyone', 'members'].includes(queries.at(-1)) ? queries.pop() : ''
    const extra = note === 'anyone' ? [] : note === 'members' ? [me, me, ...eventArgs(me)] : [me, me]
    for (const sql of queries) {
      const rows = await q.all(sql.replace('#', ids.map(() => '?').join(', ')), ...ids, ...extra)
      items.push(...rows.map((r) => ({ kind, id: r.id, title: r.title })))
    }
  }
  res.json({ items })
})

app.post('/api/posts/:id/comments', requireAuth, async (req, res) => {
  const post = await postToActOn(req, res)
  if (!post) return
  if (post.takes_off) return err(res, 403, 'Takes are off for this post.')
  const no = await refusal(await getUserById(post.author_id), req.userId, 'takes')
  if (no) return err(res, 403, no)
  const { body, parentId } = req.body || {}
  if (!body?.trim()) return err(res, 400, 'Write something first.')
  if (!(await guard.writeGuard(req, res))) return
  if (!textAllowed(res, body)) return
  const tag = await tagRefused(req.userId, body)
  if (tag) return err(res, 403, tag)
  if (await guard.isDuplicate('comments', 'author_id', req.userId, body)) return err(res, 429, 'You just said that. Say something new.')
  if (parentId) {
    const parent = await q.get('SELECT id FROM comments WHERE id = ? AND post_id = ?', parentId, post.id)
    if (!parent) return err(res, 400, 'That reply target no longer exists.')
  }
  const id = uid('c')
  await q.run('INSERT INTO comments (id, post_id, parent_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, post.id, parentId || null, req.userId, body.trim(), now())
  push(post.author_id, 'posts', { title: `${req.userRow.name} left a take`, body: body.trim(), link: `/post/${post.id}?take=${id}`, from: req.userId, tag: `post-${post.id}` })
  res.json({ post: await serializePost(post, req.userId), comments: await threadForPost(post.id, req.userId) })
})

// ── Spark and Loom (the engagement system) ──────────────────────────
// Spark: react to a post. Send the same kind again, or null, to take it back.
app.post('/api/posts/:id/spark', requireAuth, async (req, res) => {
  const post = await postToActOn(req, res)
  if (!post) return
  const kind = req.body?.kind ?? null
  if (kind !== null && !SPARK_KINDS.includes(kind)) return err(res, 400, 'Unknown spark.')
  if (kind === null) await q.run('DELETE FROM post_sparks WHERE post_id = ? AND user_id = ?', post.id, req.userId)
  else await q.run(`INSERT INTO post_sparks (post_id, user_id, kind, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (post_id, user_id) DO UPDATE SET kind = EXCLUDED.kind, created_at = EXCLUDED.created_at`, post.id, req.userId, kind, now())
  res.json({ post: await serializePost(post, req.userId) })
})

// Loom: spread a post to your feed (everyone or your city) or into one of
// your communities, with an optional line of your own on top.
app.post('/api/posts/:id/loom', requireAuth, async (req, res) => {
  let post = await postToActOn(req, res)
  if (!post) return
  if (post.audience === 'followers') return err(res, 403, 'This post is for followers only, so it can’t be loomed.')
  // Looming a Loom spreads the original.
  if (post.loom_of) post = (await q.get('SELECT * FROM posts WHERE id = ? AND hidden = 0', post.loom_of)) || post
  if (await guard.eitherBlocked(req.userId, post.author_id)) return err(res, 403, 'You can’t do that on this post.')
  const author = await getUserById(post.author_id)
  const no = await refusal(author, req.userId, 'looms')
  if (no) return err(res, 403, no)
  if (author?.profile_scope && !post.community_id && post.author_id !== req.userId) return err(res, 403, 'This profile is private, so its posts can’t be loomed.')
  const to = ['public', 'city', 'community'].includes(req.body?.to) ? req.body.to : 'public'
  const note = String(req.body?.note || '').trim().slice(0, 500)
  const me = await getUserById(req.userId)
  const id = uid('p')
  if (to === 'community') {
    const communityId = String(req.body?.communityId || '')
    const member = await q.get('SELECT 1 FROM memberships WHERE user_id = ? AND community_id = ?', req.userId, communityId)
    if (!member) return err(res, 403, 'Join the community to loom into it.')
    if ((await q.get('SELECT staff_posts FROM communities WHERE id = ?', communityId))?.staff_posts && !isStaff(await roleIn(req.userId, communityId))) return err(res, 403, STAFF_ONLY)
    await q.run(`INSERT INTO posts (id, community_id, author_id, title, body, media, audience, city, loom_of, created_at) VALUES (?, ?, ?, ?, ?, '[]', 'community', ?, ?, ?)`,
      id, communityId, req.userId, `Loomed: ${((post.loom_of ? loomTitle(post.title) : post.title) || post.body || 'a post').slice(0, 100)}`, note, me?.city || '', post.id, now())
  } else {
    await q.run(`INSERT INTO posts (id, community_id, author_id, title, body, media, audience, city, loom_of, created_at) VALUES (?, NULL, ?, '', ?, '[]', ?, ?, ?, ?)`,
      id, req.userId, note, to, me?.city || '', post.id, now())
  }
  res.json({ post: await serializePost(await q.get('SELECT * FROM posts WHERE id = ?', id), req.userId) })
})

// Hashtags people are using, for the # suggestions while typing: the most
// used in the last 30 days first, narrowed to what's been typed so far. A
// plain number ("#31") isn't one.
app.get('/api/hashtags', async (req, res) => {
  const start = String(req.query.q || '').replace(/^#/, '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40).replace(/_/g, '\\_')
  const rows = await q.all(`SELECT m[1] AS tag, COUNT(*)::int AS count
    FROM posts p, LATERAL regexp_matches(LOWER(COALESCE(p.title, '') || ' ' || COALESCE(p.body, '')), '#([a-z0-9_]{2,40})', 'g') AS m
    WHERE p.hidden = 0 AND ${notBySample('p.author_id')} AND COALESCE(p.audience, 'public') <> 'followers' AND NOT ${privateSql('p')} AND p.created_at > ? AND m[1] LIKE ? AND m[1] ~ '[a-z]'
    GROUP BY m[1] ORDER BY count DESC, tag LIMIT 8`, now() - 30 * 24 * 3600 * 1000, `${start}%`)
  res.json({ tags: rows.map((r) => ({ tag: r.tag, count: Number(r.count) })) })
})

// Posts carrying a #hashtag, newest first.
app.get('/api/tags/:tag', async (req, res) => {
  const tag = String(req.params.tag || '').replace(/^#/, '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40)
  if (!tag) return res.json({ tag, posts: [] })
  const [wanted, wantedArgs] = await wantedSql(req.userId)
  const rows = await q.all(`SELECT p.* FROM posts p WHERE p.hidden = 0 AND ${notBySample('p.author_id')} AND (LOWER(p.body) ~ ? OR LOWER(p.title) ~ ?) AND ${visibleSql('p')}${wanted}
    ORDER BY p.created_at DESC LIMIT 60`, `#${tag}([^a-z0-9_]|$)`, `#${tag}([^a-z0-9_]|$)`, ...viewerArgs(req.userId), ...wantedArgs)
  res.json({ tag, posts: await Promise.all(rows.map((p) => serializePost(p, req.userId))) })
})

// Is this username free? Used by the "pick your username" step and Settings.
app.get('/api/handle-check', async (req, res) => {
  const h = String(req.query.h || '').trim().replace(/^@/, '').toLowerCase()
  if (!USERNAME_RE.test(h)) return res.json({ available: false, reason: `Use ${USERNAME_RULE}.` })
  if (await usernameTaken(h, req.userId || null)) return res.json({ available: false, reason: `@${h} is already taken.` })
  const why = await reservedReason(h, req.userId || null)
  res.json({ available: !why, reason: why })
})

// People to suggest while typing @ (David, Dec 23: "kind of like Instagram"):
// their username, first name or any later name starts with what's been typed.
// People you're connected to or follow come first, then other members, then
// the demo ones. Never yourself, anyone suspended, or across a block.
app.get('/api/handles', async (req, res) => {
  const start = String(req.query.q || '').replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 30).replace(/_/g, '\\_')
  const me = req.userId || ''
  const rows = await q.all(`SELECT u.*, (EXISTS (SELECT 1 FROM connections c WHERE c.user_id = ? AND c.other_id = u.id)
      OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.followee_id = u.id)) AS known
    FROM users u WHERE u.deleted_at IS NULL AND u.suspended_at IS NULL AND u.id <> ? AND ${realUser('u')}
      AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
      AND (LOWER(u.handle) LIKE ? OR LOWER(u.name) LIKE ? OR LOWER(u.name) LIKE ?)
    ORDER BY known DESC, COALESCE(u.is_seed, 0), u.name LIMIT 24`,
  me, me, me, me, me, `@${start}%`, `${start}%`, `% ${start}%`)
  const users = []
  for (const r of rows) if (users.length < 6 && await allows(r, me, 'tags')) users.push(publicUser(r))
  res.json({ users })
})

// Find people by name, username, title, area or bio. Real members come
// before the demo ones, and an empty search lists the newest members.
app.get('/api/people/search', async (req, res) => {
  const text = String(req.query.q || '').trim().replace(/^@/, '').toLowerCase().slice(0, 60)
  const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  // Advanced filters (a plan tool): a city, and only people whose ID was
  // checked. Someone who hides where they are isn't found by city.
  const city = String(req.query.city || '').trim().slice(0, 60)
  const checked = req.query.checked === '1'
  if ((city || checked) && !(await can(req.userRow, 'searchFilters'))) return err(res, 403, 'Advanced search filters come with a paid plan. See Settings → Subscription & Plans.', { code: 'plan_limit' })
  const names = city ? [...new Set([city, findCity(city, req.userRow?.country)?.name].filter(Boolean).map((x) => x.toLowerCase()))] : []
  const more = `${city ? ` AND COALESCE(privacy, '') <> 'hidden' AND LOWER(COALESCE(city, '')) IN (${names.map(() => '?').join(', ')})` : ''}${checked ? ' AND id_verified = 1' : ''}`
  const rows = text
    ? await q.all(`SELECT * FROM users u WHERE deleted_at IS NULL AND suspended_at IS NULL AND ${realUser('u')} AND (LOWER(name) LIKE ? OR LOWER(handle) LIKE ? OR LOWER(COALESCE(title, '')) LIKE ? OR LOWER(COALESCE(area, '')) LIKE ? OR LOWER(COALESCE(city, '')) LIKE ? OR LOWER(COALESCE(bio, '')) LIKE ? OR LOWER(COALESCE(skills, '')) LIKE ? OR LOWER(COALESCE(interests, '')) LIKE ?)${more}
        ORDER BY COALESCE(is_seed, 0), (LOWER(name) LIKE ? OR LOWER(handle) LIKE ?) DESC, name LIMIT 40`,
      like, like, like, like, like, like, like, like, ...names, `${text}%`, `@${text}%`)
    : await q.all(`SELECT * FROM users u WHERE deleted_at IS NULL AND suspended_at IS NULL AND ${realUser('u')}${more} ORDER BY COALESCE(is_seed, 0), created_at DESC LIMIT 40`, ...names)
  const hide = await blockedEitherWay(req.userId)
  // Left out of search, or of the newest-members list (an empty search),
  // unless you already follow or are connected with them.
  const known = new Set(!req.userId ? [] : (await q.all('SELECT followee_id AS id FROM follows WHERE follower_id = ? UNION SELECT other_id FROM connections WHERE user_id = ?', req.userId, req.userId)).map((r) => r.id))
  const found = (r) => r.id === req.userId || known.has(r.id) || readSettings(r).show[text ? 'search' : 'suggested']
  res.json({ people: rows.filter((r) => !hide.has(r.id) && found(r)).map((r) => publicUser(r)).filter(Boolean) })
})

// ── Citizen level and badges (Badging) ──────────────────────────────
// Badges for many people at once, for the cards on Explore (Dec 3: one
// request per card meant 40 at once, which used up the database's
// connections). Up to 60 people; hidden badges left out.
app.get('/api/badges', async (req, res) => {
  const ids = [...new Set(String(req.query.ids || '').split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 60)
  // Everyone at once, so it's a few questions to the database and not 17 each.
  const out = await Promise.all(ids.map(async (id) => {
    const row = await getUserById(id)
    if (!row || row.deleted_at) return [id, []]
    const j = await journey(row)
    return [id, [...j.badges, ...j.custom].filter((b) => row.id === req.userId || !b.hidden)]
  }))
  res.json({ badges: Object.fromEntries(out) })
})

app.get('/api/users/:id/journey', async (req, res) => {
  const key = req.params.id === 'me' ? req.userId : req.params.id
  const row = key && (key.startsWith('@') ? await q.get('SELECT * FROM users WHERE LOWER(handle) = LOWER(?)', key) : await getUserById(key))
  if (!row || row.deleted_at || (row.suspended_at && !req.userRow?.is_admin)) return err(res, 404, 'Person not found.')
  if (!(await canSeeProfile(row, req.userRow))) return err(res, 403, 'This profile is private.')
  const j = await journey(row)
  // Other people don't see badges you've hidden.
  if (row.id !== req.userId) {
    j.badges = j.badges.filter((b) => !b.hidden)
    j.custom = j.custom.filter((b) => !b.hidden)
    delete j.stats
    delete j.canMakeBadge
  }
  res.json(j)
})

const BADGE_STYLES = ['violet', 'blue', 'teal', 'gold', 'red', 'green', 'orange', 'silver']
// Part of the paid plans, one each (Nuel, Dec 24: "Please lock this
// feature"). Badges made before stay.
app.post('/api/badges', requireAuth, needsRoom('badges'), async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 32)
  if (name.length < 2) return err(res, 400, 'Give the badge a name.')
  const style = BADGE_STYLES.includes(req.body?.style) ? req.body.style : 'violet'
  const image = cleanCover(req.body?.image)
  if (image === null) return err(res, 400, 'That picture isn’t one we stored.')
  await q.run('INSERT INTO custom_badges (id, owner_id, name, style, image, created_at) VALUES (?, ?, ?, ?, ?, ?)', uid('bd'), req.userId, name, style, image, now())
  res.json(await journey(await getUserById(req.userId)))
})

// Show or hide a badge on your profile (earned or made).
app.post('/api/badges/:id/visibility', requireAuth, async (req, res) => {
  const id = String(req.params.id).slice(0, 60)
  const hide = !!req.body?.hidden
  if (hide) await dropPhotoBadge(req.userId, id)
  const custom = await q.get('SELECT id FROM custom_badges WHERE id = ? AND owner_id = ?', id, req.userId)
  if (custom) await q.run('UPDATE custom_badges SET hidden = ? WHERE id = ?', hide ? 1 : 0, id)
  else {
    const me = await getUserById(req.userId)
    const set = new Set(parseJson(me.hidden_badges))
    hide ? set.add(id) : set.delete(id)
    await q.run('UPDATE users SET hidden_badges = ? WHERE id = ?', JSON.stringify([...set]), req.userId)
  }
  res.json(await journey(await getUserById(req.userId)))
})

// Which badge sits on your profile photo, everywhere your photo shows
// (Nuel, Nov 27 and Dec 3: "people pick which badge or level shows on their
// profile ring"). A badge you've earned or made, 'level' for your level
// number, 'none' for nothing, or '' for the usual (level on your profile only).
app.put('/api/me/photo-badge', requireAuth, async (req, res) => {
  const id = String(req.body?.id ?? '').slice(0, 60)
  let value = ''
  if (id === 'level' || id === 'none') value = JSON.stringify({ kind: id })
  else if (id) {
    const j = await journey(await getUserById(req.userId))
    const b = [...j.badges, ...j.custom].find((x) => x.id === id)
    if (!b) return err(res, 400, 'Pick a badge you’ve earned or made.')
    if (b.hidden) return err(res, 400, 'That badge is hidden from your profile. Show it first.')
    value = JSON.stringify({ kind: 'badge', id: b.id, name: b.name, style: b.style, image: b.image || '', custom: !!b.custom })
  }
  await q.run('UPDATE users SET photo_badge = ? WHERE id = ?', value, req.userId)
  res.json({ user: await selfUser(await getUserById(req.userId)) })
})
// How your card, profile and name look, for plans and extras that include
// each. Send any of { look, profileLook, decor, chatLook }; '' goes back to the usual.
app.put('/api/me/look', requireAuth, async (req, res) => {
  const PICK = {
    look: ['cardStyles', LOOKS, 'Card designs'], profileLook: ['profileStyles', LOOKS, 'Profile themes'], decor: ['decor', DECOR, 'Decorative badges'], chatLook: ['chatStyles', LOOKS, 'Chat backgrounds'],
  }
  const set = {}
  for (const [key, [feature, choices, what]] of Object.entries(PICK)) {
    if (req.body?.[key] === undefined) continue
    const v = String(req.body[key] ?? '')
    if (v && !choices.includes(v)) return err(res, 400, 'Pick one of the choices shown.')
    if (v && !(await can(req.userRow, feature))) return err(res, 403, `${what} come with a paid plan, or on their own. See Settings → Subscription & Plans.`, { code: 'plan_limit' })
    set[key] = v
  }
  // The profile used to follow the card, so the first card change keeps it.
  if (set.look !== undefined) await q.run('UPDATE users SET profile_style = COALESCE(profile_style, card_style), card_style = ? WHERE id = ?', set.look, req.userId)
  if (set.profileLook !== undefined) await q.run('UPDATE users SET profile_style = ? WHERE id = ?', set.profileLook, req.userId)
  if (set.chatLook !== undefined) await q.run('UPDATE users SET chat_style = ? WHERE id = ?', set.chatLook, req.userId)
  if (set.decor !== undefined) await q.run('UPDATE users SET decor = ? WHERE id = ?', set.decor, req.userId)
  res.json({ user: await selfUser(await getUserById(req.userId)) })
})
// A hidden or deleted badge comes off the photo too.
async function dropPhotoBadge(userId, badgeId) {
  const row = await getUserById(userId)
  let on = null
  try { on = JSON.parse(row?.photo_badge || 'null') } catch { /* nothing chosen */ }
  if (on?.id === badgeId) await q.run("UPDATE users SET photo_badge = '' WHERE id = ?", userId)
}

app.delete('/api/badges/:id', requireAuth, async (req, res) => {
  await q.run('DELETE FROM custom_badges WHERE id = ? AND owner_id = ?', req.params.id, req.userId)
  await dropPhotoBadge(req.userId, req.params.id)
  res.json(await journey(await getUserById(req.userId)))
})

// ── Voting (quality signal, not feed fuel) ───────────────────────────
app.post('/api/vote', requireAuth, async (req, res) => {
  const { targetType, targetId, value } = req.body || {}
  if (!['post', 'comment'].includes(targetType)) return err(res, 400, 'Bad target.')
  if (![1, -1, 0].includes(value)) return err(res, 400, 'Bad vote.')
  const table = targetType === 'post' ? 'posts' : 'comments'
  const target = await q.get(`SELECT * FROM ${table} WHERE id = ?`, targetId)
  const post = target && targetType === 'comment' ? await q.get('SELECT * FROM posts WHERE id = ?', target.post_id) : target
  if (!post || !(await canSeePost(post, req.userId))) return err(res, 404, 'Target not found.')
  if (await guard.eitherBlocked(req.userId, target.author_id) || await guard.eitherBlocked(req.userId, post.author_id)) return err(res, 403, 'You can’t vote on this.')

  const existing = await q.get('SELECT value FROM votes WHERE user_id = ? AND target_type = ? AND target_id = ?', req.userId, targetType, targetId)
  // Clicking the same arrow again, or sending 0, clears the vote.
  if (value === 0 || (existing && existing.value === value)) {
    await q.run('DELETE FROM votes WHERE user_id = ? AND target_type = ? AND target_id = ?', req.userId, targetType, targetId)
  } else {
    await q.run(`INSERT INTO votes (user_id, target_type, target_id, value) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, target_type, target_id) DO UPDATE SET value = excluded.value`, req.userId, targetType, targetId, value)
  }
  const sum = (await q.get('SELECT COALESCE(SUM(value),0) AS s FROM votes WHERE target_type = ? AND target_id = ?', targetType, targetId)).s
  const myVote = (await q.get('SELECT value FROM votes WHERE user_id = ? AND target_type = ? AND target_id = ?', req.userId, targetType, targetId))?.value ?? 0
  res.json({ score: target.base_score + sum, myVote })
})

// ── Reporting + moderation ───────────────────────────────────────────
async function communityOfTarget(type, id) {
  // Public and city posts belong to no community; their reports go to
  // the 'public' queue, which admins see.
  if (type === 'post') { const p = await q.get('SELECT community_id FROM posts WHERE id = ?', id); return p ? (p.community_id || 'public') : null }
  if (type === 'comment') {
    const c = await q.get('SELECT post_id FROM comments WHERE id = ?', id)
    const p = c ? await q.get('SELECT community_id FROM posts WHERE id = ?', c.post_id) : null
    return p ? (p.community_id || 'public') : null
  }
  return null
}

// Jobs and people aren't in a community, so reports on them go to the
// VOIDAJ team (community_id 'site'), in Admin → Safety → Reports (Dec 3:
// "is there anything in place to flag ... scam job opportunities ... and
// identify impersonator accounts?").
app.post('/api/reports', requireAuth, async (req, res) => {
  const { targetType, targetId, reason } = req.body || {}
  if (!['post', 'comment', 'job', 'user'].includes(targetType)) return err(res, 400, 'Bad target.')
  // One open report per person per thing. Two taps at once take turns.
  const file = async (communityId, why) => {
    await transaction(async (t) => {
      await t.get('SELECT pg_advisory_xact_lock(hashtext(?))', `report:${req.userId}:${targetType}:${targetId}`)
      const again = await t.get("SELECT 1 FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'open'", req.userId, targetType, targetId)
      if (!again) {
        await t.run(`INSERT INTO reports (id, reporter_id, target_type, target_id, community_id, reason, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`, uid('r'), req.userId, targetType, targetId, communityId, why, now())
      }
    })
    res.json({ ok: true })
  }
  if (targetType === 'job' || targetType === 'user') {
    const row = targetType === 'job'
      ? await q.get('SELECT poster_id AS owner FROM jobs WHERE id = ?', String(targetId || ''))
      : await q.get('SELECT id AS owner FROM users WHERE id = ? AND deleted_at IS NULL', String(targetId || ''))
    if (!row) return err(res, 404, 'Target not found.')
    if (row.owner === req.userId) return err(res, 400, targetType === 'job' ? 'You can’t report your own listing.' : 'You can’t report yourself.')
    return file('site', String(reason || 'Reported').trim().slice(0, 200))
  }
  const communityId = await communityOfTarget(targetType, targetId)
  if (!communityId) return err(res, 404, 'Target not found.')
  await file(communityId, String(reason || 'Reported').trim())
})

app.get('/api/mod/reports', requireAuth, async (req, res) => {
  const mod = await q.all(`SELECT community_id FROM memberships WHERE user_id = ? AND role IN ${STAFF_SQL}`, req.userId)
  const ids = mod.map((m) => m.community_id)
  if (!ids.length) return res.json({ reports: [], communities: [] })
  const placeholders = ids.map(() => '?').join(',')
  const rows = await q.all(`SELECT * FROM reports WHERE community_id IN (${placeholders}) ORDER BY (status='open') DESC, created_at DESC`, ...ids)
  const reports = await Promise.all(rows.map(async (r) => {
    let preview = '', author = null
    if (r.target_type === 'post') {
      const p = await q.get('SELECT * FROM posts WHERE id = ?', r.target_id)
      if (p) { preview = p.title; author = publicUser(await getUserById(p.author_id)); }
    } else {
      const c = await q.get('SELECT * FROM comments WHERE id = ?', r.target_id)
      if (c) { preview = c.body; author = publicUser(await getUserById(c.author_id)); }
    }
    const comm = await q.get('SELECT name, accent FROM communities WHERE id = ?', r.community_id)
    return {
      id: r.id, targetType: r.target_type, targetId: r.target_id, reason: r.reason,
      status: r.status, action: r.action, createdAt: r.created_at,
      community: { id: r.community_id, name: comm?.name, accent: comm?.accent },
      reporter: publicUser(await getUserById(r.reporter_id)), preview, author,
    }
  }))
  res.json({ reports, communities: ids })
})

// Change someone's role in a community. Owners can make admins and
// moderators; admins can make moderators. Nobody changes their own role or
// the role of someone at or above their own rank, and ownership itself
// can't be handed over here.
app.post('/api/communities/:id/roles', requireAuth, async (req, res) => {
  const communityId = req.params.id
  const { userId, role } = req.body || {}
  if (!['admin', 'moderator', 'member'].includes(role)) return err(res, 400, 'Pick admin, moderator or member.')
  if (userId === req.userId) return err(res, 400, 'You can’t change your own role.')
  const mine = await roleIn(req.userId, communityId)
  const theirs = await roleIn(userId, communityId)
  if (!theirs) return err(res, 404, 'That person isn’t a member of this community.')
  const myRank = ROLE_RANK[mine] ?? 0
  if (myRank < ROLE_RANK.admin) return err(res, 403, 'Only owners and admins can change roles.')
  if (ROLE_RANK[theirs] >= myRank || ROLE_RANK[role] >= myRank) return err(res, 403, 'You can only manage roles below your own.')
  if (theirs === role) return res.json({ ok: true, role })
  await q.run('UPDATE memberships SET role = ?, role_set_at = ? WHERE user_id = ? AND community_id = ?', role, now(), userId, communityId)
  const target = await getUserById(userId)
  await logAction(communityId, req.userId, 'role.changed', { targetType: 'user', targetId: userId, targetUserId: userId, summary: `${theirs} → ${role}` })
  res.json({ ok: true, role, user: publicUser(target) })
})

// Moderation history for the communities you're staff in.
app.get('/api/mod/history', requireAuth, async (req, res) => {
  const staffIn = (await q.all(`SELECT community_id FROM memberships WHERE user_id = ? AND role IN ${STAFF_SQL}`, req.userId)).map((r) => r.community_id)
  const ids = req.query.community ? staffIn.filter((id) => id === req.query.community) : staffIn
  if (!ids.length) return res.json({ entries: [] })
  const rows = await q.all(`SELECT * FROM mod_log WHERE community_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 100`, ...ids)
  const people = new Map()
  const person = async (id) => {
    if (!id) return null
    if (!people.has(id)) people.set(id, publicUser(await getUserById(id)))
    return people.get(id)
  }
  const entries = []
  for (const r of rows) {
    entries.push({
      id: r.id, communityId: r.community_id, action: r.action, at: r.created_at,
      targetType: r.target_type, targetId: r.target_id, summary: r.summary,
      actor: await person(r.actor_id), targetUser: await person(r.target_user_id),
    })
  }
  res.json({ entries })
})

// The moderator's home screen: every community you moderate with its
// numbers, the people in them, and what's been happening lately.
const WEEK_MS = 7 * 24 * 3600 * 1000
app.get('/api/mod/dashboard', requireAuth, async (req, res) => {
  const mine = await q.all(`SELECT community_id, created_at FROM memberships WHERE user_id = ? AND role IN ${STAFF_SQL}`, req.userId)
  const ids = mine.map((m) => m.community_id)
  if (!ids.length) return res.json({ communities: [], members: [], activity: [] })
  const inIds = ids.map(() => '?').join(',')
  const t = now(), week = t - WEEK_MS, activeSince = t - 5 * 60 * 1000

  const rows = await q.all(`SELECT * FROM communities WHERE id IN (${inIds})`, ...ids)
  const communities = await Promise.all(rows.map(async (c) => {
    const [joined, activeNow, activeWeek, newWeek, posts, postsWeek, openReports, resolvedWeek, events] = await Promise.all([
      q.get('SELECT COUNT(*) AS n FROM memberships WHERE community_id = ?', c.id),
      q.get('SELECT COUNT(*) AS n FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND u.last_seen_at > ?', c.id, activeSince),
      q.get('SELECT COUNT(*) AS n FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND u.last_seen_at > ?', c.id, week),
      q.get('SELECT COUNT(*) AS n FROM memberships WHERE community_id = ? AND created_at > ?', c.id, week),
      q.get('SELECT COUNT(*) AS n FROM posts WHERE community_id = ? AND hidden = 0', c.id),
      q.get('SELECT COUNT(*) AS n FROM posts WHERE community_id = ? AND hidden = 0 AND created_at > ?', c.id, week),
      q.get("SELECT COUNT(*) AS n FROM reports WHERE community_id = ? AND status = 'open'", c.id),
      q.get("SELECT COUNT(*) AS n FROM reports WHERE community_id = ? AND status <> 'open' AND resolved_at > ?", c.id, week),
      q.get('SELECT COUNT(*) AS n FROM events WHERE community_id = ? AND date >= ?', c.id, new Date(t).toISOString().slice(0, 10)),
    ])
    return {
      ...(await serializeCommunity(c, req.userId)),
      stats: {
        joined: joined.n, activeNow: activeNow.n, activeWeek: activeWeek.n, newWeek: newWeek.n,
        posts: posts.n, postsWeek: postsWeek.n, openReports: openReports.n, resolvedWeek: resolvedWeek.n,
        upcomingEvents: events.n,
      },
    }
  }))

  const memberRows = await q.all(`SELECT u.*, m.community_id, m.role, m.created_at AS joined_at
    FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.community_id IN (${inIds}) ORDER BY u.last_seen_at DESC NULLS LAST, m.created_at DESC LIMIT 200`, ...ids)
  const members = memberRows.map((r) => ({ user: publicUser(r), communityId: r.community_id, role: r.role, joinedAt: r.joined_at }))

  // Recent activity: joins, posts, comments, events and reports, newest first.
  const [joins, posts, comments, events, reports] = await Promise.all([
    q.all(`SELECT u.*, m.community_id, m.created_at AS at FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.community_id IN (${inIds}) AND m.created_at IS NOT NULL ORDER BY m.created_at DESC LIMIT 15`, ...ids),
    q.all(`SELECT u.*, p.id AS post_id, p.title AS item_title, p.loom_of, p.community_id, p.created_at AS at FROM posts p JOIN users u ON u.id = p.author_id
      WHERE p.community_id IN (${inIds}) AND p.hidden = 0 ORDER BY p.created_at DESC LIMIT 15`, ...ids),
    q.all(`SELECT u.*, c.body AS item_body, p.id AS post_id, p.title AS item_title, p.loom_of, p.community_id, c.created_at AS at FROM comments c
      JOIN posts p ON p.id = c.post_id JOIN users u ON u.id = c.author_id
      WHERE p.community_id IN (${inIds}) AND c.hidden = 0 ORDER BY c.created_at DESC LIMIT 15`, ...ids),
    q.all(`SELECT u.*, e.id AS event_id, e.title AS item_title, e.community_id, e.created_at AS at FROM events e JOIN users u ON u.id = e.creator_id
      WHERE e.community_id IN (${inIds}) ORDER BY e.created_at DESC LIMIT 15`, ...ids),
    q.all(`SELECT u.*, r.reason, r.target_type, r.community_id, r.created_at AS at FROM reports r JOIN users u ON u.id = r.reporter_id
      WHERE r.community_id IN (${inIds}) ORDER BY r.created_at DESC LIMIT 15`, ...ids),
  ])
  const titled = await titlesFor([...posts, ...comments].map((r) => r.loom_of), req.userId)
  const item = (type, r, extra) => ({ type, at: r.at, communityId: r.community_id, actor: publicUser(r), ...extra })
  const activity = [
    ...joins.map((r) => item('join', r, {})),
    ...posts.map((r) => item('post', r, { title: titled(r.item_title, r.loom_of), link: `/post/${r.post_id}` })),
    ...comments.map((r) => item('comment', r, { title: titled(r.item_title, r.loom_of), text: r.item_body.slice(0, 120), link: `/post/${r.post_id}` })),
    ...events.map((r) => item('event', r, { title: r.item_title, link: `/community/${r.community_id}?tab=events` })),
    ...reports.map((r) => item('report', r, { title: r.reason, text: r.target_type })),
  ].filter((a) => a.at).sort((a, b) => b.at - a.at).slice(0, 25)

  res.json({ communities, members, activity })
})

app.post('/api/reports/:id/resolve', requireAuth, async (req, res) => {
  const report = await q.get('SELECT * FROM reports WHERE id = ?', req.params.id)
  if (!report) return err(res, 404, 'Report not found.')
  if (!isStaff(await roleIn(req.userId, report.community_id))) return err(res, 403, 'You do not moderate that community.')
  const action = req.body?.action === 'remove' ? 'remove' : 'dismiss'
  const table = report.target_type === 'post' ? 'posts' : 'comments'
  const target = await q.get(`SELECT * FROM ${table} WHERE id = ?`, report.target_id)
  if (action === 'remove') await q.run(`UPDATE ${table} SET hidden = 1 WHERE id = ?`, report.target_id)
  await logAction(report.community_id, req.userId, action === 'remove' ? 'content.removed' : 'report.dismissed', {
    targetType: report.target_type, targetId: report.target_id, targetUserId: target?.author_id ?? null,
    summary: `${(target?.title || target?.body || '').slice(0, 120)} — reported for: ${report.reason}`,
  })
  await q.run("UPDATE reports SET status = ?, action = ?, resolved_at = ?, resolver_id = ? WHERE id = ?", action === 'remove' ? 'resolved' : 'dismissed', action, now(), req.userId, report.id)
  res.json({ ok: true })
})

// ── Quick Jobs ───────────────────────────────────────────────────────
// Local trade/gig work with an "ID verified" trust signal. Posting a job
// notifies (via poll) anyone whose job_skills include that category.
app.get('/api/jobs', async (req, res) => {
  const { category, matchMine } = req.query
  let rows
  // Jobs only: a service is someone offering the same work, not hiring (Nuel, Dec 28).
  if (matchMine === '1' && req.userId) {
    const mySkills = parseJson(req.userRow.job_skills)
    if (!mySkills.length) rows = []
    else {
      const placeholders = mySkills.map(() => '?').join(',')
      rows = await q.all(`SELECT * FROM jobs WHERE status = 'open' AND ${notBySample('poster_id')} AND category IN (${placeholders}) AND COALESCE(kind, 'job') <> 'service' ORDER BY ${bumpedFirst()}`, ...mySkills)
    }
  } else if (category) {
    rows = await q.all(`SELECT * FROM jobs WHERE status = 'open' AND ${notBySample('poster_id')} AND category = ? ORDER BY ${bumpedFirst()}`, category)
  } else {
    rows = await q.all(`SELECT * FROM jobs WHERE status = 'open' AND ${notBySample('poster_id')} ORDER BY ${bumpedFirst()}`)
  }
  res.json({ jobs: await Promise.all(rows.map((j) => serializeJob(j, req.userId))) })
})

app.post('/api/jobs', requireAuth, guard.requireConfirmed, (req, res, next) => needsRoom(req.body?.kind === 'service' ? 'services' : 'jobs')(req, res, next), async (req, res) => {
  const { title, category, description, area, budget, verifiedOnly, timing, openToOffers } = req.body || {}
  const kind = req.body?.kind === 'service' ? 'service' : 'job'
  const opportunity = JOB_OPPORTUNITIES.includes(req.body?.opportunity) ? req.body.opportunity : 'paid'
  const arrangement = JOB_ARRANGEMENTS.includes(req.body?.arrangement) ? req.body.arrangement : (req.body?.remote ? 'remote' : 'local')
  const remote = arrangement !== 'local'
  if (!title?.trim()) return err(res, 400, kind === 'service' ? 'Give the service a title.' : 'Give the job a title.')
  if (opportunity === 'exchange' && !String(req.body?.exchange || '').trim()) return err(res, 400, 'Say what you’d like in return.')
  if (!category?.trim()) return err(res, 400, 'Pick a category.')
  if (!(await guard.writeGuard(req, res))) return
  const country = req.userRow.country || DEFAULT_COUNTRY
  const currency = cleanCurrency(req.body?.currency) || currencyOf(country)
  const id = uid('j')
  const when = JOB_TIMINGS.includes(timing) ? timing : 'Flexible'
  await q.run(`INSERT INTO jobs (id, poster_id, title, category, description, area, city, budget, verified_only, timing, remote, open_to_offers, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, req.userId, title.trim(), category, (description || '').trim(), (area || '').trim(),
    // "Verified only" would be a promise we can't keep while the badge is
    // self-assigned, so no new job carries it until verification is real.
    req.userRow.city || '', opportunity === 'paid' ? (budget || '').trim() : '', VERIFICATION_IS_REAL && verifiedOnly ? 1 : 0, when, remote ? 1 : 0,
    opportunity === 'paid' && openToOffers !== false ? 1 : 0, now())
  await q.run('UPDATE jobs SET kind = ?, opportunity = ?, arrangement = ?, exchange = ?, country = ?, currency = ?, status_at = ? WHERE id = ?',
    kind, opportunity, arrangement, opportunity === 'exchange' ? String(req.body.exchange).trim().slice(0, 200) : '', country, currency, now(), id)
  // How many people the job needs (Nuel, Dec 11); services are one provider.
  const needed = kind === 'job' ? Math.min(20, Math.max(1, Math.floor(Number(req.body?.workersNeeded) || 1))) : 1
  if (needed > 1) await q.run('UPDATE jobs SET workers_needed = ? WHERE id = ?', needed, id)
  res.json({ job: await serializeJob(await q.get('SELECT * FROM jobs WHERE id = ?', id), req.userId) })
})

const JOB_TIMINGS = ['Today', 'This week', 'This weekend', 'Flexible']
const JOB_OPPORTUNITIES = ['paid', 'volunteer', 'free', 'exchange']
const JOB_ARRANGEMENTS = ['local', 'remote', 'hybrid']

// Emails whoever posted the job that someone wants to do it (David, Dec 24:
// "do i get a notification"). The bell picks it up from job_interests. One
// email per person per job a day, however often they tap, and 20 a day in all.
async function tellPoster(job, me, offer = '') {
  const poster = await getUserById(job.poster_id)
  push(job.poster_id, 'jobs', { title: offer ? 'New offer' : 'Someone is interested', body: `${me.name}: ${job.title}${offer ? ` · ${offer}` : ''}`, link: `/jobs?job=${job.id}`, from: me.id, once: `job:${job.id}:${me.id}${offer ? ':offer' : ''}` })
  if (!wantsEmail(poster, 'jobs')) return
  if (await guard.eitherBlocked(job.poster_id, me.id)) return
  const day = 24 * 60 * 60 * 1000
  const once = `job-interest:${job.id}:${me.id}${offer ? ':offer' : ''}`
  const all = `job-interest-to:${job.poster_id}`
  if (await guard.over(once, { max: 1, windowMs: day }) || await guard.over(all, { max: 20, windowMs: day })) return
  await guard.record(once)
  await guard.record(all)
  const what = job.kind === 'service' ? 'your service' : 'your job'
  const heading = offer ? `${me.name} made an offer on ${what}` : job.kind === 'service' ? `${me.name} is interested in your service` : `${me.name} wants to do your job`
  const mail = noticeEmail({
    subject: `${heading}: ${job.title}`, name: poster.name, heading, off: offLink(poster.id, 'jobs'),
    paragraphs: [`${heading}, “${job.title}”${offer ? `: ${offer}` : ''}.`, `Open it on voidaj.com in Quick Jobs → My jobs to see who it is${job.kind === 'service' ? '' : ' and hire them'}.`],
  })
  await guard.sendMail(poster.email, mail.subject, mail.text, mail.html, offHeaders(poster.id, 'jobs'))
}

// Jobs for ID-checked people only. Paying doesn't skip the check (Nuel, Dec
// 24: "they must still do check"; for a few days in December members could).
const mayApply = (job, me) => !VERIFICATION_IS_REAL || !job.verified_only || !!me.id_verified

// Make an offer: your own price and a note. Sending it again changes it.
app.post('/api/jobs/:id/offer', requireAuth, async (req, res) => {
  const job = await q.get('SELECT * FROM jobs WHERE id = ?', req.params.id)
  if (!job) return err(res, 404, 'Job not found.')
  if (job.poster_id === req.userId) return err(res, 400, 'This is your own job.')
  if (!mayApply(job, req.userRow)) return err(res, 403, 'This job is only for people whose ID we’ve checked. You can do the check in Settings → Verification.', { code: 'id_first' })
  if (job.open_to_offers === 0) return err(res, 400, 'This job has a fixed price.')
  if (job.status !== 'open') return err(res, 400, 'This job isn’t taking offers any more.')
  const offer = String(req.body?.offer || '').trim().slice(0, 40)
  if (!offer) return err(res, 400, 'Enter your price.')
  const note = String(req.body?.note || '').trim().slice(0, 300)
  await q.run(`INSERT INTO job_interests (job_id, user_id, created_at, offer, offer_note) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (job_id, user_id) DO UPDATE SET offer = EXCLUDED.offer, offer_note = EXCLUDED.offer_note`, job.id, req.userId, now(), offer, note)
  await tellPoster(job, req.userRow, offer).catch((e) => console.error('[jobs] interest email', e.message))
  res.json({ job: await serializeJob(job, req.userId) })
})

app.post('/api/jobs/:id/interest', requireAuth, async (req, res) => {
  const job = await q.get('SELECT * FROM jobs WHERE id = ?', req.params.id)
  if (!job) return err(res, 404, 'Job not found.')
  if (job.poster_id === req.userId) return err(res, 400, 'This is your own job.')
  if (!mayApply(job, req.userRow)) return err(res, 403, 'This job is only for people whose ID we’ve checked. You can do the check in Settings → Verification.', { code: 'id_first' })
  // Tapping again takes your interest back.
  const { changes } = await q.run('DELETE FROM job_interests WHERE job_id = ? AND user_id = ?', job.id, req.userId)
  if (!changes && job.status !== 'open') return err(res, 400, 'This job isn’t taking applications any more.')
  if (!changes) await q.run('INSERT INTO job_interests (job_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', job.id, req.userId, now())
  if (!changes) await tellPoster(job, req.userRow).catch((e) => console.error('[jobs] interest email', e.message))
  res.json({ job: await serializeJob(job, req.userId) })
})

// ── Job history: an applicant's own tracker ─────────────────────────
// "applied" reads as "waiting to hear back" in the UI.
const APPLICATION_STATUSES = ['applied', 'talking', 'hired', 'declined', 'withdrawn']

// People who do work, for Quick Jobs → Find people: everyone who has listed
// the kinds of job they do, with how many jobs they've been hired for.
// Only what publicUser already shows (location follows their privacy).
app.get('/api/pros', async (req, res) => {
  const [rows, hired] = await Promise.all([
    q.all("SELECT * FROM users WHERE job_skills IS NOT NULL AND job_skills <> '[]' AND deleted_at IS NULL ORDER BY COALESCE(id_verified, 0) DESC, last_seen_at DESC NULLS LAST"),
    q.all("SELECT user_id, COUNT(*)::int AS n FROM job_interests WHERE status = 'hired' GROUP BY user_id"),
  ])
  const done = Object.fromEntries(hired.map((h) => [h.user_id, h.n]))
  // Anyone who has turned work visibility off is left out of the directory.
  res.json({
    pros: rows
      .filter((r) => r.id !== req.userId && !readSettings(r).workPrivate && readSettings(r).show.search)
      .map((r) => ({ ...publicUser(r), jobSkills: parseJson(r.job_skills), jobsDone: done[r.id] || 0 })),
  })
})

app.get('/api/me/jobs', requireAuth, async (req, res) => {
  const [interests, postedRows] = await Promise.all([
    q.all('SELECT * FROM job_interests WHERE user_id = ? ORDER BY created_at DESC', req.userId),
    q.all('SELECT * FROM jobs WHERE poster_id = ? ORDER BY created_at DESC', req.userId),
  ])
  const applied = (await Promise.all(interests.map(async (i) => {
    const row = await q.get('SELECT * FROM jobs WHERE id = ?', i.job_id)
    if (!row) return null
    return {
      job: await serializeJob(row, req.userId),
      status: i.status || 'applied',
      appliedAt: i.created_at,
      statusAt: i.status_at || i.created_at,
      note: i.note || '',
    }
  }))).filter(Boolean)
  const posted = await Promise.all(postedRows.map((r) => serializeJob(r, req.userId)))
  res.json({ applied, posted })
})

app.patch('/api/jobs/:id/application', requireAuth, async (req, res) => {
  const { status, note } = req.body || {}
  if (status != null && !APPLICATION_STATUSES.includes(status)) return err(res, 400, 'Unknown status.')
  const cur = await q.get('SELECT * FROM job_interests WHERE job_id = ? AND user_id = ?', req.params.id, req.userId)
  if (!cur) return err(res, 404, 'You haven\u2019t applied to that job.')
  await q.run('UPDATE job_interests SET status = ?, status_at = ?, note = ? WHERE job_id = ? AND user_id = ?',
    status ?? cur.status, status && status !== cur.status ? now() : cur.status_at,
    note != null ? String(note).trim().slice(0, 280) : cur.note, req.params.id, req.userId)
  res.json({ ok: true })
})

// ── Voices: extra, separately shareable versions of a profile ──────────
// Each voice has its own handle and shows only the sections picked for it;
// the public view never reveals which account it belongs to.
// How many someone can have is in server/plans.js (`profiles`, the main one
// included). Anyone who made more keeps them.
const VOICE_SECTIONS = ['about', 'interests', 'skills', 'work', 'communities', 'posts', 'offers', 'portfolio']
const HANDLE_RE = /^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/

const text = (v, max) => String(v ?? '').trim().slice(0, max)
const tags = (v) => (Array.isArray(v) ? v : []).map((t) => text(t, 40)).filter(Boolean).slice(0, 20)
const items = (v, shape) => (Array.isArray(v) ? v : []).slice(0, 12)
  .map((it) => Object.fromEntries(Object.entries(shape).map(([k, max]) => [k, text(it?.[k], max)])))
  .filter((it) => Object.values(it).some(Boolean))

function cleanVoiceContent(sections, c = {}) {
  const out = {}
  if (sections.includes('about')) out.about = { text: text(c.about?.text, 600) }
  if (sections.includes('interests')) out.interests = { tags: tags(c.interests?.tags) }
  if (sections.includes('skills')) out.skills = { tags: tags(c.skills?.tags) }
  if (sections.includes('work')) out.work = { items: items(c.work?.items, { role: 80, org: 80, years: 40 }) }
  // Posts are drawn from the chosen communities, so keep the ids for either section.
  if (sections.includes('communities') || sections.includes('posts')) out.communities = { ids: tags(c.communities?.ids) }
  if (sections.includes('offers')) out.offers = { items: items(c.offers?.items, { title: 80, detail: 200, rate: 40 }) }
  if (sections.includes('portfolio')) {
    out.portfolio = { items: items(c.portfolio?.items, { title: 80, description: 280, link: 300 })
      .map((p) => ({ ...p, link: /^https?:\/\//i.test(p.link) ? p.link : '' })) }
  }
  return out
}

const voiceOut = (row) => ({
  id: row.id, name: row.name, handle: row.handle, headline: row.headline,
  sections: parseJson(row.sections), content: parseJson(row.content, {}), createdAt: row.created_at,
})

async function handleTaken(handle, exceptVoiceId) {
  const v = await q.get('SELECT id FROM voices WHERE handle = ?', handle)
  if (v && v.id !== exceptVoiceId) return true
  const u = await q.get("SELECT id FROM users WHERE LOWER(REPLACE(handle, '@', '')) = ?", handle)
  return !!u
}

async function readVoiceBody(req, res, existing) {
  const b = req.body || {}
  const name = text(b.name ?? existing?.name, 40)
  const handle = text(b.handle ?? existing?.handle, 30).toLowerCase().replace(/^@/, '')
  const sections = (Array.isArray(b.sections) ? b.sections : parseJson(existing?.sections))
    .filter((s, i, a) => VOICE_SECTIONS.includes(s) && a.indexOf(s) === i)
  if (!name) return err(res, 400, 'Give this profile a name, like \u201cWork\u201d.')
  if (!HANDLE_RE.test(handle)) return err(res, 400, 'Usernames are 3\u201320 characters: letters, numbers, dots or underscores.')
  if (!sections.length) return err(res, 400, 'Pick at least one section for people to see.')
  if (await handleTaken(handle, existing?.id)) return err(res, 409, `@${handle} is taken. Try another.`)
  // Communities can only be ones the member actually belongs to.
  const content = cleanVoiceContent(sections, b.content ?? parseJson(existing?.content, {}))
  if (content.communities) {
    const mine = new Set((await q.all('SELECT community_id FROM memberships WHERE user_id = ?', req.userId)).map((r) => r.community_id))
    content.communities.ids = content.communities.ids.filter((id) => mine.has(id))
  }
  return { name, handle, headline: text(b.headline ?? existing?.headline, 120), sections, content }
}

app.get('/api/voices', requireAuth, async (req, res) => {
  const rows = await q.all('SELECT * FROM voices WHERE user_id = ? ORDER BY created_at ASC', req.userId)
  const { profiles } = await entitlementsFor(req.userRow)
  res.json({ voices: rows.map(voiceOut), max: profiles })
})

app.post('/api/voices', requireAuth, needsRoom('profiles'), async (req, res) => {
  const v = await readVoiceBody(req, res)
  if (!v || res.headersSent) return
  const id = uid('v')
  await q.run('INSERT INTO voices (id, user_id, name, handle, headline, sections, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, req.userId, v.name, v.handle, v.headline, JSON.stringify(v.sections), JSON.stringify(v.content), now())
  res.json({ voice: voiceOut(await q.get('SELECT * FROM voices WHERE id = ?', id)) })
})

app.patch('/api/voices/:id', requireAuth, async (req, res) => {
  const existing = await q.get('SELECT * FROM voices WHERE id = ? AND user_id = ?', req.params.id, req.userId)
  if (!existing) return err(res, 404, 'Profile not found.')
  const v = await readVoiceBody(req, res, existing)
  if (!v || res.headersSent) return
  await q.run('UPDATE voices SET name = ?, handle = ?, headline = ?, sections = ?, content = ? WHERE id = ?',
    v.name, v.handle, v.headline, JSON.stringify(v.sections), JSON.stringify(v.content), existing.id)
  res.json({ voice: voiceOut(await q.get('SELECT * FROM voices WHERE id = ?', existing.id)) })
})

app.delete('/api/voices/:id', requireAuth, async (req, res) => {
  const row = await q.get('SELECT * FROM voices WHERE id = ? AND user_id = ?', req.params.id, req.userId)
  if (!row) return err(res, 404, 'Profile not found.')
  const { days } = await deleteProfile(row, req.userId)
  res.json({ ok: true, days })
})

// Public view of one voice. Deliberately omits the owner's id, handle and
// main-profile link: a work voice shouldn't lead back to the personal one.
app.get('/api/v/:handle', async (req, res) => {
  const row = await q.get('SELECT * FROM voices WHERE handle = ?', String(req.params.handle).toLowerCase())
  if (!row) return err(res, 404, 'No profile with that username.')
  const owner = await getUserById(row.user_id)
  if (!owner || owner.deleted_at || (owner.suspended_at && !req.userRow?.is_admin)) return err(res, 404, 'No profile with that username.')
  const voice = voiceOut(row)
  const resolved = { ...voice.content }
  if (voice.sections.includes('communities') || voice.sections.includes('posts')) {
    const ids = voice.content.communities?.ids || []
    const comms = ids.length
      ? await q.all(`SELECT id, name, tagline, accent FROM communities WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids)
      : []
    if (voice.sections.includes('communities')) resolved.communities = { list: comms }
    if (voice.sections.includes('posts')) {
      const postRows = ids.length
        ? await q.all(`SELECT * FROM posts WHERE author_id = ? AND hidden = 0 AND community_id IN (${ids.map(() => '?').join(',')}) AND ${visibleSql()} ORDER BY created_at DESC LIMIT 5`, row.user_id, ...ids, ...viewerArgs(req.userId))
        : []
      resolved.posts = { list: await Promise.all(postRows.map((p) => serializePost(p, req.userId))) }
    }
  }
  res.json({
    voice: { ...voice, content: resolved },
    owner: owner ? { name: owner.name, color: owner.color, idVerified: !!owner.id_verified } : null,
  })
})

// ── Direct messages ──────────────────────────────────────────────────
// What a message is about. The client says which job, post, event,
// community or profile; the title, picture and link come from the
// database where they can, so nobody can label a chat with a fake job.
const CONTEXT_KINDS = ['job', 'post', 'event', 'community', 'profile', 'person', 'map', 'business', 'status']
async function messageContext(raw, other) {
  const kind = raw?.kind
  if (!CONTEXT_KINDS.includes(kind)) return null
  const id = String(raw.id || '').slice(0, 80)
  const clip = (v, n = 90) => String(v || '').trim().slice(0, n)
  if (kind === 'job') {
    const j = await q.get('SELECT id, title, budget, area, city, category FROM jobs WHERE id = ?', id)
    return j && { kind, id: j.id, title: j.title, sub: [j.budget, j.area || j.city].filter(Boolean).join(' · '), category: j.category, link: `/jobs?job=${j.id}` }
  }
  if (kind === 'post') {
    const p = await q.get(`SELECT id, title, body, media, loom_of FROM posts WHERE id = ? AND hidden = 0 AND ${NOT_FOLLOWERS_ONLY} AND ${openSql()}`, id, ...openArgs(''))
    const img = p && parseJson(p.media).find((m) => m.kind === 'image' && !String(m.src).startsWith('data:'))
    const title = p && (await titlesFor([p.loom_of], ''))(p.title, p.loom_of)
    return p && { kind, id: p.id, title: clip(title || p.body, 80), sub: 'Post', image: img?.src || '', link: `/post/${p.id}` }
  }
  if (kind === 'community') {
    const c = await q.get('SELECT id, name, cover FROM communities WHERE id = ?', id)
    return c && { kind, id: c.id, title: c.name, sub: 'Community', image: String(c.cover || '').startsWith('data:') ? '' : c.cover || '', link: `/community/${c.id}` }
  }
  if (kind === 'event') {
    const e = await q.get('SELECT id, title, date, time, venue, cover FROM events WHERE id = ?', id)
    if (e) return { kind, id: e.id, title: e.title, sub: [e.date, e.time, e.venue].filter(Boolean).join(' · '), image: String(e.cover || '').startsWith('data:') ? '' : e.cover || '', link: `/event/${e.id}` }
    // The city calendar ships with the app, so take its title as given.
    if (/^ev-[\w-]+$/.test(id)) return { kind, id, title: clip(raw.title), sub: clip(raw.sub), image: /^\/images\/[\w/-]+\.jpg$/.test(raw.image || '') ? raw.image : '', link: `/event/${id}` }
    return null
  }
  if (kind === 'profile') return { kind, id: other.id, title: other.name, sub: 'From their profile', link: `/profile/${other.id}` }
  // Someone's profile, sent to a third person (Nuel, Nov 28).
  if (kind === 'person') {
    const u = await q.get('SELECT id, name, handle, title, photo FROM users WHERE id = ? AND deleted_at IS NULL', id)
    return u && { kind, id: u.id, title: u.name, sub: [u.handle, u.title].filter(Boolean).join(' · '), image: String(u.photo || '').startsWith('data:') ? '' : u.photo || '', link: `/profile/${u.id}` }
  }
  if (kind === 'map') return { kind, id: clip(raw.id, 40), title: clip(raw.title || raw.id, 40), sub: 'From My City', link: '/city' }
  if (kind === 'business') return businessContext(raw, other)
  // A reply or reaction to someone's status. The status itself is gone after
  // 24 hours, so the card keeps a short copy of what it said.
  if (kind === 'status') return statusContext(id)
  return null
}

// A reply to a status that's gone says so, instead of looking like it could
// still be opened (Nuel, Dec 26).
async function markOldStatuses(messages) {
  const ids = [...new Set(messages.filter((m) => m.context?.kind === 'status').map((m) => m.context.id))]
  if (!ids.length) return messages
  const live = new Set((await q.all('SELECT id FROM statuses WHERE id = ANY(?) AND expires_at > ?', ids, now())).map((x) => x.id))
  return messages.map((m) => (m.context?.kind === 'status' && !live.has(m.context.id) ? { ...m, context: { ...m.context, expired: true } } : m))
}
// A card about a post keeps a copy of its title. Whoever is reading sees the
// words only while they can still open the post, and, on a loom, the post it
// spreads. `list` is anything with a `context`: messages or conversations.
async function freshPostCards(list, userId) {
  const ids = [...new Set(list.filter((m) => m.context?.kind === 'post').map((m) => m.context.id))]
  if (!ids.length) return list
  const rows = await q.all(`SELECT id, title, body, loom_of FROM posts WHERE id IN (${ids.map(() => '?').join(', ')}) AND COALESCE(hidden, 0) = 0 AND ${visibleSql()}`, ...ids, ...viewerArgs(userId))
  const titled = await titlesFor(rows.map((p) => p.loom_of), userId)
  const open = new Map(rows.map((p) => [p.id, String(titled(p.title, p.loom_of) || p.body || '').trim().slice(0, 80)]))
  return list.map((m) => {
    if (m.context?.kind !== 'post') return m
    const context = open.has(m.context.id) ? { ...m.context, title: open.get(m.context.id) } : { kind: 'post', id: m.context.id, title: 'a post that isn’t available', sub: '', image: '', link: '', expired: true }
    return { ...m, context }
  })
}
async function statusContext(id) {
  const st = await q.get('SELECT id, user_id, image, text, video FROM statuses WHERE id = ?', id)
  if (!st) return null
  return { kind: 'status', id: st.id, ownerId: st.user_id, title: String(st.text || '').trim().slice(0, 80) || (st.video ? 'Video' : 'Photo'),
    sub: 'Status', image: String(st.image || '').startsWith('data:') ? '' : st.image || '', link: '' }
}

// Disappearing messages: expired ones are deleted for both people whenever
// either of them opens their messages (and by the hourly cron).
const dropExpiredDms = (userId) => q.run('DELETE FROM dm_messages WHERE expires_at IS NOT NULL AND expires_at <= ? AND (from_id = ? OR to_id = ?)', now(), userId, userId)

app.get('/api/messages', requireAuth, async (req, res) => {
  await dropExpiredDms(req.userId)
  const rows = await q.all(`
    SELECT CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other_id, MAX(created_at) AS last_at
    FROM dm_messages WHERE (from_id = ? OR to_id = ?) AND ${SEEN_DM} GROUP BY 1 ORDER BY last_at DESC
  `, req.userId, req.userId, req.userId, req.userId, req.userId, req.userId)
  const seen = [req.userId, req.userId, req.userId]
  const [blockedSet, prefs, quiet] = await Promise.all([guard.blockedIds(req.userId).then((l) => new Set(l)), prefsFor(req.userId, 'dm'), quietIds(req.userId)])
  const conversations = (await Promise.all(rows.map(async (r) => {
    const other = publicUser(await getUserById(r.other_id))
    // Counted before the last message is read: one arriving in between is then
    // new next time, instead of being counted now with the old one's words.
    const unread = (await q.get('SELECT COUNT(*) AS n FROM dm_messages WHERE from_id = ? AND to_id = ? AND read = 0', r.other_id, req.userId)).n
    const last = await q.get(`SELECT body, media, created_at, deleted_at FROM dm_messages
      WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND (expires_at IS NULL OR expires_at > ?) AND ${SEEN_DM}
      ORDER BY created_at DESC LIMIT 1`, req.userId, r.other_id, r.other_id, req.userId, now(), ...seen)
    // The most recent thing the conversation was about, and whether you've
    // ever written back (if not, it's a request).
    const [origin, replied] = await Promise.all([
      q.get(`SELECT context FROM dm_messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND context <> '' AND ${SEEN_DM}
        ORDER BY created_at DESC LIMIT 1`, req.userId, r.other_id, r.other_id, req.userId, ...seen),
      q.get('SELECT 1 FROM dm_messages WHERE from_id = ? AND to_id = ? LIMIT 1', req.userId, r.other_id),
    ])
    return {
      other, blocked: blockedSet.has(r.other_id), lastMessage: lastLine(last), lastAt: last?.created_at ?? r.last_at, unread: blockedSet.has(r.other_id) ? 0 : unread,
      context: origin ? parseJson(origin.context, null) : null, request: !replied,
      ...prefView(prefs.get(r.other_id), last?.created_at ?? r.last_at), ...(quiet.has(r.other_id) ? { muted: true } : {}),
    }
  }))).filter((c) => c.other)
  res.json({ conversations: await freshPostCards(conversations, req.userId) })
})

// Disappearing messages: one timer per pair of people (Nuel, Dec 20).
// Setting a timer is a Neighbour referral unlock when an admin has that lock
// on (server/unlocks.js); anyone in the chat can always switch it off.
const VANISH_CHOICES = [0, 24 * 3600, 7 * 24 * 3600, 90 * 24 * 3600]
const pairOf = (x, y) => (x < y ? [x, y] : [y, x])
const vanishFor = async (x, y) => Number((await q.get('SELECT seconds FROM dm_vanish WHERE a_id = ? AND b_id = ?', ...pairOf(x, y)))?.seconds || 0)
app.post('/api/messages/:userId/vanish', requireAuth, async (req, res) => {
  const other = await getUserById(req.params.userId)
  if (!other) return err(res, 404, 'Person not found.')
  const seconds = Number(req.body?.seconds)
  if (!VANISH_CHOICES.includes(seconds)) return err(res, 400, 'Choose Off, 24 hours, 7 days or 90 days.')
  if (seconds && !(await hasUnlock(req.userRow, 'disappearing-messages'))) return res.status(403).json(lockedMessage('disappearing-messages'))
  const [a, b] = pairOf(req.userId, other.id)
  await q.run(`INSERT INTO dm_vanish (a_id, b_id, seconds, set_by, set_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (a_id, b_id) DO UPDATE SET seconds = EXCLUDED.seconds, set_by = EXCLUDED.set_by, set_at = EXCLUDED.set_at`, a, b, seconds, req.userId, now())
  res.json({ vanish: seconds })
})

app.get('/api/messages/:userId', requireAuth, async (req, res) => {
  const other = await getUserById(req.params.userId)
  if (!other) return err(res, 404, 'Person not found.')
  await dropExpiredDms(req.userId)
  await q.run('UPDATE dm_messages SET read = 1 WHERE from_id = ? AND to_id = ?', other.id, req.userId)
  // The latest 200: an open chat asks again every few seconds, and sending
  // the whole history each time was needless traffic (egress, Dec 18).
  const rows = (await q.all(`SELECT * FROM dm_messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND (expires_at IS NULL OR expires_at > ?) AND ${SEEN_DM} ORDER BY created_at DESC LIMIT 200`, req.userId, other.id, other.id, req.userId, now(), req.userId, req.userId, req.userId)).reverse()
  const [byMe, byThem] = await Promise.all([
    q.get('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?', req.userId, other.id),
    q.get('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?', other.id, req.userId),
  ])
  // Read receipts: off for either of you, and neither sees them.
  const receipts = readSettings(other).show.receipts && readSettings(req.userRow).show.receipts
  const said = rows.map(serializeDm).map((m) => (receipts || m.fromId !== req.userId ? m : { ...m, read: false }))
  res.json({ other: publicUser(other), messages: await freshPostCards(await markOldStatuses(await withExtras('dm', rows, said, req.userId)), req.userId), blocked: !!byMe, blockedYou: !!byThem, vanish: await vanishFor(req.userId, other.id) })
})

// Chat info: the photos, videos, voice notes and links in one conversation.
app.get('/api/messages/:userId/shared', requireAuth, async (req, res) => {
  const other = await getUserById(req.params.userId)
  if (!other) return err(res, 404, 'Person not found.')
  await dropExpiredDms(req.userId)
  res.json(await sharedInDm(req.userId, other.id, now()))
})
app.get('/api/chats/:id/shared', requireAuth, async (req, res) => {
  if (!(await chatFor(req.params.id, req.userId))) return err(res, 403, 'Only people in this group can see this.')
  res.json(await sharedInGroup(req.params.id, req.userId))
})

// Why `other` can't be messaged (or added to a group) by this person under
// their "who can message me" setting, or null when they can.
async function cantReach(other, meId) {
  const allow = readSettings(other).messages
  if (allow === 'everyone') return null
  const talked = await q.get('SELECT 1 FROM dm_messages WHERE from_id = ? AND to_id = ? LIMIT 1', other.id, meId)
  if (talked) return null
  const connected = await q.get('SELECT 1 FROM connections WHERE (user_id = ? AND other_id = ?) OR (user_id = ? AND other_id = ?) LIMIT 1',
    other.id, meId, meId, other.id)
  if (allow !== 'nobody' && connected) return null
  return allow === 'nobody'
    ? `${other.name} isn’t taking new messages right now.`
    : `${other.name} only takes messages from their connections.`
}

app.post('/api/messages/:userId', requireAuth, async (req, res) => {
  const other = await getUserById(req.params.userId)
  if (!other) return err(res, 404, 'Person not found.')
  const body = (req.body?.body || '').trim()
  let media
  try { media = await cleanMedia(req.body?.media, req.userId, 'messages') } catch (e) { return err(res, 400, e.message) }
  if (!body && !media.length) return err(res, 400, 'Write something first.')
  if (isAway(other)) return err(res, 404, `${other.name} isn’t available right now.`)
  if (await guard.eitherBlocked(req.userId, other.id)) return err(res, 403, `You can’t message ${other.name}.`)
  if (!(await guard.writeGuard(req, res))) return
  if (!textAllowed(res, body)) return
  const context = await messageContext(req.body?.context, other)
  // An account that hasn't confirmed its email can answer people, but not
  // start new conversations.
  if (guard.confirmRequired() && !req.userRow.email_confirmed_at && !req.userRow.is_seed) {
    const theyWrote = await q.get('SELECT 1 FROM dm_messages WHERE from_id = ? AND to_id = ? LIMIT 1', other.id, req.userId)
    if (!theyWrote && context?.kind !== 'business') return err(res, 403, 'Confirm your email first. We sent a code to your inbox.')
  }
  // Respect who the recipient lets message them. A conversation they've
  // already had with you stays open either way, and so does an enquiry to
  // a business they run (that's what a business page is for).
  if (context?.kind !== 'business') {
    const no = await cantReach(other, req.userId)
    if (no) return err(res, 403, no)
  }
  const id = uid('dm')
  const vanish = await vanishFor(req.userId, other.id)
  const sentAt = now()
  const replyTo = await replyTarget('dm', req.body?.replyTo, { me: req.userId, other: other.id })
  await q.run('INSERT INTO dm_messages (id, from_id, to_id, body, media, context, created_at, expires_at, reply_to) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, req.userId, other.id, body, JSON.stringify(media), context ? JSON.stringify(context) : '', sentAt, vanish ? sentAt + vanish * 1000 : null, replyTo)
  await countEnquiry(context)
  if (!(await prefsFor(other.id, 'dm')).get(req.userId)?.muted) push(other.id, 'messages', { title: req.userRow.name, body: vanish ? 'Sent you a disappearing message' : body || 'Sent you something', link: `/chats?dm=${req.userId}`, from: req.userId, tag: `dm-${req.userId}` })
  const saved = await q.get('SELECT * FROM dm_messages WHERE id = ?', id)
  res.json({ message: (await freshPostCards(await withExtras('dm', [saved], [serializeDm(saved)], req.userId), req.userId))[0] })
})

// ── Group chats ─────────────────────────────────────────────────────
// Three kinds, all in `chats`:
//   - a private group: invite-only. Only its members see it exists, and
//     someone in it has to add you;
//   - a community's room: that community's members can see it and join;
//   - an Event Circle: for people going to the event (server/events-extra.js).
// A room in a community also needs you to still be in that community.
const IN_CHAT = `EXISTS (SELECT 1 FROM chat_members cm WHERE cm.chat_id = chats.id AND cm.user_id = ?)
  AND (chats.community_id IS NULL OR EXISTS (SELECT 1 FROM memberships ms JOIN communities mc ON mc.id = ms.community_id AND mc.suspended_at IS NULL WHERE ms.community_id = chats.community_id AND ms.user_id = ?))`
const chatFor = (id, userId) => q.get(`SELECT * FROM chats WHERE id = ? AND ${IN_CHAT}`, id, userId, userId)
// Who can take people out: whoever made the group, or once they've left,
// the person who has been in it longest.
const chatOwner = async (chat) => (await q.get(`SELECT m.user_id FROM chat_members m JOIN users u ON u.id = m.user_id
  WHERE m.chat_id = ? AND u.deleted_at IS NULL ORDER BY (m.user_id = ?) DESC, m.created_at, m.user_id LIMIT 1`, chat.id, chat.creator_id))?.user_id ?? null

// A community can have its chat switched off: rooms can be read, not added to.
const CHAT_OFF = 'Chat is switched off in this community.'
const chatIsOff = async (communityId) => !!(await q.get('SELECT 1 FROM communities WHERE id = ? AND chat_off = 1', communityId))

// Your groups. ?community=<id> lists that community's rooms, for its members.
app.get('/api/chats', requireAuth, async (req, res) => {
  const community = req.query.community ? String(req.query.community).slice(0, 80) : ''
  const rows = community
    ? (await roleIn(req.userId, community) ? await q.all('SELECT * FROM chats WHERE community_id = ? ORDER BY created_at DESC', community) : [])
    : await q.all(`SELECT * FROM chats WHERE ${IN_CHAT} ORDER BY created_at DESC`, req.userId, req.userId)
  const prefs = await prefsFor(req.userId, 'group')
  res.json({ chats: await Promise.all(rows.map(async (c) => {
    const chat = await serializeChat(c, req.userId)
    return { ...chat, ...prefView(prefs.get(c.id), chat.lastAt) }
  })) })
})

app.post('/api/chats', requireAuth, async (req, res) => {
  const { name, description, communityId } = req.body || {}
  if (!name?.trim()) return err(res, 400, 'Give the group chat a name.')
  if (communityId && !(await roleIn(req.userId, communityId))) return err(res, 403, 'Join the community to start a chat in it.')
  if (communityId && await chatIsOff(communityId)) return err(res, 403, CHAT_OFF)
  const id = uid('gc')
  await q.run('INSERT INTO chats (id, name, description, community_id, creator_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, name.trim(), (description || '').trim(), communityId || null, req.userId, now())
  await q.run('INSERT INTO chat_members (chat_id, user_id, created_at) VALUES (?, ?, ?)', id, req.userId, now())
  res.json({ chat: await serializeChat(await q.get('SELECT * FROM chats WHERE id = ?', id), req.userId) })
})

app.post('/api/chats/:id/join', requireAuth, async (req, res) => {
  const chat = await q.get('SELECT * FROM chats WHERE id = ?', req.params.id)
  if (!chat) return err(res, 404, 'Group chat not found.')
  if (chat.event_id) return err(res, 403, 'The Event Circle is for people going to the event.')
  if (chat.community_id) {
    if (!(await roleIn(req.userId, chat.community_id))) return err(res, 403, 'Join the community first. This chat is for its members.')
  } else if (!(await chatFor(chat.id, req.userId))) {
    return err(res, 403, 'This group is invite-only. Ask someone in it to add you.')
  }
  // Joining twice (a double tap, or the creator tapping Join) is a no-op, not an error.
  await q.run('INSERT INTO chat_members (chat_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', chat.id, req.userId, now())
  res.json({ chat: await serializeChat(chat, req.userId) })
})

// Who is in a group, for the people in it.
app.get('/api/chats/:id/members', requireAuth, async (req, res) => {
  const chat = await chatFor(req.params.id, req.userId)
  if (!chat) return err(res, 403, 'Only people in this group can see who’s in it.')
  const [ownerId, rows] = await Promise.all([
    chatOwner(chat),
    q.all('SELECT u.* FROM chat_members m JOIN users u ON u.id = m.user_id WHERE m.chat_id = ? AND u.deleted_at IS NULL ORDER BY m.created_at, u.name', chat.id),
  ])
  const invite = !chat.event_id && !chat.community_id
  res.json({
    members: rows.map(publicUser), ownerId,
    canAdd: invite, canRemove: invite && ownerId === req.userId, canDelete: invite && ownerId === req.userId, canLeave: !chat.event_id,
  })
})

// Anyone in a private group can add people, one at a time. The same rules
// as messaging someone apply: blocks, and who they let message them.
app.post('/api/chats/:id/members', requireAuth, async (req, res) => {
  const chat = await chatFor(req.params.id, req.userId)
  if (!chat) return err(res, 403, 'Only people in this group can add someone.')
  if (chat.event_id) return err(res, 403, 'The Event Circle is for people going to the event.')
  if (chat.community_id) return err(res, 403, 'Members of the community can join this chat themselves.')
  const other = await getUserById(String(req.body?.userId || ''))
  if (!other || other.deleted_at || other.suspended_at) return err(res, 404, 'Person not found.')
  if (await guard.eitherBlocked(req.userId, other.id)) return err(res, 403, `You can’t add ${other.name}.`)
  if (guard.confirmRequired() && !req.userRow.email_confirmed_at && !req.userRow.is_seed) return err(res, 403, 'Confirm your email first. We sent a code to your inbox.')
  const no = await cantReach(other, req.userId) || await refusal(other, req.userId, 'invites')
  if (no) return err(res, 403, no)
  if (!(await guard.writeGuard(req, res))) return
  await q.run('INSERT INTO chat_members (chat_id, user_id, created_at, added_by) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', chat.id, other.id, now(), req.userId)
  res.json({ chat: await serializeChat(chat, req.userId) })
})

// Leave a group yourself, or (its owner) take someone out.
app.delete('/api/chats/:id/members/:userId', requireAuth, async (req, res) => {
  const chat = await chatFor(req.params.id, req.userId)
  if (!chat) return err(res, 403, 'You’re not in this group.')
  if (chat.event_id) return err(res, 403, 'Change whether you’re going on the event’s page.')
  if (req.params.userId !== req.userId) {
    if (chat.community_id || await chatOwner(chat) !== req.userId) return err(res, 403, 'Only the group’s owner can remove people.')
  }
  await q.run('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?', chat.id, req.params.userId)
  res.json({ ok: true })
})

// Delete a private group for everyone in it (Nuel, Dec 24: "I'm not seeing
// action to delete"). Its owner only; community rooms and Event Circles
// belong to their community or event.
app.delete('/api/chats/:id', requireAuth, async (req, res) => {
  const chat = await chatFor(req.params.id, req.userId)
  if (!chat) return err(res, 404, 'Group chat not found.')
  if (chat.event_id || chat.community_id) return err(res, 403, 'This chat belongs to its community or event, so it can’t be deleted here.')
  if (await chatOwner(chat) !== req.userId) return err(res, 403, 'Only the group’s owner can delete it.')
  await transaction(async (t) => {
    await t.run("DELETE FROM message_reactions WHERE kind = 'group' AND message_id IN (SELECT id FROM chat_messages WHERE chat_id = ?)", chat.id)
    await t.run("DELETE FROM chat_prefs WHERE kind = 'group' AND chat_id = ?", chat.id)
    await t.run('DELETE FROM chat_messages WHERE chat_id = ?', chat.id)
    await t.run('DELETE FROM chat_members WHERE chat_id = ?', chat.id)
    await t.run('DELETE FROM chats WHERE id = ?', chat.id)
  })
  res.json({ ok: true })
})

app.get('/api/chats/:id/messages', requireAuth, async (req, res) => {
  if (!(await chatFor(req.params.id, req.userId))) return err(res, 403, 'Only people in this group can read it.')
  const rows = (await q.all(`SELECT * FROM chat_messages WHERE chat_id = ? AND ${SEEN_GROUP} ORDER BY created_at DESC LIMIT 200`, req.params.id, req.userId, req.userId)).reverse()
  res.json({ messages: await withExtras('group', rows, await Promise.all(rows.map(serializeChatMessage)), req.userId) })
})

app.post('/api/chats/:id/messages', requireAuth, async (req, res) => {
  const chat = await chatFor(req.params.id, req.userId)
  if (!chat) return err(res, 403, 'Only people in this group can post in it.')
  if (chat.community_id && await chatIsOff(chat.community_id)) return err(res, 403, CHAT_OFF)
  const body = (req.body?.body || '').trim()
  let media
  try { media = await cleanMedia(req.body?.media, req.userId, 'chats') } catch (e) { return err(res, 400, e.message) }
  if (!body && !media.length) return err(res, 400, 'Write something first.')
  if (!(await guard.writeGuard(req, res))) return
  if (!textAllowed(res, body)) return
  const id = uid('gm')
  const replyTo = await replyTarget('group', req.body?.replyTo, { chatId: chat.id })
  await q.run('INSERT INTO chat_messages (id, chat_id, sender_id, body, media, created_at, reply_to) VALUES (?, ?, ?, ?, ?, ?, ?)', id, req.params.id, req.userId, body, JSON.stringify(media), now(), replyTo)
  // A community's own chat can be hundreds of people talking: only groups.
  if (!chat.community_id) pushAll('SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id <> ?', [chat.id, req.userId], 'messages', { title: chat.name, body: `${req.userRow.name}: ${body || 'sent something'}`, link: `/chats?tab=groups&chat=${chat.id}`, from: req.userId, tag: `gc-${chat.id}` },
    async (userId) => (await prefsFor(userId, 'group')).get(chat.id)?.muted)
  const saved = await q.get('SELECT * FROM chat_messages WHERE id = ?', id)
  res.json({ message: (await withExtras('group', [saved], [await serializeChatMessage(saved)], req.userId))[0] })
})

// Reactions, editing, mute and archive (server/chat-extras.js).
chatExtraRoutes(app, { chatFor, serializeOne: async (kind, row) => (kind === 'dm' ? serializeDm(row) : serializeChatMessage(row)) })

// Who you'd start a chat with: people you've talked to, latest first, then
// your connections. Anyone else has to be searched for by name (Nuel, Dec 23).
app.get('/api/people/known', requireAuth, async (req, res) => {
  const rows = await q.all(`SELECT u.*, MAX(k.at) AS known_at FROM (
      SELECT to_id AS id, created_at AS at FROM dm_messages WHERE from_id = ?
      UNION ALL SELECT from_id, created_at FROM dm_messages WHERE to_id = ?
      UNION ALL SELECT other_id, 0 FROM connections WHERE user_id = ?
    ) k JOIN users u ON u.id = k.id
    WHERE u.id <> ? AND u.deleted_at IS NULL AND u.suspended_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
    GROUP BY u.id ORDER BY known_at DESC, u.name LIMIT 60`, req.userId, req.userId, req.userId, req.userId, req.userId, req.userId)
  res.json({ people: rows.map(publicUser) })
})

// The latest chat in an open community, for signed-in people deciding
// whether to join (Nuel, Dec 23). Words only, and nothing from before the
// community's rooms said this could happen.
app.get('/api/communities/:id/chat-preview', requireAuth, async (req, res) => {
  const c = await q.get('SELECT * FROM communities WHERE id = ?', req.params.id)
  if (!c) return err(res, 404, 'Community not found.')
  if (c.needs_approval || c.preview_off || c.chat_off) return res.json({ messages: [] })
  const rows = await q.all(`SELECT m.id, m.body, m.created_at, h.name AS room, u.name, u.photo, u.color FROM chat_messages m
    JOIN chats h ON h.id = m.chat_id JOIN users u ON u.id = m.sender_id
    WHERE h.community_id = ? AND m.created_at > ? AND m.body <> '' AND u.deleted_at IS NULL AND u.suspended_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
    ORDER BY m.created_at DESC LIMIT 4`, c.id, Number(c.preview_from || 0), req.userId, req.userId)
  res.json({ messages: rows.reverse().map((m) => ({ id: m.id, room: m.room, text: m.body.slice(0, 160), ago: timeAgo(m.created_at), name: String(m.name).split(' ')[0], photo: m.photo || '', color: m.color })) })
})

// ── Ads — businesses pay to post a rotating promo in the ads rail.
// Payment is simulated (no real processor wired up in this demo). ──────
// ?city=Abuja&scope=local → that city's own ads; scope=universal → the
// ads that run everywhere. With no city, every active ad.
app.get('/api/ads', async (req, res) => {
  const { city, scope } = req.query
  let rows
  // Adverts past their end date leave by themselves (ADS_LIVE).
  const LIVE = `active = 1 AND (ends_at IS NULL OR ends_at > ${Number(now())})`
  if (scope === 'universal') rows = await q.all(`SELECT * FROM ads WHERE ${LIVE} AND reach = 'universal' ORDER BY created_at DESC`)
  else if (city) rows = await q.all(`SELECT * FROM ads WHERE ${LIVE} AND reach IN ('local', 'city') AND LOWER(city) = LOWER(?) ORDER BY created_at DESC`, String(city))
  else {
    // An advert aimed at a city, state or country goes to members there.
    const me = req.userRow
    const same = (a, b) => !!a && String(a).toLowerCase() === String(b || '').toLowerCase()
    rows = (await q.all(`SELECT * FROM ads WHERE ${LIVE} ORDER BY created_at DESC`)).filter((a) => (
      a.reach === 'city' ? same(a.city, me?.city)
        : a.reach === 'region' ? same(a.region, stateOf(me?.city)) && (me?.country || 'NG') === 'NG'
          : a.reach === 'country' ? !!me && same(a.country, me.country || 'NG')
            : true))
  }
  // Someone who switched local adverts off only gets the ones for everyone.
  if (req.userRow && !readSettings(req.userRow).show.localAds) rows = rows.filter((a) => !['city', 'region', 'country', 'local'].includes(a.reach))
  // The biggest first. Members whose plan shows fewer adverts get no pop-up.
  const RANK = { premium: 0, basic: 2 }
  rows.sort((a, b) => (RANK[a.size] ?? 1) - (RANK[b.size] ?? 1))
  const { popup } = await adSettings()
  const pops = popup.on && rows.some((a) => a.size === 'premium') && !(req.userRow && await can(req.userRow, 'fewerAds'))
  res.json({ ads: rows.map(serializeAd), popup: pops ? { seconds: popup.seconds, wait: popup.wait, perDay: popup.perDay } : null })
})

// One business, from its ad — the page an ad opens.
app.get('/api/ads/:id', async (req, res, next) => {
  if (req.params.id === 'mine') return next()
  const row = await q.get('SELECT * FROM ads WHERE id = ? AND active = 1 AND (ends_at IS NULL OR ends_at > ?)', req.params.id, now())
  if (!row) return err(res, 404, 'Business not found.')
  const owner = publicUser(await getUserById(row.owner_id))
  res.json({ ad: { ...serializeAd(row), owner } })
})

liveRoutes(app, { uid })
mapRoutes(app, { requireAdmin })
footerRoutes(app, { requireAdmin })
paySafetyRoutes(app, { requireAdmin, notice })
siteRoutes(app, { err, requireAdmin })
privacyRoutes(app, { err })
handoverRoutes(app, { err, requireAdmin })
mailingRoutes(app, { err, requireAdmin })
askRoutes(app, { err, requireAdmin })
journeyRoutes(app, { err, requireAdmin })
noteRoutes(app, { err, requireAdmin })
alertRoutes(app, { err, requireAdmin, notificationsFor, notice })

// ── Business on VOIDAJ (server/business.js) ──────────────────────────
businessRoutes(app)
eventRoutes(app)
eventInsightRoutes(app)
jobFlowRoutes(app)
paymentRoutes(app)
idCheckRoutes(app)
serviceRoutes(app)
suggestionRoutes(app)
adRoutes(app)
pricingRoutes(app, { requireAdmin, isFounder, audit })
ticketRoutes(app)
previewRoutes(app)
// Attachments on a report: only files we stored (photos, voice notes).
const cleanMediaLinks = (list) => (Array.isArray(list) ? list : []).filter((m) => m && isStoredLink(m.src) && ['image', 'audio'].includes(m.kind))
  .slice(0, 3).map((m) => ({ kind: m.kind, type: String(m.type || '').slice(0, 40), src: m.src, ...(m.duration ? { duration: Math.round(Number(m.duration) * 10) / 10 } : {}) }))
accountCareRoutes(app, { err, requireAdmin, audit, erase: eraseAccount, isFounder })
enforcementRoutes(app, { err, requireAdmin, audit })
emailChoiceRoutes(app)
dec18Routes(app, { err, requireAdmin, cleanMediaLinks })
globeRoutes(app)
registerUsernameAdmin(app)

// ── Companion ────────────────────────────────────────────────────────
// Signed-in only. When ANTHROPIC_API_KEY is set this sends the asker's
// first name, interests, goals and communities — plus the titles and first
// 120 characters of the 20 newest posts, by anyone — to Anthropic
// (server/companion.js). That is other members' writing, so it is not
// something a passer-by should be able to trigger. Without the key nothing
// leaves the server and the local keyword engine answers instead.
app.post('/api/companion', requireAuth, async (req, res) => {
  // A question, not a book: a very long one costs as much as many.
  const message = (req.body?.message || '').toString().slice(0, 1000)
  if (!message.trim()) return err(res, 400, 'Ask me something.')
  const key = `companion:${req.userId}`
  const limit = guard.LIMITS.companion
  const full = `That’s ${limit.max} questions in a day. Ask the Companion again tomorrow.`
  if (await guard.over(key, limit)) return err(res, 429, full)
  if (guard.limitsOn()) {
    await guard.record(key)
    // Checked again once counted, so many sent at once can't all get through.
    if (await guard.over(key, { ...limit, max: limit.max + 1 })) return err(res, 429, full)
  }
  const reply = await companionReply(message, req.userRow)
  res.json(reply)
})

// Serve the built frontend (npm run build → dist/) when present, so the whole
// app is one origin on one port — ready for a tunnel (cloudflared/ngrok) or any
// host. In dev this folder doesn't exist and Vite serves the frontend instead.
const clientDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
if (fs.existsSync(clientDir)) {
  app.use(express.static(clientDir))
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next()
    res.sendFile(path.join(clientDir, 'index.html'))
  })
}

// Any route that throws (including a rejected promise from an async handler)
// lands here, so a database failure is a clean JSON error rather than a
// request that hangs until the platform times it out. It is logged as one
// JSON line by requestLogger.
app.use(errorHandler)

// On Vercel the app is imported by api/index.js and invoked per request —
// there is no port to listen on. Locally it is a normal server.
// API_PORT is separate from PORT so a harness-injected PORT (for Vite) can't
// steal it.
// Tests (Vitest sets VITEST) drive the app in-process through Supertest.
if (!process.env.VERCEL && !process.env.VITEST) {
  const PORT = process.env.API_PORT || 8787
  app.listen(PORT, () => {
    console.log(`VOIDAJ API on http://localhost:${PORT}  (companion: ${process.env.ANTHROPIC_API_KEY ? 'LLM' : 'rule-based fallback'})`)
  })
}

export default app
