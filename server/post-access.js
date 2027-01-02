// ── Who can see a post ───────────────────────────────────────────────
// A post can be for followers only (Dec 24), and someone can keep their
// profile to members or to their connections (Dec 28, server/privacy.js).
// Every place that lists or opens posts goes through one of these, so such a
// post never shows to anyone else: not by its link, in tags, notifications,
// or an answer from the Companion. Posts in a community belong there, and
// follow the community's rules instead: one that approves its members is
// private, so only they see what's posted in it. Blocks count everywhere.
import q, { STAFF_SQL } from './db.js'
import { batch } from './batch.js'

// No block between the viewer and the person in this column, whichever of
// them made it. Takes the viewer's id twice. Their blocks are looked up once
// for the whole list, not again for every row. The column can't be empty.
export const apartSql = (person) => `${person} NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ? UNION ALL SELECT blocker_id FROM user_blocks WHERE blocked_id = ?)`

// People on either side of a block don't see each other's posts. The people
// who look after a post still do: the staff of the community it's in, and
// the VOIDAJ team. Takes the viewer's id four times.
const unblockedSql = (p) => `(${apartSql(`${p}.author_id`)}
  OR EXISTS (SELECT 1 FROM memberships bm WHERE bm.user_id = ? AND bm.community_id = ${p}.community_id AND bm.role IN ${STAFF_SQL})
  OR EXISTS (SELECT 1 FROM users ba WHERE ba.id = ? AND ba.is_admin = 1))`

// Posted in a private community, one that approves who joins it.
export const privateSql = (p = 'posts') => `EXISTS (SELECT 1 FROM communities prv WHERE prv.id = ${p}.community_id AND prv.needs_approval = 1)`

// What's in a private community is for its members. The person who wrote a
// post and the VOIDAJ team can still open it. Takes the viewer's id three times.
const insideSql = (p) => `(NOT ${privateSql(p)} OR ${p}.author_id = ?
  OR EXISTS (SELECT 1 FROM memberships im WHERE im.user_id = ? AND im.community_id = ${p}.community_id)
  OR EXISTS (SELECT 1 FROM users ia WHERE ia.id = ? AND ia.is_admin = 1))`

// An event made in a private community is for its members too. Whoever made
// it, its co-hosts, anyone holding a ticket and the VOIDAJ team can still open
// it. `who` is a column, or a ? that takes eventArgs().
export const eventOpenSql = (e = 'events', who = '?') => `(NOT ${privateSql(e)} OR ${e}.creator_id = ${who}
  OR EXISTS (SELECT 1 FROM memberships em WHERE em.user_id = ${who} AND em.community_id = ${e}.community_id)
  OR EXISTS (SELECT 1 FROM event_hosts eh WHERE eh.user_id = ${who} AND eh.event_id = ${e}.id)
  OR EXISTS (SELECT 1 FROM event_tickets et WHERE et.user_id = ${who} AND et.event_id = ${e}.id)
  OR EXISTS (SELECT 1 FROM users ea WHERE ea.id = ${who} AND ea.is_admin = 1))`
export const eventArgs = (userId) => Array(5).fill(userId || '')
// The private community that keeps this person from an event, if one does.
export const closedEvent = (eventId, userId) => q.get(`SELECT c.id, c.name FROM events e JOIN communities c ON c.id = e.community_id
  WHERE e.id = ? AND NOT ${eventOpenSql('e')}`, eventId, ...eventArgs(userId))

// Blocks, private communities, and the author's own profile setting. Goes with
// openArgs().
export const openSql = (p = 'posts') => `(${unblockedSql(p)} AND ${insideSql(p)} AND (${p}.community_id IS NOT NULL OR ${p}.author_id = ? OR NOT EXISTS (SELECT 1 FROM users pv WHERE pv.id = ${p}.author_id AND (
  (pv.profile_scope = 'members' AND ? = '') OR (pv.profile_scope = 'connections' AND NOT EXISTS (SELECT 1 FROM connections pc WHERE pc.user_id = pv.id AND pc.other_id = ?))))))`
export const openArgs = (userId) => Array(10).fill(userId || '')

// For SQL: `p` is the posts table's alias. Goes with viewerArgs().
export const visibleSql = (p = 'posts') => `((COALESCE(${p}.audience, 'public') <> 'followers' OR ${p}.author_id = ?
  OR EXISTS (SELECT 1 FROM follows vf WHERE vf.follower_id = ? AND vf.followee_id = ${p}.author_id)) AND ${openSql(p)})`
export const viewerArgs = (userId) => [userId || '', userId || '', ...openArgs(userId)]
export const NOT_FOLLOWERS_ONLY = "COALESCE(audience, 'public') <> 'followers'"

const seePost = batch(async (ids, viewer) => new Map((await q.all(`SELECT id FROM posts WHERE id = ANY(?) AND ${visibleSql()}`, ids, ...viewerArgs(viewer))).map((r) => [r.id, true])), () => false)
export async function canSeePost(row, userId) {
  if (!row) return false
  if (row.author_id === userId) return true
  return seePost(row.id, userId || '')
}

// A loom into a community is titled "Loomed: " and the first words of the post
// it spreads. Someone who can't see that post doesn't get its words this way.
export const loomTitle = (title) => (/^Loomed: /.test(title || '') ? 'Loomed post' : title || '')
// The same for a list. Give it the `loom_of` of every row, then ask it for
// each title.
export async function titlesFor(loomOfs, userId) {
  const ids = [...new Set(loomOfs.filter(Boolean))]
  const open = new Set(!ids.length ? [] : (await q.all(`SELECT id FROM posts WHERE id IN (${ids.map(() => '?').join(', ')}) AND COALESCE(hidden, 0) = 0 AND ${NOT_FOLLOWERS_ONLY} AND ${visibleSql()}`, ...ids, ...viewerArgs(userId))).map((r) => r.id))
  return (title, loomOf) => (loomOf && !open.has(loomOf) ? loomTitle(title) : title || '')
}
