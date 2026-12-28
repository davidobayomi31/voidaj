// ── Who can see a post ───────────────────────────────────────────────
// A post can be for followers only (Dec 24), and someone can keep their
// profile to members or to their connections (Dec 28, server/privacy.js).
// Every place that lists or opens posts goes through one of these, so such a
// post never shows to anyone else: not by its link, in tags, notifications,
// or an answer from the Companion. Posts in a community belong there, and
// follow the community's rules instead.
import q from './db.js'

// The author's own profile setting. Takes the viewer's id three times.
export const openSql = (p = 'posts') => `(${p}.community_id IS NOT NULL OR ${p}.author_id = ? OR NOT EXISTS (SELECT 1 FROM users pv WHERE pv.id = ${p}.author_id AND (
  (pv.profile_scope = 'members' AND ? = '') OR (pv.profile_scope = 'connections' AND NOT EXISTS (SELECT 1 FROM connections pc WHERE pc.user_id = pv.id AND pc.other_id = ?)))))`
export const openArgs = (userId) => [userId || '', userId || '', userId || '']

// For SQL: `p` is the posts table's alias. Goes with viewerArgs().
export const visibleSql = (p = 'posts') => `((COALESCE(${p}.audience, 'public') <> 'followers' OR ${p}.author_id = ?
  OR EXISTS (SELECT 1 FROM follows vf WHERE vf.follower_id = ? AND vf.followee_id = ${p}.author_id)) AND ${openSql(p)})`
export const viewerArgs = (userId) => [userId || '', userId || '', ...openArgs(userId)]
export const NOT_FOLLOWERS_ONLY = "COALESCE(audience, 'public') <> 'followers'"

export async function canSeePost(row, userId) {
  if (!row) return false
  if (row.author_id === userId) return true
  return !!(await q.get(`SELECT 1 FROM posts WHERE id = ? AND ${visibleSql()}`, row.id, ...viewerArgs(userId)))
}
