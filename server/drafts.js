// ── Saved drafts and scheduled posts (Nuel's plan tools, Dec 27) ─────
// A scheduled post is a draft with a time on it. When the time comes it goes
// up through the same route as any other post, so every rule still applies
// (language, photos, being in the community). If it can't go up it turns back
// into a draft that says why, and its writer is told.
//
// When a plan ends, what's already saved stays: it can be opened, posted or
// deleted, and what's scheduled still goes up. Only adding more stops.
import { blockOn, blockedWords } from './enforcement.js'
import { switchedOff } from './site-switches.js'
import q, { getUserById } from './db.js'
import { requireAuth } from './auth.js'
import { textAllowed } from './content-filter.js'
import { cleanCategory } from './categories.js'
import { can } from './plans.js'
import { notice } from './dec18.js'
import { onCron } from './payments.js'

export const MOST_DRAFTS = 50
export const MOST_SCHEDULED = 20
export const DAYS_AHEAD = 60
const MINUTE = 60_000
const now = () => Date.now()
const uid = () => 'dr' + now().toString(36) + Math.random().toString(36).slice(2, 7)
const err = (res, code, msg, more = {}) => res.status(code).json({ error: msg, ...more })
const NEEDS = {
  drafts: 'Saving drafts comes with a paid plan. See Settings → Subscription & Plans.',
  scheduled: 'Scheduling posts comes with a paid plan. See Settings → Subscription & Plans.',
}
const NOTHING = 'Write something or add a photo first.'
const GONE = 'That draft isn’t here any more. It may have gone up already.'
const read = (s) => { try { return JSON.parse(s || '{}') } catch { return {} } }

export function draftRoutes(app, { newPost, cleanMedia }) {
  // What was written, kept as it is; the choices are checked when it goes up.
  const clean = async (req) => {
    const b = req.body || {}
    const text = (v, n) => String(v ?? '').slice(0, n)
    return {
      audience: ['community', 'city', 'public', 'followers'].includes(b.audience) ? b.audience : 'community',
      communityId: text(b.communityId, 80), title: text(b.title, 140), body: text(b.body, 20_000),
      media: await cleanMedia(b.media, req.userId, 'posts'), location: text(b.location, 80),
      category: cleanCategory(b.category), takesOff: !!b.takesOff,
      poll: (Array.isArray(b.poll) ? b.poll : []).slice(0, 4).map((x) => text(x, 60)),
    }
  }
  const empty = (d) => !d.title.trim() && !d.body.trim() && !d.media.length && !d.poll.some((x) => x.trim())
  const out = async (row) => {
    const data = read(row.data)
    const community = data.audience === 'community' ? await q.get('SELECT id, name FROM communities WHERE id = ?', data.communityId) : null
    return { id: row.id, ...data, communityName: community?.name || '', publishAt: row.publish_at == null ? null : Number(row.publish_at), problem: row.problem || '', updatedAt: Number(row.updated_at) }
  }
  const mine = (req) => q.get("SELECT * FROM post_drafts WHERE id = ? AND user_id = ? AND state <> 'posting'", String(req.params.id).slice(0, 80), req.userId)
  const count = async (userId, state) => (await q.get('SELECT COUNT(*)::int AS n FROM post_drafts WHERE user_id = ? AND state = ?', userId, state)).n

  // The time asked for, or null for none. Sends the answer itself when it's wrong.
  const timeFrom = (req, res) => {
    const at = Number(req.body?.publishAt)
    if (!Number.isFinite(at) || at < now() + MINUTE) { err(res, 400, 'Pick a time that hasn’t passed yet.'); return 0 }
    if (at > now() + DAYS_AHEAD * 24 * 60 * MINUTE) { err(res, 400, `Pick a time in the next ${DAYS_AHEAD} days.`); return 0 }
    return Math.floor(at)
  }

  // Puts one up. The row is claimed first, so it can't go up twice.
  const post = async (row, req, answer) => {
    const took = await q.run("UPDATE post_drafts SET state = 'posting', updated_at = ? WHERE id = ? AND state = ?", now(), row.id, row.state)
    if (!took.changes) return { code: 409, body: { error: GONE } }
    const back = (problem, state = 'draft') => q.run('UPDATE post_drafts SET state = ?, publish_at = ?, problem = ?, updated_at = ? WHERE id = ?', state, state === 'draft' ? null : row.publish_at, problem, now(), row.id)
    const got = { code: 200, body: null }
    const res = { status(c) { got.code = c; return res }, json(b) { got.body = b; return res } }
    try {
      await newPost({ ...req, body: read(row.data) }, res)
    } catch (e) {
      console.error('[drafts]', e.message)
      got.code = 500; got.body = { error: 'Something went wrong on our side, so it wasn’t posted. Please try again.' }
    }
    if (got.code === 200 && got.body?.post) await q.run('DELETE FROM post_drafts WHERE id = ?', row.id)
    // Posting it by hand and being refused leaves it exactly as it was.
    else await back(answer ? row.problem || '' : got.body?.error || 'It couldn’t be posted.', answer ? row.state : 'draft')
    return got
  }

  app.get('/api/drafts', requireAuth, async (req, res) => {
    await publishDue(true)
    const rows = await q.all("SELECT * FROM post_drafts WHERE user_id = ? AND state <> 'posting' ORDER BY publish_at NULLS LAST, updated_at DESC", req.userId)
    res.json({ drafts: await Promise.all(rows.map(out)), most: { drafts: MOST_DRAFTS, scheduled: MOST_SCHEDULED, days: DAYS_AHEAD } })
  })
  app.get('/api/drafts/:id', requireAuth, async (req, res) => {
    const row = await mine(req)
    if (!row) return err(res, 404, GONE)
    res.json({ draft: await out(row) })
  })

  // Save a new one. With `publishAt` it's scheduled.
  app.post('/api/drafts', requireAuth, async (req, res) => {
    const timed = req.body?.publishAt != null
    if (!(await can(req.userRow, timed ? 'scheduled' : 'drafts'))) return err(res, 403, NEEDS[timed ? 'scheduled' : 'drafts'], { code: 'plan_limit' })
    const at = timed ? timeFrom(req, res) : null
    if (timed && !at) return
    let d
    try { d = await clean(req) } catch (e) { return err(res, 400, e.message) }
    if (empty(d)) return err(res, 400, NOTHING)
    if (!textAllowed(res, d.title, d.body, d.location, ...d.poll)) return
    const state = timed ? 'scheduled' : 'draft'
    const most = timed ? MOST_SCHEDULED : MOST_DRAFTS
    if (await count(req.userId, state) >= most) return err(res, 400, timed ? `You can have ${most} posts scheduled at once.` : `You can keep ${most} drafts. Delete one to save another.`)
    const id = uid()
    await q.run("INSERT INTO post_drafts (id, user_id, state, data, publish_at, problem, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', ?, ?)", id, req.userId, state, JSON.stringify(d), at, now(), now())
    res.json({ draft: await out(await q.get('SELECT * FROM post_drafts WHERE id = ?', id)) })
  })

  // Change what it says, or only its time: `publishAt` null takes the time off.
  app.put('/api/drafts/:id', requireAuth, async (req, res) => {
    const row = await mine(req)
    if (!row) return err(res, 404, GONE)
    let { state } = row
    let at = row.publish_at
    if (req.body?.publishAt === null) { state = 'draft'; at = null } else if (req.body?.publishAt !== undefined) {
      if (!(await can(req.userRow, 'scheduled'))) return err(res, 403, NEEDS.scheduled, { code: 'plan_limit' })
      at = timeFrom(req, res)
      if (!at) return
      if (state !== 'scheduled' && await count(req.userId, 'scheduled') >= MOST_SCHEDULED) return err(res, 400, `You can have ${MOST_SCHEDULED} posts scheduled at once.`)
      state = 'scheduled'
    }
    let { data } = row
    if (req.body?.body !== undefined || req.body?.title !== undefined || req.body?.media !== undefined) {
      let d
      try { d = await clean(req) } catch (e) { return err(res, 400, e.message) }
      if (empty(d)) return err(res, 400, NOTHING)
      if (!textAllowed(res, d.title, d.body, d.location, ...d.poll)) return
      data = JSON.stringify(d)
    }
    const done = await q.run("UPDATE post_drafts SET state = ?, publish_at = ?, data = ?, problem = '', updated_at = ? WHERE id = ? AND state = ?", state, at, data, now(), row.id, row.state)
    if (!done.changes) return err(res, 409, GONE)
    res.json({ draft: await out(await q.get('SELECT * FROM post_drafts WHERE id = ?', row.id)) })
  })

  app.post('/api/drafts/:id/post', requireAuth, async (req, res) => {
    const row = await mine(req)
    if (!row) return err(res, 404, GONE)
    const { code, body } = await post(row, { userId: req.userId, userRow: req.userRow }, true)
    res.status(code).json(body)
  })
  app.delete('/api/drafts/:id', requireAuth, async (req, res) => {
    const row = await mine(req)
    if (!row) return err(res, 404, GONE)
    await q.run("DELETE FROM post_drafts WHERE id = ? AND state <> 'posting'", row.id)
    res.json({ ok: true })
  })

  // Everything whose time has come. Asked when people open their feed or
  // their drafts and by the hourly job, but at most twice a minute.
  let last = 0
  async function publishDue(force = false) {
    if (!force && now() - last < 30_000) return 0
    last = now()
    // Posting switched off, or the site closed: they go up once it's back.
    if (await switchedOff('posting')) return 0
    // One that was cut off half way might be up already, so it's never tried
    // again by itself.
    await q.run("UPDATE post_drafts SET state = 'draft', publish_at = NULL, problem = ? WHERE state = 'posting' AND updated_at < ?", 'We were cut off while posting this. Check your profile to see if it went up before you post it again.', now() - 10 * MINUTE)
    const rows = await q.all("SELECT * FROM post_drafts WHERE state = 'scheduled' AND publish_at <= ? ORDER BY publish_at LIMIT 10", now())
    for (const row of rows) {
      const user = await getUserById(row.user_id)
      if (!user || user.deleted_at) { await q.run('DELETE FROM post_drafts WHERE id = ?', row.id); continue }
      if (user.suspended_at) { await q.run("UPDATE post_drafts SET state = 'draft', publish_at = NULL, problem = ? WHERE id = ?", `Your account was ${user.paused_at ? 'paused' : 'suspended'} at the time, so this wasn’t posted.`, row.id); continue }
      const block = await blockOn(user.id, 'posting')
      if (block) { await q.run("UPDATE post_drafts SET state = 'draft', publish_at = NULL, problem = ? WHERE id = ?", blockedWords(block, 'posting'), row.id); continue }
      const got = await post(row, { userId: user.id, userRow: user })
      if (got.code === 409) continue
      await (got.code === 200
        ? notice(user.id, { title: 'Your scheduled post is up', link: `/post/${got.body.post.id}`, email: false })
        : notice(user.id, { title: 'Your scheduled post didn’t go up', body: `${got.body?.error || ''} It’s in your drafts.`.trim(), link: '/drafts', about: 'posts' })).catch(() => {})
    }
    return rows.length
  }
  const quietly = (force) => publishDue(force).catch((e) => { console.error('[drafts]', e.message); return 0 })
  onCron(() => quietly(true))
  return { publishDue: quietly }
}
