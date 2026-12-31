// ── Plans, limits and single purchases ───────────────────────────────
// Three parts that don't depend on each other (Nuel, Dec 27, 7:31 PM):
//   1. Subscriptions: a plan is a set of tools and looks. Losing one only
//      switches those off.
//   2. Creation limits (ROOM): how many communities, events, jobs and so on
//      anyone can have. The same for everyone, whatever their plan.
//   3. Single purchases (BUYS): more room, or one tool, without a plan.
// Founders change all three in Admin → Prices & Plans, and can switch each
// one, and each thing in it, on or off. Nothing anywhere asks "is this person
// Pro?": it asks what they may do, with entitlementsFor(), roomFor() or can().
// Taking the money is in server/pricing.js.
//
//   room     how many you can have at once.
//   amount   a size or a length, not something that fills up.
//   feature  on or off. One with `addon` can also be bought on its own.
//   soon     not built yet: founders can plan it, members never see it.
import q, { getUserById } from './db.js'
import { batch, listsById } from './batch.js'
import { activePlan, planInfo, withAddons } from './plan-time.js'

export const ENTITLEMENTS = [
  { id: 'communities', kind: 'room', label: 'Communities you run', one: 'community', many: 'communities', slots: true, forever: true, free: 'Close one you no longer run' },
  { id: 'businesses', kind: 'room', label: 'Business pages', one: 'business page', many: 'business pages', slots: true, forever: true, free: 'Remove one' },
  { id: 'profiles', kind: 'room', label: 'Personal profiles', one: 'personal profile', many: 'personal profiles', slots: true, forever: true, free: 'Delete one' },
  { id: 'events', kind: 'room', label: 'Upcoming events you host', one: 'upcoming event', many: 'upcoming events', slots: true, free: 'Wait until one has passed' },
  { id: 'jobs', kind: 'room', label: 'Open job listings', one: 'open job listing', many: 'open job listings', slots: true, free: 'Close one' },
  { id: 'services', kind: 'room', label: 'Active services', one: 'active service', many: 'active services', slots: true, free: 'Pause one' },
  { id: 'badges', kind: 'room', label: 'Badges you make', one: 'badge of your own', many: 'badges of your own', free: 'Delete one', slots: true, always: true },
  { id: 'photos', group: 'tools', kind: 'amount', label: 'Photos on a post', unit: 'photos on a post', min: 1, max: 20 },
  { id: 'postDays', group: 'tools', kind: 'amount', label: 'Days a public post stays up', unit: 'days for a public post', min: 7, max: 3650 },
  { id: 'freePromos', group: 'tools', kind: 'amount', label: 'Free promoted listings each month', unit: 'free promoted listings a month', max: 30 },
  { id: 'promoDays', group: 'tools', kind: 'amount', label: 'Longest free promotion, in days', unit: 'days for each free promotion', max: 14 },
  { id: 'team', group: 'manage', kind: 'amount', label: 'People on each business’s team', unit: 'people on each business’s team', max: 100 },
  { id: 'cardStyles', group: 'look', kind: 'feature', label: 'Premium designs for your VOIDAJ digital card', addon: 'Digital card design', about: 'Pick the colour of your VOIDAJ digital card.' },
  { id: 'profileStyles', group: 'look', kind: 'feature', label: 'Premium profile themes', addon: 'Profile theme', about: 'Pick the colour at the top of your profile.' },
  { id: 'decor', group: 'look', kind: 'feature', label: 'A decorative badge beside your name', addon: 'Decorative badge', about: 'A little picture beside your name. It isn’t a verification.' },
  { id: 'eventInsights', group: 'manage', kind: 'feature', label: 'Event analytics: sign-ups by day, places, returning guests and ticket sales', addon: 'Event analytics', about: 'Sign-ups by day, where people are from, who came back and how tickets sold, for every event you host.' },
  { id: 'planBadge', group: 'look', kind: 'feature', label: 'A subscription badge beside your name' },
  { id: 'chatStyles', group: 'look', kind: 'feature', label: 'Chat backgrounds' },
  { id: 'renewPosts', group: 'tools', kind: 'feature', label: 'Keep Active: renew a post before it leaves the feed' },
  { id: 'attendees', group: 'manage', kind: 'feature', label: 'See who’s going to an event, for people who chose to be public' },
  { id: 'fewerAds', group: 'tools', kind: 'feature', label: 'Fewer adverts' },
  { id: 'insights', group: 'manage', kind: 'feature', label: 'Insights: how your posts, events, jobs and services are doing' },
  { id: 'businessInsights', group: 'manage', kind: 'feature', label: 'Business performance: views, enquiries and promotions for each listing' },
  { id: 'businessStyles', group: 'manage', kind: 'feature', label: 'Style your business page: pick its colour and pin a listing to the top' },
  { id: 'searchFilters', group: 'tools', kind: 'feature', label: 'Advanced search filters' },
  { id: 'scheduled', group: 'tools', kind: 'feature', label: 'Scheduled publishing' },
  { id: 'drafts', group: 'tools', kind: 'feature', label: 'Saved drafts' },
  { id: 'noticeFilters', group: 'tools', kind: 'feature', label: 'Advanced notification filters' },
  { id: 'communityTools', group: 'manage', kind: 'feature', soon: true, label: 'Community management tools' },
  { id: 'eventTools', group: 'manage', kind: 'feature', soon: true, label: 'Event management tools' },
]
export const GROUPS = [['look', 'Personalisation and identity'], ['tools', 'Productivity and convenience'], ['manage', 'Management and insights']]
const ENT = Object.fromEntries(ENTITLEMENTS.map((e) => [e.id, e]))

const NONE = { freePromos: 0, promoDays: 0, team: 0, cardStyles: false, profileStyles: false, decor: false, planBadge: false, eventInsights: false, chatStyles: false, renewPosts: false, attendees: false, fewerAds: false, insights: false, businessInsights: false, businessStyles: false, searchFilters: false, scheduled: false, drafts: false, noticeFilters: false }
const PRO = { cardStyles: true, profileStyles: true, decor: true, planBadge: true, eventInsights: true, chatStyles: true, renewPosts: true, attendees: true, fewerAds: true, insights: true, searchFilters: true, scheduled: true, drafts: true, noticeFilters: true }
export const DEFAULTS = [
  { id: 'basic', name: 'Basic', rank: 0, onSale: true, blurb: 'Everything you need to take part.',
    gives: { photos: 5, postDays: 90, ...NONE } },
  { id: 'pro', name: 'Pro', rank: 10, onSale: true, blurb: 'More ways to make VOIDAJ yours.',
    gives: { photos: 10, postDays: 365, ...NONE, ...PRO, freePromos: 1, promoDays: 3 } },
  // The id is from when it was called Business Pro; people have paid for it.
  { id: 'business', name: 'Prime', rank: 20, onSale: true, blurb: 'Everything in Pro, with tools for running things. For anyone, not only businesses.',
    gives: { photos: 10, postDays: 365, ...NONE, ...PRO, freePromos: 3, promoDays: 3, team: 5, businessInsights: true, businessStyles: true } },
]
// Everyone's room: what they start with, the most they can reach by buying
// more, and how many new ones they can make in so many days (deleting one
// doesn't give the turn back). `base` is from Nuel's picture of Dec 27.
export const ROOM = {
  communities: { base: 2, max: 10, per: 1, days: 7 }, businesses: { base: 1, max: 5, per: 1, days: 7 }, profiles: { base: 2, max: 5, per: 1, days: 7 },
  events: { base: 3, max: 20, per: 3, days: 1 }, jobs: { base: 3, max: 25, per: 5, days: 1 }, services: { base: 3, max: 25, per: 5, days: 1 },
  badges: { base: 1, max: 10, per: 3, days: 1 },
}
// What can be bought on its own. `days` is how long it lasts (0 is for
// good), `qty` how many one purchase adds, and `again` when it can be bought
// again: any time, only once the last one has ended, or never.
export const BUY_DAYS = [7, 30, 90, 180, 365, 0]
export const BUY_AGAIN = ['any', 'ended', 'once']
export const BUYS = [
  ...ENTITLEMENTS.filter((e) => e.slots).map((e) => ({ id: `slot_${e.id}`, kind: 'slot', of: e.id, name: `One more ${e.one}`, days: e.forever || e.id === 'badges' ? 0 : 30, qty: 1 })),
  ...ENTITLEMENTS.filter((e) => e.addon).map((e) => ({ id: `addon_${e.id}`, kind: 'addon', of: e.id, name: e.addon, days: 30 })),
  { id: 'bump_job', kind: 'bump', of: 'job', name: 'Bump up a job', days: 30 },
  { id: 'bump_service', kind: 'bump', of: 'service', name: 'Bump up a service', days: 30 },
].map((b) => ({ on: true, again: 'any', ...b }))
// The looks a digital card, profile or business page can have ('' is the
// usual one). The colours are in src/looks.js.
export const LOOKS = ['emerald', 'ocean', 'sunset', 'rose', 'gold', 'graphite']
// Decorative badges; the pictures are in src/decor.js.
export const DECOR = ['fire', 'sparkles', 'heart', 'flower', 'rocket', 'music', 'art', 'football', 'earth', 'palm']
const remember = (plans) => { for (const p of plans) planInfo[p.id] = { name: p.name, gives: p.gives } }
remember(DEFAULTS)
// Before limits are switched on, everyone keeps the room they had.
const OPEN_ROOM = { businesses: 5, profiles: 2 }

// Kept for a few seconds: this is asked on most requests.
let cache = null
let asking = null // people who ask while it's being read share the answer
export const forgetPlans = () => { cache = null; asking = null }
export async function catalogue() {
  if (cache && cache.at > Date.now() - 10_000) return cache
  if (!asking) {
    const mine = readCatalogue().finally(() => { if (asking === mine) asking = null })
    asking = mine
  }
  return asking
}
async function readCatalogue() {
  const rows = await q.all('SELECT * FROM plan_settings')
  const saved = Object.fromEntries(rows.map((r) => [r.id, r]))
  const read = (r) => { try { return JSON.parse(r.gives || '{}') } catch { return {} } }
  const made = rows.filter((r) => !r.id.startsWith('_') && !DEFAULTS.some((d) => d.id === r.id))
    .map((r) => ({ id: r.id, gives: DEFAULTS[0].gives, name: r.id, rank: 5, onSale: false, blurb: '' }))
  const plans = [...DEFAULTS, ...made].map((d) => {
    const r = saved[d.id]
    return r ? { ...d, name: r.name || d.name, blurb: r.blurb ?? d.blurb, rank: d.id === 'basic' ? 0 : Number(r.rank), onSale: d.id === 'basic' || !!r.on_sale, gives: { ...d.gives, ...read(r) } } : d
  }).sort((a, b) => a.rank - b.rank)
  const kept = saved._room ? read(saved._room) : {}
  const room = Object.fromEntries(Object.entries(ROOM).map(([id, d]) => [id, { ...d, ...kept[id] }]))
  const set = saved._buys ? read(saved._buys) : {}
  const buys = BUYS.map((b) => ({ ...b, ...set[b.id] }))
  cache = { at: Date.now(), plans, room, buys, limitsOn: !!saved._limits?.on_sale, plansOn: saved._plans ? !!saved._plans.on_sale : true, buysOn: saved._buys ? !!saved._buys.on_sale : true, hostPaysShare: saved._ticket_share ? !!saved._ticket_share.on_sale : true }
  remember(plans)
  return cache
}
export async function planOf(row) {
  const { plan } = activePlan(row)
  const { plans } = await catalogue()
  return plans.find((p) => p.id === (plan || 'basic')) || plans[0]
}

const slotsOf = batch(async (ids) => listsById(ids, await q.all('SELECT user_id, entitlement, SUM(amount)::int AS n FROM extra_slots WHERE user_id = ANY(?) AND until > ? GROUP BY user_id, entitlement', ids, Date.now()), 'user_id'))

// What this person has: their plan's tools, the room everyone has, and
// whatever they've bought.
export async function entitlementsFor(row) {
  const { room } = await catalogue()
  const gives = { ...withAddons(row, (await planOf(row)).gives), ...Object.fromEntries(Object.entries(room).map(([id, x]) => [id, x.base])) }
  const extra = {}
  if (row?.id) {
    for (const r of await slotsOf(row.id)) {
      const x = room[r.entitlement]
      if (!x) continue
      extra[r.entitlement] = r.n
      gives[r.entitlement] = Math.max(x.base, Math.min(x.base + r.n, x.max))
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
  // The main profile counts as one.
  profiles: ['SELECT COUNT(*)::int + 1 AS n FROM voices WHERE user_id = ?'],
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
  res.status(403).json({
    code: 'plan_limit', entitlement: id,
    error: most === 0 ? `Nobody can make ${e.many} right now.`
      : `You have all ${most} ${most === 1 ? e.one : e.many} your account allows. ${e.free}${limitsOn ? ', or add more room in Settings → Subscription & Plans.' : ' first.'}`,
  })
  return false
}
// The same question for someone being given one (server/handover.js): null
// when there's room, otherwise what to say.
export async function spaceFor(row, id) {
  const { limitsOn } = await catalogue()
  const e = ENT[id]
  const most = limitsOn || e.always ? (await entitlementsFor(row))[id] : OPEN_ROOM[id] ?? Infinity
  return await used(id, row.id) < most ? null : `You have all ${most} ${most === 1 ? e.one : e.many} your account allows, so there’s no room for this one yet.`
}
// How often: "1 every 7 days". Each one made is noted, so deleting it
// doesn't give another turn.
const madeKey = (id, userId) => `made:${id}:${userId}`
const every = (days) => (days === 1 ? 'a day' : `every ${days} days`)
async function paceFor(req, res, id) {
  const { limitsOn, room } = await catalogue()
  const pace = room[id]
  if (!limitsOn || !pace) return true
  const hits = await q.all('SELECT at FROM rate_hits WHERE key = ? AND at > ? ORDER BY at DESC LIMIT ?', madeKey(id, req.userId), Date.now() - pace.days * 86400000, pace.per)
  if (hits.length < pace.per) return true
  const next = Number(hits.at(-1).at) + pace.days * 86400000
  const e = ENT[id]
  res.status(429).json({ code: 'pace_limit', entitlement: id, next,
    error: `You can make ${pace.per} new ${pace.per === 1 ? e.one : e.many} ${every(pace.days)}. You can make your next one ${pace.days === 1 ? 'tomorrow' : `on ${new Date(next).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`}.` })
  return false
}
export const needsRoom = (id) => async (req, res, next) => {
  if (!(await roomFor(req, res, id)) || !(ROOM[id] ? await paceFor(req, res, id) : true)) return
  if (ROOM[id]) {
    const send = res.json.bind(res)
    res.json = (body) => {
      if (res.statusCode >= 400) return send(body)
      q.run('INSERT INTO rate_hits (key, at) VALUES (?, ?)', madeKey(id, req.userId), Date.now()).catch(() => {}).finally(() => send(body))
      return res
    }
  }
  next()
}

// Checks what a founder typed. Throws with a message to show.
export function cleanGives(input, was) {
  const out = { ...was }
  for (const e of ENTITLEMENTS) {
    if (e.kind === 'room' || !(e.id in (input || {}))) continue
    if (e.kind === 'feature') { out[e.id] = !!input[e.id]; continue }
    const n = Number(input[e.id])
    const [lo, hi] = [e.min ?? 0, e.max ?? 1000]
    if (!Number.isInteger(n) || n < lo || n > hi || String(input[e.id]).trim() === '') throw new Error(`${e.label}: enter a whole number from ${lo} to ${hi}.`)
    out[e.id] = n
  }
  return out
}
// The same for everyone's room, and how often.
export function cleanRoom(input, was) {
  const out = structuredClone(was)
  for (const id of Object.keys(ROOM)) {
    for (const [k, hi, what, lo = 1] of [['base', 1000, 'everyone gets', 0], ['max', 1000, 'the most with extras'], ['per', 1000, 'how many new ones'], ['days', 60, 'every how many days']]) {
      if (input?.[id]?.[k] === undefined) continue
      const n = Number(input[id][k])
      if (!Number.isInteger(n) || n < lo || n > hi || String(input[id][k]).trim() === '') throw new Error(`${ENT[id].label}, ${what}: enter a whole number from ${lo} to ${hi}.`)
      out[id][k] = n
    }
    if (out[id].max < out[id].base) throw new Error(`${ENT[id].label}: the most with extras can’t be less than what everyone gets.`)
  }
  return out
}
// And for what's sold on its own. Keeps only what a founder can change.
export function cleanBuys(input, was) {
  return Object.fromEntries(was.map((b) => {
    const x = input?.[b.id] || {}
    const days = Number(x.days ?? b.days)
    const again = x.again ?? b.again
    const qty = b.kind === 'slot' ? Number(x.qty ?? b.qty) : undefined
    // Bumping something up for good would leave no top to bump others to.
    if (!BUY_DAYS.includes(days) || (b.kind === 'bump' && !days)) throw new Error(`${b.name}: pick how long it lasts.`)
    if (!BUY_AGAIN.includes(again)) throw new Error(`${b.name}: pick when it can be bought again.`)
    if (b.kind === 'slot' && (!Number.isInteger(qty) || qty < 1 || qty > 100 || String(x.qty ?? b.qty).trim() === '')) throw new Error(`${b.name}: how many it adds is a whole number from 1 to 100.`)
    return [b.id, { on: !!(x.on ?? b.on), days, again, ...(b.kind === 'slot' ? { qty } : {}) }]
  }))
}
