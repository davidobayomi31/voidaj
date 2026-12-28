// Each plan's name and what it gives, by id, kept up to date by
// server/plans.js. Here so db.js can read it without asking the database.
export const planInfo = {}
// Extras bought by the month on their own (users.addons: { id: until }).
export function activeAddons(row, at = Date.now()) {
  let all = {}
  try { all = JSON.parse(row?.addons || '{}') || {} } catch { /* none */ }
  return Object.fromEntries(Object.entries(all).filter(([, until]) => Number(until) > at))
}
// Tools and a frame from Journey rewards (users.perks, server/journey.js).
const perksOf = (row) => { try { return JSON.parse(row?.perks || '{}') || {} } catch { return {} } }
export const activePerks = (row, at = Date.now()) => Object.fromEntries(Object.entries(perksOf(row).tools || {}).filter(([, until]) => Number(until) > at))
export const frameOf = (row, at = Date.now()) => { const f = perksOf(row).frame; return f && Number(f.until) > at ? f.id : '' }
export const withAddons = (row, gives) => ({ ...gives, ...Object.fromEntries(Object.keys({ ...activeAddons(row), ...activePerks(row) }).map((id) => [id, true])) })
export const infoOf = (row) => {
  const info = planInfo[activePlan(row).plan || 'basic'] || planInfo.basic || { name: '', gives: {} }
  return { ...info, gives: withAddons(row, info.gives) }
}

// Which plan someone is on right now, worked out from their row. Paid time
// is never lost: moving up keeps what was left of the old plan for
// afterwards, and moving down waits until the current plan ends. That
// waiting time sits in users.plan_queue as [{ plan, ms }].
export function activePlan(row, at = Date.now()) {
  let plan = row?.plan || null
  let until = Number(row?.plan_until) || 0
  let queue = []
  try { queue = JSON.parse(row?.plan_queue || '[]') } catch { /* nothing waiting */ }
  queue = [...queue]
  while (until <= at && queue.length) { const next = queue.shift(); plan = next.plan; until += next.ms }
  return plan && until > at ? { plan, until, queue } : { plan: null, until: null, queue: [] }
}

// Buying `ms` more of `plan`. `rank` says which plan is higher.
export function addPlanTime(row, plan, ms, rank, at = Date.now()) {
  const now = activePlan(row, at)
  const inQueue = now.queue.find((x) => x.plan === plan)
  const rest = now.queue.filter((x) => x.plan !== plan)
  if (!now.plan) return { plan, until: at + ms, queue: [] }
  if (now.plan === plan) return { ...now, until: now.until + ms }
  if (rank(plan) > rank(now.plan)) return { plan, until: at + ms + (inQueue?.ms || 0), queue: [{ plan: now.plan, ms: now.until - at }, ...rest] }
  return { ...now, queue: [...rest, { plan, ms: ms + (inQueue?.ms || 0) }].sort((a, b) => rank(b.plan) - rank(a.plan)) }
}
