// ── Site switches (Nuel, Dec 24 and 27) ───────────────────────────────
// Founders can switch one part of VOIDAJ off, put the whole site in
// read-only or maintenance mode, and show everyone an announcement, from
// Admin → Dashboard Settings → Site switches. Everything starts on.
//
// Switching a part off stops new things being made there. What's already
// there can still be read, and money already paid still counts. Admins are
// let through, so the team can test a part before opening it again. A
// founder can always get back in: signing in and the admin pages never close.
import q, { getUserById, publicUser } from './db.js'
import { requireAuth } from './auth.js'
import { isFounder, audit } from './founder.js'
import { paySafety } from './pay-safety.js'

const clip = (s, n) => String(s ?? '').trim().slice(0, n)
export const SWITCHES = [
  { id: 'signups', label: 'New sign-ups', about: 'Making a new account. Members can still sign in.', cant: 'New accounts are paused', routes: ['post /api/auth/register'] },
  { id: 'posting', label: 'Posts, takes and statuses', about: 'New posts, takes, looms and statuses, and scheduled posts.', cant: 'Posting is paused', routes: ['post /api/posts', 'patch /api/posts/:id', 'post /api/posts/:id/comments', 'post /api/posts/:id/loom', 'post /api/statuses', 'post /api/drafts/:id/post'] },
  { id: 'messaging', label: 'Messages', about: 'Private and group messages.', cant: 'Messages are paused', routes: ['post /api/messages/:userId', 'post /api/chats', 'post /api/chats/:id/messages', 'patch /api/chat-messages/:kind/:id'] },
  { id: 'uploads', label: 'Photo and video uploads', about: 'Adding new photos, videos and sound.', cant: 'Uploads are paused', routes: ['post /api/uploads', 'post /api/media/uploads'] },
  { id: 'communities', label: 'New communities', about: 'Starting a community.', cant: 'Starting communities is paused', routes: ['post /api/communities'] },
  { id: 'events', label: 'New events', about: 'Hosting an event.', cant: 'Hosting new events is paused', routes: ['post /api/events', 'post /api/communities/:id/events'] },
  { id: 'businesses', label: 'New business pages', about: 'New business pages and listings.', cant: 'New business pages and listings are paused', routes: ['post /api/businesses', 'post /api/businesses/:id/listings'] },
  { id: 'jobs', label: 'New jobs and services', about: 'Posting a job or a service. Jobs already going carry on.', cant: 'New jobs and services are paused', routes: ['post /api/jobs', 'post /api/services'] },
  { id: 'live', label: 'Live rooms', about: 'Starting a live room.', cant: 'Live rooms are paused', routes: ['post /api/communities/:id/live/start'] },
  { id: 'map', label: 'The map', about: 'The map page.', cant: 'The map is paused', routes: ['get /api/map'] },
  { id: 'handover', label: 'Handing over', about: 'Giving a community, business page or event to someone else.', cant: 'Handing things over is paused', routes: ['post /api/handovers', 'post /api/handovers/:id/answer'] },
  { id: 'verification', label: 'Verification', about: 'ID checks and asking for the blue check.', cant: 'Verification is paused', routes: ['post /api/verification', 'post /api/verification/requests'] },
  { id: 'promotions', label: 'Adverts and promotions', about: 'New adverts, promoted listings and bumps.', cant: 'Adverts and promotions are paused', routes: ['post /api/ads', 'post /api/ads/:id/pay', 'post /api/businesses/:id/promote', 'post /api/jobs/:id/bump'] },
  { id: 'keepactive', label: 'Keep Active', about: 'Renewing a post before it leaves the feed.', cant: 'Renewing posts is paused', routes: ['post /api/posts/:id/renew'] },
  { id: 'journey', label: 'Journey rewards', about: 'Claiming and using rewards. Levels and achievements still show.', cant: 'Rewards are paused', routes: ['post /api/me/journey/claim/:id'] },
  { id: 'tickets', group: 'money', label: 'Ticket sales', about: 'Buying tickets. Tickets already bought still work.', cant: 'Ticket sales are paused', routes: ['post /api/events/:id/tickets/checkout'] },
  { id: 'plans', group: 'money', label: 'Buying a plan', about: 'New Pro and Prime payments. Paid plans carry on.', cant: 'Buying a plan is paused', routes: ['post /api/plans/checkout'] },
  { id: 'extras', group: 'money', label: 'Buying single extras', about: 'More room and single tools.', cant: 'Buying extras is paused', routes: ['post /api/slots/checkout', 'post /api/addons/checkout'] },
  { id: 'codes', group: 'money', label: 'Discount codes', about: 'Using a code. Everything can still be bought at its full price.', cant: 'Discount codes are paused', routes: [] },
  { id: 'renewals', group: 'money', label: 'Automatic renewals', about: 'Charging people who agreed to renew. While it’s off nobody is charged; a plan that runs out meanwhile simply ends.', cant: 'Automatic renewal is paused', routes: [] },
  { id: 'payouts', group: 'money', label: 'Bank account changes', about: 'Adding or changing the account someone is paid into.', cant: 'Bank account changes are paused', routes: ['post /api/payments/payout', 'post /api/payments/payout/confirm', 'post /api/payments/stripe/account'] },
]
const SWITCH = Object.fromEntries(SWITCHES.map((s) => [s.id, s]))
export const MODES = ['open', 'readonly', 'maintenance']
const START = { mode: 'open', note: '', off: {}, say: null }

// Asked on every request, so it's kept for a few seconds. If it can't be
// read, the last answer stands: a slow database must never close the site.
let cache = null
export async function siteState(fresh = false) {
  if (!fresh && cache && cache.at > Date.now() - 5000) return cache.state
  try {
    const row = await q.get("SELECT value FROM site_settings WHERE id = 'site'")
    cache = { at: Date.now(), state: { ...START, ...(row ? JSON.parse(row.value) : {}) } }
  } catch (e) {
    console.error('[site]', e.message)
    cache = { at: Date.now(), state: cache?.state || START }
  }
  return cache.state
}
export const switchedOff = async (id) => { const s = await siteState(); return s.mode !== 'open' || !!s.off[id] }
export async function offWords(id) {
  const s = await siteState()
  return s.off[id]?.words || `${SWITCH[id].cant} for a short while. Please try again later.`
}

// What still works in each mode, whoever is asking: signing in, the admin
// pages, money that's already on its way, and the site's own schedulers.
const ALWAYS = /^\/(site|health|admin|cron|paystack\/webhook|stripe\/webhook|resend\/webhook|payments\/verify|payments\/stripe\/sync|footer|email\/off|support|auth\/(me|login|logout|logout-others|forgot|reset|password|email-code|confirm-email|providers|google|apple))(\/|$)/
const READ_ONLY_OK = /^\/(push\/off|reports|track|notices\/read|notifications\/seen|posts\/seen|statuses\/[^/]+\/view|businesses\/[^/]+\/listings\/[^/]+\/view|me\/pause)$/

export function siteGate(app) {
  // Before the gate, so it answers in every mode.
  app.get('/api/site', async (_req, res) => {
    const s = await siteState()
    const say = s.say && (!s.say.until || s.say.until > Date.now()) ? { id: s.say.id, text: s.say.text, urgent: !!s.say.urgent } : null
    res.json({ mode: s.mode, note: s.note, off: Object.keys(s.off), say })
  })
  app.use('/api', async (req, res, next) => {
    const s = await siteState()
    if (s.mode === 'open' || req.userRow?.is_admin) return next()
    if (ALWAYS.test(req.path) && !(req.method === 'PATCH' || req.method === 'DELETE')) return next()
    if (s.mode === 'maintenance') return res.status(503).json({ error: s.note || 'VOIDAJ is being worked on and will be back soon.', code: 'maintenance' })
    if (req.method === 'GET' || READ_ONLY_OK.test(req.path)) return next()
    res.status(503).json({ error: s.note || 'You can look around, but nothing new can be saved for a short while.', code: 'read_only' })
  })
  for (const s of SWITCHES) for (const r of s.routes) {
    const [method, path] = r.split(' ')
    app[method](path, async (req, res, next) => {
      if (!(await siteState()).off[s.id] || req.userRow?.is_admin) return next()
      res.status(503).json({ error: await offWords(s.id), code: 'switched_off' })
    })
  }
}

export function siteRoutes(app, { err, requireAdmin }) {
  const view = async (req) => {
    const s = await siteState(true)
    const log = await q.all("SELECT a.*, u.name FROM admin_audit a LEFT JOIN users u ON u.id = a.user_id WHERE a.action = 'site.switch' ORDER BY a.at DESC LIMIT 20")
    return {
      founder: isFounder(req.userRow), mode: s.mode, note: s.note, say: s.say, payStop: (await paySafety()).stop,
      switches: await Promise.all(SWITCHES.map(async ({ id, label, about, group = 'site' }) => {
        const off = s.off[id]
        return { id, label, about, group, off: off ? { words: off.words || '', at: off.at, by: off.by ? publicUser(await getUserById(off.by))?.name || '' : '' } : null }
      })),
      log: log.map((l) => ({ id: l.id, what: l.detail, by: l.name || 'Former member', at: Number(l.at) })),
    }
  }
  app.get('/api/admin/site', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  // Any of { mode, note }, { id, off, words } and { say } (null takes it down).
  app.put('/api/admin/site', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change this.')
    const b = req.body || {}
    const s = structuredClone(await siteState(true))
    const did = []
    if (b.mode !== undefined || b.note !== undefined) {
      if (b.mode !== undefined && !MODES.includes(b.mode)) return err(res, 400, 'Pick open, read-only or maintenance.')
      if (b.mode !== undefined && b.mode !== s.mode) did.push({ open: 'Site opened', readonly: 'Site set to read-only', maintenance: 'Site closed for maintenance' }[b.mode])
      s.mode = b.mode ?? s.mode
      if (b.note !== undefined) { const note = clip(b.note, 240); if (note !== s.note && !did.length) did.push('Mode message changed'); s.note = note }
    }
    if (b.id !== undefined) {
      const sw = Object.hasOwn(SWITCH, String(b.id)) ? SWITCH[b.id] : null
      if (!sw) return err(res, 400, 'Pick a switch.')
      if (b.off) { s.off[sw.id] = { words: clip(b.words, 240), at: Date.now(), by: req.userId }; did.push(`${sw.label}: off`) }
      else if (s.off[sw.id]) { delete s.off[sw.id]; did.push(`${sw.label}: on`) }
    }
    if (b.say !== undefined) {
      const text = clip(b.say?.text, 240)
      if (b.say && !text) return err(res, 400, 'Write the announcement.')
      const hours = Number(b.say?.hours) || 0
      if (hours < 0 || hours > 720) return err(res, 400, 'An announcement can stay up for 30 days at most.')
      if (b.say || s.say) did.push(b.say ? `Announcement: ${text}` : 'Announcement taken down')
      s.say = b.say ? { id: `say-${Date.now().toString(36)}`, text, urgent: !!b.say.urgent, until: hours ? Date.now() + hours * 3600000 : null } : null
    }
    await q.run("INSERT INTO site_settings (id, value) VALUES ('site', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(s))
    cache = null
    for (const d of did) await audit(q, req, 'site.switch', d)
    res.json(await view(req))
  })
}
