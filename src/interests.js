// Interests anyone can pick, at sign-up and in Settings. Founders can add
// more or hide some from Admin (server/asks.js); hidden ones stay on the
// profiles that already have them.
import { TAGS } from './data/seed.js'

export const MORE_INTERESTS = { faith: 'Faith', sport: 'Sport', education: 'Education', health: 'Health', travel: 'Travel', film: 'Film & TV', gaming: 'Gaming', parenting: 'Parenting' }
export const ALL_INTERESTS = { ...Object.fromEntries(Object.entries(TAGS).map(([id, t]) => [id, t.label])), ...MORE_INTERESTS }
// The shorter list at sign-up.
export const FIRST_INTERESTS = ['tech', 'business', 'food', 'fashion', 'music', 'photography', 'art', 'fitness', 'farming', 'design', 'writing', 'learning', 'mentorship', 'sustainability', ...Object.keys(MORE_INTERESTS)]
export function interestList({ added = [], hidden = [] } = {}, { first = false, keep = [] } = {}) {
  const base = first ? FIRST_INTERESTS.map((id) => [id, ALL_INTERESTS[id]]) : Object.entries(ALL_INTERESTS)
  const all = [...base, ...added.map((a) => [a.id, a.label])]
  // Their own picks always show, so they can be taken off.
  return [...all.filter(([id]) => !hidden.includes(id) || keep.includes(id)), ...keep.filter((id) => !all.some(([x]) => x === id)).map((id) => [id, ALL_INTERESTS[id] || id])]
}
