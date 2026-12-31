// ── Privacy choices (Nuel, Dec 25) ────────────────────────────────────
// Who can see someone and who can reach them. Everything starts the way it
// was before there was a choice, so nobody's account changed by itself.
//
// "Connections" here means the people *they* connected with, not anyone who
// tapped Connect on them: otherwise a stranger could let themselves in.
import q, { publicUser, getUserById, readSettings } from './db.js'
import { requireAuth } from './auth.js'
import { batch } from './batch.js'

const picked = batch(async (owners, viewer) => new Map((await q.all('SELECT user_id FROM connections WHERE user_id = ANY(?) AND other_id = ?', owners, viewer)).map((r) => [r.user_id, true])), () => false)

// Whether `viewerId` may do one of WHO to this person (a users row).
export async function allows(row, viewerId, what) {
  if (!row || row.id === viewerId) return true
  const level = readSettings(row).who[what]
  if (level === 'everyone') return true
  return level === 'connections' && !!viewerId && !!(await picked(row.id, viewerId))
}
const CANT = {
  connect: (n) => `${n} isn’t taking new connections right now.`,
  invites: (n) => `${n} only takes invitations from people they’re connected with.`,
  takes: (n) => `${n} has limited who can leave a take on their posts.`,
  looms: (n) => `${n} has limited who can loom their posts.`,
}
export const refusal = async (row, viewerId, what) => (await allows(row, viewerId, what) ? null : CANT[what](row.name))

// Open to everyone, to people who are signed in, or to their connections.
export async function canSeeProfile(row, viewer) {
  if (!row?.profile_scope || row.id === viewer?.id || viewer?.is_admin) return true
  if (!viewer) return false
  return row.profile_scope === 'members' || !!(await picked(row.id, viewer.id))
}

// Someone tagged with @ who doesn't let this person tag them.
export async function tagRefused(viewerId, ...texts) {
  const names = [...new Set(texts.join(' ').toLowerCase().match(/@[a-z0-9_.]{3,20}/g) || [])].map((h) => h.replace(/\.+$/, '')).slice(0, 20)
  if (!names.length) return null
  const rows = await q.all(`SELECT * FROM users WHERE deleted_at IS NULL AND LOWER(handle) IN (${names.map(() => '?').join(',')})`, ...names)
  for (const r of rows) if (!(await allows(r, viewerId, 'tags'))) return `${r.handle} doesn’t let people tag them. Take the @ off their name to post this.`
  return null
}

// Muted: you don't see their posts or statuses, and nothing they do notifies
// you. Restricted: that, and their takes on your posts are only seen by the
// two of you. They aren't told either way.
export const quietIds = async (userId) => new Set(!userId ? [] : (await q.all('SELECT other_id FROM user_mutes WHERE user_id = ?', userId)).map((r) => r.other_id))
export const muteOf = async (userId, otherId) => (userId ? (await q.get('SELECT kind FROM user_mutes WHERE user_id = ? AND other_id = ?', userId, otherId))?.kind || null : null)

export function privacyRoutes(app, { err }) {
  app.put('/api/users/:id/mute', requireAuth, async (req, res) => {
    const other = await getUserById(req.params.id)
    if (!other || other.deleted_at) return err(res, 404, 'Person not found.')
    if (other.id === req.userId) return err(res, 400, 'That’s you.')
    const kind = req.body?.kind || null
    if (kind && !['mute', 'restrict'].includes(kind)) return err(res, 400, 'Pick mute or restrict.')
    if (kind) await q.run('INSERT INTO user_mutes (user_id, other_id, kind, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, other_id) DO UPDATE SET kind = EXCLUDED.kind', req.userId, other.id, kind, Date.now())
    else await q.run('DELETE FROM user_mutes WHERE user_id = ? AND other_id = ?', req.userId, other.id)
    res.json({ kind })
  })
  app.get('/api/me/mutes', requireAuth, async (req, res) => {
    const rows = await q.all('SELECT u.*, m.kind AS mute_kind FROM user_mutes m JOIN users u ON u.id = m.other_id WHERE m.user_id = ? AND u.deleted_at IS NULL ORDER BY m.created_at DESC', req.userId)
    res.json({ people: rows.map((r) => ({ ...publicUser(r), kind: r.mute_kind })) })
  })
}
