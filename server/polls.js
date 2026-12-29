// ── Polls and member lists in communities (Nuel's mock-up, Dec 25) ─────
// A poll is two to four short choices on a post. One vote each, which can be
// changed. Numbers show once you've voted (pollOf in db.js).
import q, { pollOf, publicUser, readSettings, STAFF_SQL } from './db.js'
import { requireAuth } from './auth.js'
import { canSeePost } from './post-access.js'
import { realUser } from './samples.js'
import * as guard from './guard.js'

const err = (res, code, msg) => res.status(code).json({ error: msg })

export function cleanPoll(raw) {
  if (raw == null || raw === '') return []
  const list = (Array.isArray(raw) ? raw : []).map((x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean)
  if (!list.length) return []
  if (new Set(list.map((x) => x.toLowerCase())).size !== list.length) throw new Error('Two of the choices are the same.')
  if (list.length < 2 || list.length > 4) throw new Error('A poll needs two to four choices.')
  return list
}

export function pollRoutes(app) {
  app.post('/api/posts/:id/poll', requireAuth, async (req, res) => {
    const post = await q.get('SELECT * FROM posts WHERE id = ? AND hidden = 0', String(req.params.id).slice(0, 80))
    const poll = post && await canSeePost(post, req.userId) && await pollOf(post, req.userId)
    if (!poll) return err(res, 404, 'That poll isn’t here any more.')
    const choice = Number(req.body?.choice)
    if (!Number.isInteger(choice) || choice < 0 || choice >= poll.options.length) return err(res, 400, 'Pick one of the choices.')
    if (await guard.eitherBlocked(req.userId, post.author_id)) return err(res, 403, 'You can’t vote in this poll.')
    if (post.community_id && !(await q.get('SELECT 1 FROM memberships WHERE user_id = ? AND community_id = ?', req.userId, post.community_id))) return err(res, 403, 'Join the community to vote.')
    await q.run(`INSERT INTO poll_votes (post_id, user_id, choice, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (post_id, user_id) DO UPDATE SET choice = EXCLUDED.choice, created_at = EXCLUDED.created_at`, post.id, req.userId, choice, Date.now())
    res.json({ poll: await pollOf(post, req.userId) })
  })

  // Who's in a community: the people who run it first. Communities that
  // approve their members only show the list to members.
  app.get('/api/communities/:id/members', async (req, res) => {
    const c = await q.get('SELECT id, needs_approval FROM communities WHERE id = ? AND suspended_at IS NULL', String(req.params.id).slice(0, 80))
    if (!c) return err(res, 404, 'Community not found.')
    const me = req.userId || ''
    const inside = req.userRow?.is_admin || await q.get('SELECT 1 FROM memberships WHERE user_id = ? AND community_id = ?', me, c.id)
    const rows = await q.all(`SELECT u.*, m.role AS member_role FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.community_id = ? AND u.deleted_at IS NULL AND u.suspended_at IS NULL AND ${realUser('u')} ${c.needs_approval && !inside ? `AND m.role IN ${STAFF_SQL}` : ''}
        AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'moderator' THEN 2 ELSE 3 END, m.created_at DESC LIMIT 60`, c.id, me, me)
    res.json({ members: rows.filter((u) => inside || u.member_role !== 'member' || readSettings(u).show.communities).map((u) => ({ ...publicUser(u), role: u.member_role })), limited: !!c.needs_approval && !inside })
  })
}
