// ── What each plan gives (Nuel, Dec 24: "Subscription Arrangement") ────
// One list of entitlements for the whole site. A plan is only a set of
// values for this list, so nothing anywhere asks "is this person Pro?":
// it asks what they may do, with entitlementsFor(), roomFor() or can().
// Founders change the values, names and blurbs, and add new plans, in
// Admin → Prices & Plans; the numbers below are the ones Nuel sent on Dec 24.
// Selling plans and extra room is in server/pricing.js.
//
//   room     how many you can have at once. Extra ones can be bought.
//   amount   a size or a length, not something that fills up.
//   feature  on or off. One with `addon` can also be bought by the month.
import q, { getUserById } from './db.js'
import { activePlan, planInfo, withAddons } from './plan-time.js'

export const ENTITLEMENTS = [
  { id: 'communities', kind: 'room', label: 'Communities you run', one: 'community', many: 'communities', slots: true, free: 'Close one you no longer run' },
  { id: 'events', kind: 'room', label: 'Upcoming events you host', one: 'upcoming event', many: 'upcoming events', slots: true, free: 'Wait until one has passed' },
  { id: 'jobs', kind: 'room', label: 'Open job listings', one: 'open job listing', many: 'open job listings', slots: true, free: 'Close one' },
  { id: 'services', kind: 'room', label: 'Active services', one: 'active service', many: 'active services', slots: true, free: 'Pause one' },
  { id: 'businesses', kind: 'room', label: 'Business pages', one: 'business page', many: 'business pages', slots: true, free: 'Remove one' },
  { id: 'badges', kind: 'room', label: 'Badges you make', one: 'badge of your own', many: 'badges of your own', free: 'Delete one', always: true },
  { id: 'photos', kind: 'amount', label: 'Photos on a post', unit: 'photos on a post', min: 1, max: 20 },
  { id: 'postDays', kind: 'amount', label: 'Days a public post stays up', unit: 'days for a public post', min: 7, max: 3650 },
  { id: 'freePromos', kind: 'amount', label: 'Free promoted listings each month', unit: 'free promoted listings a month', max: 30 },
  { id: 'promoDays', kind: 'amount', label: 'Longest free promotion, in days', unit: 'days for each free promotion', max: 14 },
  { id: 'team', kind: 'amount', label: 'People on each business’s team', unit: 'people on each business’s team', max: 100 },
  { id: 'cardStyles', kind: 'feature', label: 'Premium designs for your VOIDAJ digital card', addon: 'Digital card design', about: 'Pick the colour of your VOIDAJ digital card.' },
  { id: 'profileStyles', kind: 'feature', label: 'Premium profile themes', addon: 'Profile theme', about: 'Pick the colour at the top of your profile.' },
  { id: 'decor', kind: 'feature', label: 'A decorative badge beside your name', addon: 'Decorative badge', about: 'A little picture beside your name. It isn’t a verification.' },
  { id: 'eventInsights', kind: 'feature', label: 'Event analytics: sign-ups by day, places, returning guests and ticket sales', addon: 'Event analytics', about: 'Sign-ups by day, where people are from, who came back and how tickets sold, for every event you host.' },
  { id: 'proJobs', kind: 'feature', label: 'Apply to jobs for verified pros and members' },
  { id: 'insights', kind: 'feature', label: 'Insights: how your posts, events, jobs and services are doing' },
  { id: 'businessInsights', kind: 'feature', label: 'Business performance: views, enquiries and promotions for each listing' },
  { id: 'businessStyles', kind: 'feature', label: 'Style your business page: pick its colour and pin a listing to the top' },
]
const ENT = Object.fromEntries(ENTITLEMENTS.map((e) => [e.id, e]))

const DEFAULTS = [
  { id: 'basic', name: 'Basic', rank: 0, onSale: true, blurb: 'For everyday participation and discovery.',
    gives: { communities: 1, events: 2, jobs: 2, services: 2, businesses: 1, badges: 0, photos: 5, postDays: 90, freePromos: 0, promoDays: 0, team: 0, cardStyles: false, profileStyles: false, decor: false, eventInsights: false, proJobs: false, insights: false, businessInsights: false, businessStyles: false } },
  { id: 'pro', name: 'Pro', rank: 10, onSale: true, blurb: 'For professionals, creators and active organisers.',
    gives: { communities: 5, events: 10, jobs: 10, services: 10, businesses: 3, badges: 1, photos: 10, postDays: 365, freePromos: 0, promoDays: 0, team: 0, cardStyles: true, profileStyles: true, decor: true, eventInsights: true, proJobs: true, insights: true, businessInsights: false, businessStyles: false } },
  { id: 'business', name: 'Business Pro', rank: 20, onSale: true, blurb: 'For businesses, brands, agencies and organisations looking to grow.',
    gives: { communities: 10, events: 25, jobs: 30, services: 30, businesses: 5, badges: 1, photos: 10, postDays: 365, freePromos: 1, promoDays: 7, team: 5, cardStyles: true, profileStyles: true, decor: true, eventInsights: true, proJobs: true, insights: true, businessInsights: true, businessStyles: true } },
]
// The looks a digital card, profile or business page can have ('' is the
// usual one). The colours are in src/looks.js.
export const LOOKS = ['emerald', 'ocean', 'sunset', 'rose', 'gold', 'graphite']
// Decorative badges; the pictures are in src/decor.js.
export const DECOR = ['fire', 'sparkles', 'heart', 'flower', 'rocket', 'music', 'art', 'football', 'earth', 'palm']
const remember = (plans) => { for (const p of plans) planInfo[p.id] = { name: p.name, gives: p.gives } }
remember(DEFAULTS)
// Before limits are switched on, everyone keeps the room they had.
const OPEN_ROOM = { businesses: 5 }

// Kept for a few seconds: this is asked on most requests.
let cache = null
export const forgetPlans = () => { cache = null }
export async function catalogue() {
  if (cache && cache.at > Date.now() - 10_000) return cache
  const rows = await q.all('SELECT * FROM plan_settings')
  const saved = Object.fromEntries(rows.map((r) => [r.id, r]))
  const read = (r) => { try { return JSON.parse(r.gives || '{}') } catch { return {} } }
  const made = rows.filter((r) => !r.id.startsWith('_') && !DEFAULTS.some((d) => d.id === r.id))
    .map((r) => ({ id: r.id, gives: DEFAULTS[0].gives, name: r.id, rank: 5, onSale: false, blurb: '' }))
  const plans = [...DEFAULTS, ...made].map((d) => {
    const r = saved[d.id]
    return r ? { ...d, name: r.name || d.name, blurb: r.blurb ?? d.blurb, rank: d.id === 'basic' ? 0 : Number(r.rank), onSale: d.id === 'basic' || !!r.on_sale, gives: { ...d.gives, ...read(r) } } : d
  }).sort((a, b) => a.rank - b.rank)
  cache = { at: Date.now(), plans, limitsOn: !!saved._limits?.on_sale, hostPaysShare: saved._ticket_share ? !!saved._ticket_share.on_sale : true }
  remember(plans)
  return cache
}
export async function planOf(row) {
  const { plan } = activePlan(row)
  const { plans } = await catalogue()
  return plans.find((p) => p.id === (plan || 'basic')) || plans[0]
}

// What this person has: their plan, plus extra room they've bought.
export async function entitlementsFor(row) {
  const gives = withAddons(row, (await planOf(row)).gives)
  const extra = {}
  if (row?.id) {
    for (const r of await q.all('SELECT entitlement, SUM(amount)::int AS n FROM extra_slots WHERE user_id = ? AND until > ? GROUP BY entitlement', row.id, Date.now())) {
      if (ENT[r.entitlement]?.kind === 'room') { extra[r.entitlement] = r.n; gives[r.entitlement] += r.n }
    }
  }
  return { ...gives, extra }
}
export const can = async (row, feature) => !!(await entitlementsFor(row))[feature]

// ── Room: how much is used, and whether there's space for one more ──
const USED = {
  communities: ["SELECT COUNT(*)::int AS n FROM memberships m JOIN communities c ON c.id = m.community_id WHERE m.user_id = ? AND m.role = 'owner' AND (c.expires_at IS NULL OR c.expires_at > ?)", () => Date.now()],
  events: ['SELECT COUNT(*)::int AS n FROM events WHERE creator_id = ? AND date >= ?', () => new Date().toISOString().slice(0, 10)],
  jobs: ["SELECT COUNT(*)::int AS n FROM jobs WHERE poster_id = ? AND COALESCE(kind, 'job') <> 'service' AND status = 'open'"],
  services: ["SELECT COUNT(*)::int AS n FROM jobs WHERE poster_id = ? AND kind = 'service' AND status = 'open'"],
  businesses: ['SELECT COUNT(*)::int AS n FROM businesses WHERE owner_id = ?'],
  badges: ['SELECT COUNT(*)::int AS n FROM custom_badges WHERE owner_id = ?'],
}
const used = async (id, userId) => (await q.get(USED[id][0], userId, ...(USED[id][1] ? [USED[id][1]()] : []))).n
export const usageOf = async (userId) => Object.fromEntries(await Promise.all(Object.keys(USED).map(async (id) => [id, await used(id, userId)])))

// Is there room for one more? If not, says so (with what to do) and returns
// false. Only ever stops something new: going over a limit, because a plan
// ended or a founder lowered a number, never removes or hides anything.
export async function roomFor(req, res, id) {
  const { limitsOn } = await catalogue()
  const e = ENT[id]
  const row = req.userRow || await getUserById(req.userId)
  const most = limitsOn || e.always ? (await entitlementsFor(row))[id] : OPEN_ROOM[id] ?? Infinity
  if (await used(id, row.id) < most) return true
  const plan = await planOf(row)
  res.status(403).json({
    code: 'plan_limit', entitlement: id,
    error: most === 0 ? `Making ${e.many} is part of our paid plans. See Settings → Subscription & Plans.`
      : `You have all ${most} ${most === 1 ? e.one : e.many} your account allows${limitsOn ? ` on ${plan.name}` : ''}. ${e.free}${limitsOn ? ', or get more room in Settings → Subscription & Plans.' : ' first.'}`,
  })
  return false
}
export const needsRoom = (id) => async (req, res, next) => { if (await roomFor(req, res, id)) next() }

// Checks what a founder typed. Throws with a message to show.
export function cleanGives(input, was) {
  const out = { ...was }
  for (const e of ENTITLEMENTS) {
    if (!(e.id in (input || {}))) continue
    if (e.kind === 'feature') { out[e.id] = !!input[e.id]; continue }
    const n = Number(input[e.id])
    const [lo, hi] = [e.min ?? 0, e.max ?? 1000]
    if (!Number.isInteger(n) || n < lo || n > hi || String(input[e.id]).trim() === '') throw new Error(`${e.label}: enter a whole number from ${lo} to ${hi}.`)
    out[e.id] = n
  }
  return out
}
