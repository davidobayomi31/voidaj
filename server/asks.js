// ── Questions a few at a time (Nuel, Dec 26) ──────────────────────────
// Two at most, on the page they're about, always with Skip, and never the
// same one twice unless founders set it to come back. Picks only, no typing,
// so nobody is asked to write anything private. An answer adds interests.
import crypto from 'crypto'
import q, { transaction } from './db.js'
import { requireAuth } from './auth.js'
import { isFounder, audit } from './founder.js'
import { ASKS, ASK_PLACES } from '../src/askKinds.js'
import { ALL_INTERESTS } from '../src/interests.js'

const now = () => Date.now()
const DAY = 86400000
const AT_ONCE = 2
const uid = (p) => `${p}-${crypto.randomBytes(6).toString('hex')}`
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const list = (v) => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : [] } catch { return [] } }
const int = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)))
const FIRST = Object.fromEntries(ASKS.map((a, i) => [a.id, { ...a, position: i }]))
const slug = (s) => clip(s, 40).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30)

let cache = null
async function questions(fresh = false) {
  if (!fresh && cache && cache.at > now() - 10000) return cache.asks
  const rows = await q.all('SELECT * FROM ask_questions ORDER BY created_at')
  const out = (r) => ({ id: r.id, place: r.place, words: r.words, many: !!r.many, options: typeof r.options === 'string' ? list(r.options) : r.options, after: Number(r.after_days ?? r.after) || 0, every: Number(r.every_days ?? r.every) || 0, active: r.active != null ? r.active !== 0 : !r.off, own: !FIRST[r.id] })
  const saved = Object.fromEntries(rows.map((r) => [r.id, r]))
  cache = { at: now(), asks: [...ASKS.map((a) => out(saved[a.id] || a)), ...rows.filter((r) => !FIRST[r.id]).map(out)] }
  return cache.asks
}
export async function interestChoices() {
  try { const s = JSON.parse((await q.get("SELECT value FROM site_settings WHERE id = 'interests'"))?.value || '{}'); return { added: s.added || [], hidden: s.hidden || [] } } catch { return { added: [], hidden: [] } }
}
const show = (a) => ({ id: a.id, words: a.words, many: a.many, options: a.options.map(({ id, label }) => ({ id, label })) })

export function askRoutes(app, { err, requireAdmin }) {
  app.get('/api/interests', async (_req, res) => res.json(await interestChoices()))

  // What to ask on this page now.
  app.get('/api/asks', requireAuth, async (req, res) => {
    const place = String(req.query.place || '')
    const age = now() - (Number(req.userRow.created_at) || 0)
    const mine = await q.all('SELECT question_id, at FROM ask_answers WHERE user_id = ?', req.userId)
    const at = Object.fromEntries(mine.map((m) => [m.question_id, Number(m.at)]))
    const here = (await questions()).filter((a) => a.place === place)
    // They've just answered or skipped some here: the rest can wait.
    if (here.some((a) => at[a.id] > now() - DAY / 2)) return res.json({ asks: [] })
    res.json({ asks: here.filter((a) => a.active && age >= a.after * DAY && (!at[a.id] || (a.every && at[a.id] < now() - a.every * DAY))).slice(0, AT_ONCE).map(show) })
  })
  app.get('/api/me/asks', requireAuth, async (req, res) => {
    const asks = Object.fromEntries((await questions()).map((a) => [a.id, a]))
    const rows = await q.all('SELECT * FROM ask_answers WHERE user_id = ? AND picked <> ? ORDER BY at DESC', req.userId, '[]')
    res.json({ answers: rows.filter((r) => asks[r.question_id]).map((r) => ({ ...show(asks[r.question_id]), picked: list(r.picked) })) })
  })
  // `picked` empty means Skip. Interests this question added before and that
  // no longer fit are taken off again; ones they chose themselves stay.
  app.post('/api/asks/:id', requireAuth, async (req, res) => {
    const a = (await questions()).find((x) => x.id === req.params.id)
    if (!a) return err(res, 404, 'That question isn’t there any more.')
    const asked = Array.isArray(req.body?.picked) ? req.body.picked : []
    const picks = a.options.filter((o) => asked.includes(o.id))
    if (!a.many && picks.length > 1) return err(res, 400, 'Pick one.')
    const out = await transaction(async (t) => {
      const me = await t.get('SELECT interests FROM users WHERE id = ? FOR UPDATE', req.userId)
      const was = await t.get('SELECT added FROM ask_answers WHERE user_id = ? AND question_id = ?', req.userId, a.id)
      const before = list(was?.added)
      const own = list(me.interests).filter((i) => !before.includes(i))
      const added = [...new Set(picks.flatMap((o) => o.tags || []))].filter((i) => !own.includes(i))
      await t.run('UPDATE users SET interests = ? WHERE id = ?', JSON.stringify([...own, ...added]), req.userId)
      await t.run(`INSERT INTO ask_answers (user_id, question_id, picked, added, at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (user_id, question_id) DO UPDATE SET picked = EXCLUDED.picked, added = EXCLUDED.added, at = EXCLUDED.at`, req.userId, a.id, JSON.stringify(picks.map((o) => o.id)), JSON.stringify(added), now())
      return [...own, ...added]
    })
    res.json({ interests: out })
  })

  // ── Founders ──
  // Numbers only: who answered what isn't shown to anyone.
  const view = async (req) => {
    const rows = await q.all('SELECT question_id, picked, COUNT(*)::int AS n FROM ask_answers GROUP BY question_id, picked')
    const counts = {}
    for (const r of rows) {
      const c = counts[r.question_id] ??= { answered: 0, skipped: 0, by: {} }
      const p = list(r.picked)
      if (p.length) c.answered += r.n; else c.skipped += r.n
      for (const o of p) c.by[o] = (c.by[o] || 0) + r.n
    }
    return { founder: isFounder(req.userRow), asks: (await questions(true)).map((a) => ({ ...a, stats: counts[a.id] || { answered: 0, skipped: 0, by: {} } })), interests: await interestChoices() }
  }
  const founder = (req, res) => (isFounder(req.userRow) ? true : (err(res, 403, 'Only founders can change the questions.'), false))
  async function read(b, was) {
    const known = new Set([...Object.keys(ALL_INTERESTS), ...(await interestChoices()).added.map((a) => a.id)])
    const seen = new Set()
    const options = Array.isArray(b?.options) ? b.options.map((o) => ({ label: clip(o?.label, 40), id: was?.options.some((x) => x.id === o?.id) ? o.id : slug(o?.label), tags: (Array.isArray(o?.tags) ? o.tags : []).filter((t) => known.has(t)).slice(0, 5) })).filter((o) => o.label && o.id && !seen.has(o.id) && seen.add(o.id)).slice(0, 12) : was?.options || []
    const a = { place: ASK_PLACES.some(([p]) => p === b?.place) ? b.place : was?.place, words: clip(b?.words ?? was?.words, 120), many: typeof b?.many === 'boolean' ? b.many : was?.many ?? true, options, after: int(b?.after ?? was?.after, 365), every: int(b?.every ?? was?.every, 365), active: typeof b?.active === 'boolean' ? b.active : was?.active ?? true }
    if (!a.place) return 'Pick the page it’s asked on.'
    if (!a.words) return 'Write the question first.'
    if (a.options.length < 2) return 'Give at least two different answers.'
    if (a.every && a.every < 30) return 'Asking again needs at least 30 days in between.'
    return a
  }
  const save = (id, a) => q.run(`INSERT INTO ask_questions (id, place, words, many, options, after_days, every_days, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET place = EXCLUDED.place, words = EXCLUDED.words, many = EXCLUDED.many, options = EXCLUDED.options, after_days = EXCLUDED.after_days, every_days = EXCLUDED.every_days, active = EXCLUDED.active`,
    id, a.place, a.words, a.many ? 1 : 0, JSON.stringify(a.options), a.after, a.every, a.active ? 1 : 0, now())
  app.get('/api/admin/asks', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  app.post('/api/admin/asks', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    if ((await questions(true)).filter((x) => x.own).length >= 60) return err(res, 400, 'That’s 60 questions of your own. Delete one first.')
    const a = await read(req.body)
    if (typeof a === 'string') return err(res, 400, a)
    await save(uid('ask'), a)
    await audit(q, req, 'ask.add', a.words)
    res.json(await view(req))
  })
  app.put('/api/admin/asks/:id', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const was = (await questions(true)).find((x) => x.id === req.params.id)
    if (!was) return err(res, 404, 'That question isn’t there any more.')
    const a = await read(req.body, was)
    if (typeof a === 'string') return err(res, 400, a)
    await save(was.id, a)
    await audit(q, req, 'ask.edit', `${a.words}${a.active ? '' : ' (off)'}`)
    res.json(await view(req))
  })
  app.delete('/api/admin/asks/:id', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    if (FIRST[req.params.id]) return err(res, 400, 'This one comes with VOIDAJ. Switch it off instead.')
    await transaction(async (t) => {
      await t.run('DELETE FROM ask_answers WHERE question_id = ?', req.params.id)
      await t.run('DELETE FROM ask_questions WHERE id = ?', req.params.id)
    })
    await audit(q, req, 'ask.delete', req.params.id)
    res.json(await view(req))
  })
  app.put('/api/admin/interests', requireAuth, requireAdmin, async (req, res) => {
    if (!founder(req, res)) return
    const added = [], ids = new Set(Object.keys(ALL_INTERESTS))
    for (const x of Array.isArray(req.body?.added) ? req.body.added.slice(0, 100) : []) {
      const label = clip(x?.label, 30), id = slug(label)
      if (id && !ids.has(id)) { ids.add(id); added.push({ id, label }) }
    }
    const next = { added, hidden: (Array.isArray(req.body?.hidden) ? req.body.hidden : []).filter((x) => ids.has(x)) }
    await q.run("INSERT INTO site_settings (id, value) VALUES ('interests', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(next))
    await audit(q, req, 'interests.save', `${added.length} added, ${next.hidden.length} hidden`)
    res.json(await view(req))
  })
}
