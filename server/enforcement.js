// ── Warnings, feature blocks and suspensions (Nuel, Dec 27) ─────────────
// One record per decision: what, why, since when, until when, and who
// decided. The person is told each time and can see their own on Settings →
// Account standing, where they can ask us to look again. A report on its own
// never does any of this; someone on the team has to.
//
// A block belongs to the account, not the username or a profile, and moves
// to a new account made with the same email. No plan changes it.
import crypto from 'crypto'
import q, { getUserById } from './db.js'
import { requireAuth } from './auth.js'
import { notice } from './dec18.js'
import { showAccount } from './account-care.js'
import { onCron } from './payments.js'

const now = () => Date.now()
const DAY = 86400000
const clip = (s, n) => String(s ?? '').trim().slice(0, n)
const list = (v) => { try { return JSON.parse(v || '[]') } catch { return [] } }
export const dayName = (t) => new Date(Number(t)).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC'

// `routes` are the requests each one stops. Reading, deleting, paying,
// finishing a job, reporting and writing to us are never blocked.
export const FEATURES = [
  { id: 'posting', label: 'Posting and takes', cant: 'post or comment', routes: ['post /api/posts', 'patch /api/posts/:id', 'post /api/posts/:id/comments', 'post /api/posts/:id/loom', 'post /api/posts/:id/renew', 'post /api/statuses', 'post /api/drafts/:id/post', 'post /api/events/:id/announcements', 'post /api/businesses/:id/reviews', 'post /api/communities/:id/rate'] },
  { id: 'messaging', label: 'Messages', cant: 'send messages', routes: ['post /api/messages/:userId', 'post /api/chats/:id/messages', 'patch /api/chat-messages/:kind/:id'] },
  { id: 'inviting', label: 'Invitations', cant: 'invite or connect with people', routes: ['post /api/users/:id/connect', 'post /api/events/:id/invite', 'post /api/events/:id/hosts', 'post /api/chats', 'post /api/chats/:id/members', 'post /api/businesses/:id/team'] },
  { id: 'creating', label: 'Making communities, events, pages and profiles', cant: 'make new communities, events, pages or profiles', routes: ['post /api/communities', 'post /api/communities/:id/events', 'post /api/events', 'post /api/businesses', 'post /api/businesses/:id/listings', 'post /api/voices', 'post /api/badges'] },
  { id: 'jobs', label: 'Jobs and services', cant: 'post jobs or services, or ask for work', routes: ['post /api/jobs', 'post /api/services', 'patch /api/services/:id', 'post /api/jobs/:id/interest', 'post /api/jobs/:id/offer'] },
  { id: 'live', label: 'Live rooms', cant: 'go live or speak in live rooms', routes: ['post /api/communities/:id/live/start', 'post /api/live/:id/say', 'post /api/live/:id/hand'] },
  { id: 'promoting', label: 'Adverts and promotions', cant: 'advertise or promote', routes: ['post /api/ads', 'post /api/ads/:id/pay', 'post /api/businesses/:id/promote', 'post /api/jobs/:id/bump'] },
]
const FEATURE = Object.fromEntries(FEATURES.map((f) => [f.id, f]))
const ACTIVE = "lifted_at IS NULL AND (ends_at IS NULL OR ends_at > ?)"

// The block stopping this person from this, if there is one. When several
// do, the one that lasts longest.
export async function blockOn(userId, feature) {
  const rows = await q.all(`SELECT * FROM enforcement WHERE user_id = ? AND kind = 'block' AND ${ACTIVE} ORDER BY ends_at DESC NULLS FIRST`, userId, now())
  return rows.find((r) => list(r.features).includes(feature)) || null
}
export const blockedWords = (r, feature) => `You can’t ${FEATURE[feature].cant} ${r.ends_at ? `until ${dayName(r.ends_at)}` : 'for now'}. Reason: ${r.reason} You can ask us to look again in Settings → Account standing.`

// Goes on before the routes themselves, with their own paths, so whatever
// Express would let through to one is stopped here first.
export function enforcementGate(app) {
  for (const f of FEATURES) for (const r of f.routes) {
    const [method, path] = r.split(' ')
    app[method](path, async (req, res, next) => {
      const b = req.userId && await blockOn(req.userId, f.id)
      if (!b) return next()
      res.status(403).json({ error: blockedWords(b, f.id), code: 'restricted' })
    })
  }
}

export async function record({ userId, kind, features = [], reason, note = '', endsAt = null, by }) {
  const id = `enf-${crypto.randomBytes(6).toString('hex')}`
  await q.run('INSERT INTO enforcement (id, user_id, kind, features, reason, note, starts_at, ends_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, userId, kind, JSON.stringify(features), reason, note, now(), endsAt, by)
  return id
}
const liftSuspensions = (userId, by) => q.run("UPDATE enforcement SET lifted_at = ?, lifted_by = ? WHERE user_id = ? AND kind = 'suspension' AND lifted_at IS NULL", now(), by, userId)
export const endsAfter = (days) => { const n = Number(days); return n > 0 ? now() + Math.min(n, 3650) * DAY : null }

export async function recordSuspension(row, { reason, note, endsAt, by }) {
  await record({ userId: row.id, kind: 'suspension', reason, note, endsAt, by })
  await notice(row.id, { title: 'Your VOIDAJ account is suspended', body: `${reason ? `Reason: ${reason} ` : ''}${endsAt ? `It ends on ${dayName(endsAt)}, and you can sign in again then.` : 'It lasts until the team lifts it.'} If you think this is a mistake, try to sign in at voidaj.com and tap “Ask us to look again”.`, link: '/settings/standing' })
}
export const suspensionLifted = async (row, by) => {
  await liftSuspensions(row.id, by)
  await notice(row.id, { title: 'Your suspension has been lifted', body: 'You can sign in to VOIDAJ again. Your profile, posts and jobs are back.', link: '/settings/standing' })
}
// What the sign-in page says to someone who is suspended.
export async function suspendedWords(row) {
  const s = await q.get("SELECT reason, ends_at FROM enforcement WHERE user_id = ? AND kind = 'suspension' AND lifted_at IS NULL ORDER BY starts_at DESC LIMIT 1", row.id)
  return `This account is suspended${row.suspended_until ? ` until ${dayName(row.suspended_until)}` : ''}.${s?.reason ? ` Reason: ${s.reason}` : ''} If you think this is a mistake, ask us to look again.`
}

// A block still running follows the email address, scrambled, so deleting an
// account and starting again doesn't end it.
const scramble = (email) => crypto.createHmac('sha256', process.env.JWT_SECRET || 'voidaj-dev-secret-change-me').update(`enforcement:${String(email).trim().toLowerCase()}`).digest('hex')
export const keepBlocks = (t, userId, email) => email && t.run(`UPDATE enforcement SET email_hash = ? WHERE user_id = ? AND kind = 'block' AND ${ACTIVE}`, scramble(email), userId, now())
export const carryBlocks = (userId, email) => email && q.run(`UPDATE enforcement SET user_id = ?, email_hash = '' WHERE email_hash = ? AND ${ACTIVE}`, userId, scramble(email), now())

const state = (r) => (r.kind === 'warning' ? 'warning' : r.lifted_at ? 'lifted' : r.ends_at && Number(r.ends_at) <= now() ? 'ended' : 'active')
const out = (r) => ({
  id: r.id, kind: r.kind, features: list(r.features).map((id) => ({ id, label: FEATURE[id]?.label || id })), reason: r.reason,
  at: Number(r.starts_at), until: Number(r.ends_at) || null, liftedAt: Number(r.lifted_at) || null, state: state(r),
})

export function enforcementRoutes(app, { err, requireAdmin, audit }) {
  app.get('/api/me/standing', requireAuth, async (req, res) => {
    const rows = await q.all('SELECT * FROM enforcement WHERE user_id = ? ORDER BY starts_at DESC LIMIT 100', req.userId)
    res.json({ items: rows.map(out) })
  })

  const history = (userId) => q.all('SELECT e.*, u.name AS by_name FROM enforcement e LEFT JOIN users u ON u.id = e.created_by WHERE e.user_id = ? ORDER BY e.starts_at DESC LIMIT 100', userId)
  const forTeam = (r) => ({ ...out(r), note: r.note || '', by: r.by_name || '' })
  app.get('/api/admin/users/:id/standing', requireAuth, requireAdmin, async (req, res) => {
    const row = await getUserById(req.params.id)
    if (!row) return err(res, 404, 'Account not found.')
    res.json({ features: FEATURES.map(({ id, label }) => ({ id, label })), items: (await history(row.id)).map(forTeam) })
  })

  app.post('/api/admin/users/:id/enforce', requireAuth, requireAdmin, async (req, res) => {
    const row = await getUserById(req.params.id)
    if (!row || row.deleted_at) return err(res, 404, 'Account not found.')
    if (row.is_admin) return err(res, 400, 'Take away their admin role first.')
    const kind = req.body?.kind
    if (!['warning', 'block'].includes(kind)) return err(res, 400, 'Pick a warning or a block.')
    const reason = clip(req.body?.reason, 300)
    if (reason.length < 5) return err(res, 400, 'Write the reason. The person sees it.')
    const features = kind === 'block' ? FEATURES.map((f) => f.id).filter((id) => Array.isArray(req.body?.features) && req.body.features.includes(id)) : []
    if (kind === 'block' && !features.length) return err(res, 400, 'Pick at least one thing to block.')
    const endsAt = kind === 'block' ? endsAfter(req.body?.days) : null
    const said = /[.!?]$/.test(reason) ? reason : `${reason}.`
    await record({ userId: row.id, kind, features, reason: said, note: clip(req.body?.note, 500), endsAt, by: req.userId })
    await (kind === 'warning'
      ? notice(row.id, { title: 'A warning about your account', body: `Reason: ${said} Nothing is blocked. If it happens again, we may limit or suspend your account.`, link: '/settings/standing' })
      : notice(row.id, { title: 'Part of your account is limited', body: `You can’t ${features.map((id) => FEATURE[id].cant).join(', or ')} ${endsAt ? `until ${dayName(endsAt)}` : 'until the team lifts it'}. Reason: ${said} You can ask us to look again in Settings → Account standing.`, link: '/settings/standing' }))
    await audit(q, req, kind === 'warning' ? 'member.warned' : 'member.limited', `${row.name} (${row.id})${features.length ? ` ${features.join(', ')}` : ''}${endsAt ? ` until ${dayName(endsAt)}` : ''}: ${said}`)
    res.json({ ok: true, items: (await history(row.id)).map(forTeam) })
  })

  app.post('/api/admin/enforcement/:id/lift', requireAuth, requireAdmin, async (req, res) => {
    const r = await q.get('SELECT * FROM enforcement WHERE id = ?', String(req.params.id).slice(0, 40))
    if (!r) return err(res, 404, 'Not found.')
    if (r.kind !== 'block' || state(r) !== 'active') return err(res, 400, r.kind === 'suspension' ? 'Use Unsuspend for this one.' : 'There’s nothing to lift.')
    await q.run('UPDATE enforcement SET lifted_at = ?, lifted_by = ? WHERE id = ? AND lifted_at IS NULL', now(), req.userId, r.id)
    await notice(r.user_id, { title: 'A limit on your account has been lifted', body: `You can use this again: ${list(r.features).map((id) => FEATURE[id]?.label).filter(Boolean).join(', ')}.`, link: '/settings/standing' })
    await audit(q, req, 'member.limit_lifted', `${r.user_id}: ${list(r.features).join(', ')}`)
    res.json({ ok: true, items: (await history(r.user_id)).map(forTeam) })
  })

  // Everyone with a warning or a limit, newest first.
  app.get('/api/admin/enforcement', requireAuth, requireAdmin, async (_req, res) => {
    const rows = await q.all(`SELECT e.*, b.name AS by_name, u.name AS who, u.handle FROM enforcement e JOIN users u ON u.id = e.user_id LEFT JOIN users b ON b.id = e.created_by
      WHERE u.deleted_at IS NULL ORDER BY (e.kind = 'block' AND e.lifted_at IS NULL AND (e.ends_at IS NULL OR e.ends_at > ?)) DESC, e.starts_at DESC LIMIT 100`, now())
    res.json({ items: rows.map((r) => ({ ...forTeam(r), userId: r.user_id, who: r.who, handle: r.handle })) })
  })

  // Suspensions with an end lift themselves.
  onCron(async () => {
    for (const u of await q.all('SELECT * FROM users WHERE suspended_at IS NOT NULL AND paused_at IS NULL AND deleted_at IS NULL AND suspended_until <= ? LIMIT 100', now())) {
      await showAccount(u.id)
      await suspensionLifted(u, 'time')
    }
  })
}
