// ── Username management (Admin → Usernames) ─────────────────────────
// Nuel, Nov 27: "I'd also like the founder dashboard to have a username
// management section where I can: reserve and unreserve usernames, assign
// reserved usernames to selected accounts, view username availability,
// protect official names against misleading variations, manage exclusive
// usernames for future recognition and premium opportunities, and view the
// history of username assignments and changes."
//
// The rules themselves live in server/handles.js (RESTRICTED, reservedReason).
import crypto from 'crypto'
import q, { getUserById, publicUser } from './db.js'
import { requireAuth } from './auth.js'
import { USERNAME_RE, usernameTaken, reservedReason, RESTRICTED } from './handles.js'

const now = () => Date.now()
const err = (res, code, msg) => res.status(code).json({ error: msg })
const uid = (p) => `${p}-${crypto.randomUUID().slice(0, 8)}`
const admin = (req, res, next) => (req.userRow?.is_admin ? next() : err(res, 403, 'Admins only.'))
export const CATEGORIES = ['restricted', 'official', 'place', 'premium']
const cleanName = (h) => String(h || '').trim().replace(/^@/, '').toLowerCase()

// One line in the history.
export async function recordHandle({ userId = null, handle, oldHandle = null, action, actorId = null, note = '' }) {
  await q.run('INSERT INTO handle_history (id, user_id, handle, old_handle, action, actor_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    uid('hh'), userId, handle ? String(handle).replace(/^@/, '') : null, oldHandle ? String(oldHandle).replace(/^@/, '') : null, action, actorId, String(note).slice(0, 200), now())
}

export function registerUsernameAdmin(app) {
  // Everything reserved, the built-in list, and the latest history.
  app.get('/api/admin/usernames', requireAuth, admin, async (_req, res) => {
    const rows = await q.all('SELECT * FROM reserved_handles ORDER BY created_at DESC')
    const history = await q.all('SELECT * FROM handle_history ORDER BY created_at DESC LIMIT 100')
    const ids = [...new Set([...rows.map((r) => r.assigned_to), ...history.flatMap((h) => [h.user_id, h.actor_id])].filter(Boolean))]
    const people = Object.fromEntries((await Promise.all(ids.map(getUserById))).filter(Boolean).map((u) => [u.id, publicUser(u)]))
    res.json({
      reserved: rows.map((r) => ({ handle: r.handle, category: r.category, note: r.note || '', assignedTo: people[r.assigned_to] || null, createdAt: r.created_at })),
      builtIn: RESTRICTED,
      history: history.map((h) => ({ id: h.id, handle: h.handle, oldHandle: h.old_handle, action: h.action, note: h.note, at: h.created_at,
        user: people[h.user_id] || null, actor: people[h.actor_id] || null })),
    })
  })

  // Is this username free, taken, or held back — and why.
  app.get('/api/admin/usernames/check', requireAuth, admin, async (req, res) => {
    const h = cleanName(req.query.h)
    if (!USERNAME_RE.test(h)) return res.json({ handle: h, status: 'invalid', reason: 'Use 3–20 letters, numbers or underscores.' })
    const owner = await q.get('SELECT id FROM users WHERE LOWER(handle) = ?', `@${h}`)
    if (owner) return res.json({ handle: h, status: 'taken', user: publicUser(await getUserById(owner.id)) })
    const why = await reservedReason(h)
    res.json({ handle: h, status: why ? 'reserved' : 'available', reason: why })
  })

  // Hold a username back.
  app.post('/api/admin/usernames', requireAuth, admin, async (req, res) => {
    const h = cleanName(req.body?.handle)
    if (!USERNAME_RE.test(h)) return err(res, 400, 'Usernames are 3–20 letters, numbers or underscores.')
    const category = CATEGORIES.includes(req.body?.category) ? req.body.category : 'official'
    const note = String(req.body?.note || '').trim().slice(0, 200)
    if (await q.get('SELECT 1 FROM reserved_handles WHERE handle = ?', h)) return err(res, 409, `@${h} is already reserved.`)
    const owner = await q.get('SELECT id FROM users WHERE LOWER(handle) = ?', `@${h}`)
    await q.run('INSERT INTO reserved_handles (handle, category, note, assigned_to, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      h, category, note, owner?.id || null, req.userId, now())
    await recordHandle({ handle: h, action: 'reserved', actorId: req.userId, userId: owner?.id || null, note: category })
    res.json({ ok: true, inUse: !!owner })
  })

  // Let it go again.
  app.delete('/api/admin/usernames/:handle', requireAuth, admin, async (req, res) => {
    const h = cleanName(req.params.handle)
    const { changes } = await q.run('DELETE FROM reserved_handles WHERE handle = ?', h)
    if (!changes) return err(res, 404, 'That username isn’t reserved.')
    await recordHandle({ handle: h, action: 'unreserved', actorId: req.userId })
    res.json({ ok: true })
  })

  // Give a reserved (or free) username to an account. Their old username
  // becomes free; the reservation stays, pointing at them.
  app.post('/api/admin/usernames/:handle/assign', requireAuth, admin, async (req, res) => {
    const h = cleanName(req.params.handle)
    if (!USERNAME_RE.test(h)) return err(res, 400, 'Usernames are 3–20 letters, numbers or underscores.')
    const key = String(req.body?.user || '').trim()
    const target = key.startsWith('@')
      ? await q.get('SELECT * FROM users WHERE LOWER(handle) = LOWER(?) AND deleted_at IS NULL', key)
      : await getUserById(key)
    if (!target || target.deleted_at) return err(res, 404, 'No account found. Use their @username.')
    if (await usernameTaken(h, target.id)) return err(res, 409, `@${h} belongs to someone else. Free it first.`)
    const old = target.handle
    await q.run('UPDATE users SET handle = ? WHERE id = ?', `@${h}`, target.id)
    await q.run(`INSERT INTO reserved_handles (handle, category, note, assigned_to, created_by, created_at) VALUES (?, 'official', '', ?, ?, ?)
      ON CONFLICT (handle) DO UPDATE SET assigned_to = EXCLUDED.assigned_to`, h, target.id, req.userId, now())
    await recordHandle({ userId: target.id, handle: h, oldHandle: old, action: 'assigned', actorId: req.userId })
    res.json({ ok: true, user: publicUser(await getUserById(target.id)) })
  })
}
