// ── Who can see a post ───────────────────────────────────────────────
// A post can be for followers only (Dec 24). Every place that lists or opens
// posts goes through one of these two, so such a post never shows to anyone
// else: not by its link, in tags, notifications, or an answer from the
// Companion.
import q from './db.js'

// For SQL: `p` is the posts table's alias. Takes the viewer's id twice.
export const visibleSql = (p = 'posts') => `(COALESCE(${p}.audience, 'public') <> 'followers' OR ${p}.author_id = ?
  OR EXISTS (SELECT 1 FROM follows vf WHERE vf.follower_id = ? AND vf.followee_id = ${p}.author_id))`
export const viewerArgs = (userId) => [userId || '', userId || '']
export const NOT_FOLLOWERS_ONLY = "COALESCE(audience, 'public') <> 'followers'"

export async function canSeePost(row, userId) {
  if (!row) return false
  if (row.audience !== 'followers' || row.author_id === userId) return true
  return !!userId && !!(await q.get('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?', userId, row.author_id))
}
