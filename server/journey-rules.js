// What founders have set for VOIDAJ Journey: the levels, when an invite
// counts, the achievements and the rewards. db.js needs it to work out
// levels, so it asks for the database rather than importing it.
import { FIRST_LEVELS, FIRST_RULES, FIRST_ACHIEVEMENTS, FIRST_REWARDS } from '../src/journeyKinds.js'

const number = (levels) => levels.map((l, level) => ({ level, ...l }))
// The same list object for good: whoever imported it sees changes.
export const LEVELS = number(FIRST_LEVELS)

let cache = null
let asking = null // people who ask while it's being read share the answer
export async function journeySettings(q, fresh = false) {
  if (fresh) return readJourney(q)
  if (cache && cache.at > Date.now() - 10_000) return cache.value
  asking ??= readJourney(q).finally(() => { asking = null })
  return asking
}
async function readJourney(q) {
  let s = {}
  try { s = JSON.parse((await q.get("SELECT value FROM site_settings WHERE id = 'journey'"))?.value || '{}') } catch (e) {
    // A slow database must not put everyone back on the first settings.
    if (cache) return cache.value
    console.error('[journey]', e.message)
  }
  const value = {
    levels: number(s.levels?.length >= 5 ? s.levels : FIRST_LEVELS),
    rules: { ...FIRST_RULES, ...s.rules },
    achievements: (s.achievements || FIRST_ACHIEVEMENTS).map((a) => ({ on: true, ...a })),
    rewards: s.rewards || FIRST_REWARDS,
  }
  LEVELS.splice(0, LEVELS.length, ...value.levels)
  cache = { at: Date.now(), value }
  return value
}
export async function saveJourney(q, part, value) {
  // Only the part that changed: what's never been touched keeps following
  // the starting list above.
  await q.run(`INSERT INTO site_settings (id, value) VALUES ('journey', ?)
    ON CONFLICT (id) DO UPDATE SET value = (site_settings.value::jsonb || excluded.value::jsonb)::text`, JSON.stringify({ [part]: value }))
  return journeySettings(q, true)
}
