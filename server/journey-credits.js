// Single-use rewards from VOIDAJ Journey: a free promotion, a bump, or keeping
// a post up. On its own so the pages that use one needn't know the rest.
import q from './db.js'
import { switchedOff } from './site-switches.js'

const now = () => Date.now()
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
// Takes one credit of this kind, or returns null. Give it back if what it was
// for didn't happen.
const usable = "status = 'active' AND used < uses AND (until IS NULL OR until > ?)"
export const creditsOf = async (userId, type) => (await q.all(`SELECT id, name, amount, uses - used AS n, until FROM journey_grants WHERE user_id = ? AND type = ? AND ${usable} ORDER BY until NULLS LAST, at`, userId, type, now()))
export async function useCredit(userId, type, on, { atLeast = 0 } = {}) {
  if (await switchedOff('journey')) return null
  for (const c of (await creditsOf(userId, type)).filter((x) => x.amount >= atLeast).sort((a, b) => a.amount - b.amount)) {
    const g = await q.get(`UPDATE journey_grants SET used = used + 1, used_on = (used_on::jsonb || ?::jsonb)::text,
      status = CASE WHEN used + 1 >= uses THEN 'used' ELSE status END, closed_at = CASE WHEN used + 1 >= uses THEN ?::bigint ELSE closed_at END
      WHERE id = ? AND ${usable} RETURNING id`, JSON.stringify([{ at: now(), on: clip(on, 100) }]), now(), c.id, now())
    if (g) return g.id
  }
  return null
}
export const giveBack = (id) => q.run("UPDATE journey_grants SET used = used - 1, used_on = (used_on::jsonb - -1)::text, status = CASE WHEN status = 'used' THEN 'active' ELSE status END, closed_at = CASE WHEN status = 'used' THEN NULL ELSE closed_at END WHERE id = ? AND used > 0", id)
