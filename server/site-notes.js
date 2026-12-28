// ── Notices around the site (Nuel, Dec 26) ────────────────────────────
// Short lines shown where they matter, like the one before paying. VOIDAJ
// starts with the ones in src/notePlaces.js; founders can reword them,
// switch them off and add their own. A "Must agree" one asks people to tick
// a box before they pay, and keeps a record of who agreed to which wording.
import crypto from 'crypto'
import q, { publicUser } from './db.js'
import { requireAuth } from './auth.js'
import { isFounder, audit } from './founder.js'
import { NOTES, NOTE_KINDS, NOTE_PLACES } from '../src/notePlaces.js'

const now = () => Date.now()
const uid = (p) => `${p}-${crypto.randomBytes(6).toString('hex')}`
const clip = (s, n) => String(s ?? '').trim().slice(0, n)
const PLACE = Object.fromEntries(NOTE_PLACES.map((p) => [p.id, p]))
const FIRST = Object.fromEntries(NOTES.map((n) => [n.id, n]))

let cache = null
async function all(fresh = false) {
  if (!fresh && cache && cache.at > now() - 10000) return cache.notes
  try {
    const rows = await q.all('SELECT * FROM site_notes ORDER BY created_at')
    const saved = Object.fromEntries(rows.map((r) => [r.id, r]))
    const out = (n, own) => ({ id: n.id, place: n.place, kind: n.kind, title: n.title || '', body: n.body, active: n.active !== 0, version: Number(n.version) || 1, own })
    cache = { at: now(), notes: [...NOTES.map((n) => ({ ...out({ ...n, ...saved[n.id], place: n.place }, false), changed: !!saved[n.id] })), ...rows.filter((r) => !FIRST[r.id] && PLACE[r.place]).map((r) => out(r, true))] }
  } catch (e) {
    console.error('[notes]', e.message)
    cache = { at: now(), notes: cache?.notes || NOTES.map((n) => ({ title: '', ...n, active: true, version: 1, own: false })) }
  }
  return cache.notes
}
async function missing(place, userId) {
  const need = (await all()).filter((n) => n.place === place && n.active && n.kind === 'agree')
  if (!need.length) return null
  const got = await q.all('SELECT note_id, version FROM note_acks WHERE user_id = ?', userId)
  return need.find((n) => !got.some((g) => g.note_id === n.id && Number(g.version) === n.version)) || null
}

// Before the routes that take money, so the box can't be skipped.
export function noteGate(app) {
  for (const p of NOTE_PLACES) for (const r of p.buy || []) {
    const [method, path] = r.split(' ')
    app[method](path, async (req, res, next) => {
      if (!req.userId || !(await missing(p.id, req.userId))) return next()
      res.status(409).json({ error: 'Read the notice and tick the box first.', code: 'agree_first' })
    })
  }
}

export function noteRoutes(app, { err, requireAdmin }) {
  app.get('/api/notes', async (req, res) => {
    const notes = (await all()).filter((n) => n.active).map(({ id, place, kind, title, body, version }) => ({ id, place, kind, title, body, version }))
    const acks = req.userId && notes.some((n) => n.kind === 'agree') ? await q.all('SELECT note_id, version FROM note_acks WHERE user_id = ?', req.userId) : []
    res.json({ notes, agreed: acks.map((a) => `${a.note_id}:${a.version}`) })
  })
  app.post('/api/notes/:id/agree', requireAuth, async (req, res) => {
    const n = (await all(true)).find((x) => x.id === req.params.id && x.active && x.kind === 'agree')
    if (!n) return err(res, 404, 'That notice isn’t there any more.')
    // The words changed while they were reading: they must see the new ones.
    if (Number(req.body?.version) !== n.version) return err(res, 409, 'This notice just changed. Read it again.', { code: 'note_changed' })
    await q.run('INSERT INTO note_acks (note_id, version, user_id, words, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', n.id, n.version, req.userId, [n.title, n.body].filter(Boolean).join('\n'), now())
    res.json({ ok: true })
  })

  // ── Founders ──
  const view = async (req) => {
    const counts = Object.fromEntries((await q.all('SELECT note_id, COUNT(DISTINCT user_id)::int AS n FROM note_acks GROUP BY note_id')).map((r) => [r.note_id, r.n]))
    return { founder: isFounder(req.userRow), notes: (await all(true)).map((n) => ({ ...n, agreed: counts[n.id] || 0 })) }
  }
  const founder = (req, res) => (isFounder(req.userRow) ? true : (err(res, 403, 'Only founders can change notices.'), false))
  function read(body, was) {
    const n = { place: was && !was.own ? was.place : PLACE[body?.place] ? body.place : was?.place, kind: NOTE_KINDS.some(([k]) => k === body?.kind) ? body.kind : was?.kind || 'info', title: clip(body?.title ?? was?.title, 80), body: clip(body?.body ?? was?.body, 400), active: typeof body?.active === 'boolean' ? body.active : was?.active ?? true }
    if (!n.place) return 'Pick where it shows.'
    if (!n.body) return 'Write the notice first.'
    if (n.kind === 'agree' && !PLACE[n.place].buy) return '“Must agree” only works where something is bought.'
    return n
  }
  app.get('/api/admin/notes', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  app.post('/api/admin/notes', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const n = read(req.body)
    if (typeof n === 'string') return err(res, 400, n)
    if ((await all(true)).filter((x) => x.own).length >= 50) return err(res, 400, 'That’s 50 notices of your own. Delete one first.')
    await q.run('INSERT INTO site_notes (id, place, kind, title, body, active, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)', uid('sn'), n.place, n.kind, n.title, n.body, n.active ? 1 : 0, now(), now())
    await audit(q, req, 'note.add', `${n.place}: ${n.body.slice(0, 120)}`)
    res.json(await view(req))
  })
  app.put('/api/admin/notes/:id', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const was = (await all(true)).find((x) => x.id === req.params.id)
    if (!was) return err(res, 404, 'That notice isn’t there any more.')
    const n = read(req.body, was)
    if (typeof n === 'string') return err(res, 400, n)
    // New words are a new version: whoever agreed to the old ones is asked
    // again, and the old record keeps the words they saw.
    const version = was.version + (n.title !== was.title || n.body !== was.body ? 1 : 0)
    await q.run(`INSERT INTO site_notes (id, place, kind, title, body, active, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET place = EXCLUDED.place, kind = EXCLUDED.kind, title = EXCLUDED.title, body = EXCLUDED.body, active = EXCLUDED.active, version = EXCLUDED.version, updated_at = EXCLUDED.updated_at`,
      was.id, n.place, n.kind, n.title, n.body, n.active ? 1 : 0, version, now(), now())
    await audit(q, req, 'note.edit', `${n.place}${n.active ? '' : ' (off)'}: ${n.body.slice(0, 120)}`)
    res.json(await view(req))
  })
  // Deletes one of their own. The records of who agreed stay.
  app.delete('/api/admin/notes/:id', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    if (FIRST[req.params.id]) return err(res, 400, 'This one comes with VOIDAJ. Switch it off instead.')
    const { changes } = await q.run('DELETE FROM site_notes WHERE id = ?', req.params.id)
    if (changes) await audit(q, req, 'note.delete', req.params.id)
    res.json(await view(req))
  })
  app.get('/api/admin/notes/:id/agreed', requireAuth, requireAdmin, async (req, res) => {
    const rows = await q.all('SELECT a.version, a.words, a.at, u.* FROM note_acks a JOIN users u ON u.id = a.user_id WHERE a.note_id = ? ORDER BY a.at DESC LIMIT 100', req.params.id)
    res.json({ people: rows.map((r) => ({ user: publicUser(r), version: Number(r.version), words: r.words, at: Number(r.at) })) })
  })
}
