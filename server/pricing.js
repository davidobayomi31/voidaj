// ── Prices, plans and what VOIDAJ sells (Dec 24) ─────────────────────
// Nuel, Dec 23: "a spot where I input payment prices for certain things and
// how the whole subscription and advert function … especially people
// selecting their duration period".
//
// Prices live in the `prices` table and are typed in by a founder under
// Admin → Prices & Plans. Nothing can be sold until two things are true:
// payments are switched on (PAYSTACK_SECRET_KEY) and that item has a price.
// Until then plans aren't offered, and adverts and promoted listings stay
// free, exactly as before.
//
// What each plan gives is in server/plans.js. A plan, or extra room, is
// paid for a month or a year at a time and simply ends; the card
// isn't kept and nobody is charged again without asking. Paying never makes
// anyone "verified": a plan adds a Pro or Business Pro badge, a different mark.
import crypto from 'crypto'
import q, { getUserById, transaction, selfUser } from './db.js'
import { requireAuth } from './auth.js'
import { baseUrl } from './social.js'
import * as guard from './guard.js'
import { noticeEmail } from './email-templates.js'
import { ENTITLEMENTS, catalogue, entitlementsFor, planOf, usageOf, cleanGives, forgetPlans } from './plans.js'
import { activeAddons, activePlan, addPlanTime } from './plan-time.js'
import { paymentsReady, parseAmount, paystackFee, money, paystack, onSettle, onCron } from './payments.js'

const now = () => Date.now()
const DAY = 86400000
const uid = (p) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra })

export const AD_DAYS = [7, 14, 30]
export const AD_REACH = [
  { id: 'city', label: 'One city' }, { id: 'region', label: 'One state' },
  { id: 'country', label: 'One country' }, { id: 'universal', label: 'Everywhere' },
]
export const PROMO_DAYS = [3, 7, 14]
// Bumping up a job or service (Nuel, Dec 24: "Renew a job listing for 30
// days… Bumping up"): it goes above the others, and stays there this long.
const BUMP_DAYS = 30
const PERIODS = { month: 30, year: 365 }

// Every price a founder can set. `percent` ones are a share, not naira.
// Plans come from the catalogue, so one a founder adds gets its own prices.
const SLOTS = ENTITLEMENTS.filter((e) => e.slots)
// Features sold on their own, a month at a time (Nuel, Dec 24).
const ADDONS = ENTITLEMENTS.filter((e) => e.addon)
const priceItems = async () => [
  ...(await catalogue()).plans.filter((p) => p.id !== 'basic').flatMap((p) => [
    { id: `plan_${p.id}_month`, group: 'plans', label: `${p.name}, one month` },
    { id: `plan_${p.id}_year`, group: 'plans', label: `${p.name}, one year` },
  ]),
  ...SLOTS.flatMap((e) => [
    { id: `slot_${e.id}_month`, group: 'slots', label: `One more ${e.one}, one month` },
    { id: `slot_${e.id}_year`, group: 'slots', label: `One more ${e.one}, one year` },
  ]),
  ...ADDONS.map((e) => ({ id: `addon_${e.id}_month`, group: 'addons', label: `${e.addon}, one month` })),
  ...AD_REACH.flatMap((r) => AD_DAYS.map((d) => ({ id: `ad_${r.id}_${d}`, group: 'ads', label: `${r.label}, ${d} days` }))),
  ...PROMO_DAYS.map((d) => ({ id: `promo_${d}`, group: 'promotions', label: `Promoted listing, ${d} days` })),
  { id: 'bump_job', group: 'bumps', label: `Bump up a job, ${BUMP_DAYS} days` },
  { id: 'bump_service', group: 'bumps', label: `Bump up a service, ${BUMP_DAYS} days` },
  { id: 'ticket_percent', group: 'tickets', label: 'Standard', percent: true },
  { id: 'ticket_percent_managed', group: 'tickets', label: 'When VOIDAJ helps run the event', percent: true },
]
// What Nuel asked for on Dec 24. Shown beside an empty box for a founder to
// use; nothing is on sale, and no commission is taken, until one is saved.
const SUGGESTED = { plan_pro_month: '1,500', plan_business_month: '5,000', slot_businesses_month: '1,000', addon_cardStyles_month: '500', addon_profileStyles_month: '500', addon_decor_month: '300', addon_eventInsights_month: '500', bump_job: '200', bump_service: '200', ticket_percent: '7', ticket_percent_managed: '7' }
const itemsById = async () => Object.fromEntries((await priceItems()).map((i) => [i.id, i]))

export async function allPrices() {
  const rows = await q.all('SELECT id, amount FROM prices')
  const ITEM = await itemsById()
  return Object.fromEntries(rows.filter((r) => ITEM[r.id]).map((r) => [r.id, Number(r.amount)]))
}
// What something costs right now in kobo, or null when it can't be charged for.
export async function priceOf(id) {
  if (!paymentsReady()) return null
  const row = await q.get('SELECT amount FROM prices WHERE id = ?', id)
  return row && Number(row.amount) > 0 ? Number(row.amount) : null
}
// VOIDAJ's share of an event's paid tickets, in hundredths of a percent: a
// rate set for that event, then one for its organiser, then the standard one.
export async function ticketRate(ev) {
  const [rows, prices, { hostPaysShare }] = await Promise.all([
    q.all("SELECT * FROM ticket_rates WHERE (scope = 'event' AND ref_id = ?) OR (scope = 'host' AND ref_id = ?)", ev.id, ev.creator_id || ''),
    allPrices(), catalogue(),
  ])
  const own = rows.find((r) => r.scope === 'event') || rows[0]
  const standard = prices.ticket_percent ?? 0
  const percent = !own ? standard : own.kind === 'managed' ? prices.ticket_percent_managed ?? standard : Number(own.percent)
  return { percent, from: hostPaysShare ? 'host' : 'buyer' }
}
export async function ticketShare(subtotal, ev) {
  const { percent, from } = await ticketRate(ev)
  return { share: Math.round((subtotal * percent) / 10000), from }
}

// ── Buying ───────────────────────────────────────────────────────────
// One row per checkout. What the purchase is for happens in `fulfil`, in the
// same transaction that marks it paid, so it can't be paid and not given, or
// given twice when Paystack repeats itself.
const FULFIL = {}
const AFTER = {}
export function sells(kind, { fulfil, after }) { FULFIL[kind] = fulfil; if (after) AFTER[kind] = after }

export async function checkout(req, { kind, itemId = '', payeeId = null, amount, fee = 0, share = 0, meta = {}, back, subaccount, label, runner }) {
  if (!req.userRow.email) throw Object.assign(new Error('Add an email address to your account first.'), { status: 400 })
  const id = uid('buy')
  const reference = uid('vjb')
  await (runner || q).run(`INSERT INTO purchases (id, reference, user_id, payee_id, kind, item_id, amount, fee, share, currency, status, label, meta, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NGN', 'pending', ?, ?, ?)`, id, reference, req.userId, payeeId, kind, itemId, amount, fee, share, String(label || '').slice(0, 160), JSON.stringify(meta), now())
  return { id, start: async () => {
    try {
      const d = await paystack('/transaction/initialize', {
        method: 'POST',
        body: {
          email: req.userRow.email, amount: amount + fee + share, currency: 'NGN', reference,
          // A ticket's price goes straight to the host's bank; VOIDAJ keeps
          // only the card fee and its share.
          ...(subaccount ? { subaccount, transaction_charge: fee + share, bearer: 'account' } : {}),
          callback_url: `${baseUrl(req)}${back}${back.includes('?') ? '&' : '?'}paystack=${kind}`,
          metadata: { purpose: kind, purchaseId: id, itemId },
        },
      })
      return { url: d.authorization_url, total: amount + fee + share }
    } catch (e) {
      await q.run("UPDATE purchases SET status = 'failed' WHERE id = ? AND status = 'pending'", id)
      throw Object.assign(new Error(e.message), { status: 502 })
    }
  } }
}

const REVENUE = { plan: 'subscriptions', slot: 'subscriptions', addon: 'subscriptions', ad: 'advertising', promotion: 'promotions', bump: 'promotions', ticket: 'other_revenue' }
async function settlePurchase(reference, data) {
  const p = await q.get('SELECT * FROM purchases WHERE reference = ?', reference)
  if (!p) return null
  const total = Number(p.amount) + Number(p.fee) + Number(p.share)
  const base = { kind: p.kind, userId: p.user_id, itemId: p.item_id }
  if (p.status === 'paid') return { ...base, ok: true }
  if (data?.status !== 'success' || Number(data.amount) !== total || String(data.currency || 'NGN').toUpperCase() !== p.currency) return { ...base, ok: false }
  const meta = JSON.parse(p.meta || '{}')
  const first = await transaction(async (t) => {
    const r = await t.run("UPDATE purchases SET status = 'paid', paid_at = ? WHERE id = ? AND status <> 'paid'", now(), p.id)
    if (!r.changes) return false
    await FULFIL[p.kind](t, p, meta)
    // The founders' books: what VOIDAJ earned and what Paystack took. A
    // ticket's price is the host's money, so only VOIDAJ's share counts.
    const earned = p.kind === 'ticket' ? Number(p.share) : Number(p.amount)
    const today = new Date().toISOString().slice(0, 10)
    const add = (id, kind, category, amount, note) => t.run(`INSERT INTO finance_entries (id, kind, category, amount, currency, occurred_on, settled, note, created_by, created_at)
      VALUES (?, ?, ?, ?, 'NGN', ?, 1, ?, NULL, ?) ON CONFLICT (id) DO NOTHING`, id, kind, category, amount, today, note, now())
    if (earned > 0) await add(`fin-${p.id}`, 'revenue', REVENUE[p.kind], earned, `${p.label} (automatic, ${p.reference})`)
    if (earned > 0 && p.kind !== 'ticket') await add(`fee-${p.id}`, 'expense', 'payment_fees', Number(data.fees) > 0 ? Number(data.fees) : paystackFee(total), `Paystack fee, ${p.reference}`)
    return true
  })
  if (first) {
    const buyer = await getUserById(p.user_id)
    if (buyer?.email) {
      const mail = noticeEmail({ subject: `Receipt: ${money(total)} for ${p.label}`, name: buyer.name, heading: 'Payment received',
        paragraphs: [`You paid ${money(total)} for ${p.label}.`], callout: { label: 'Reference', text: p.reference } })
      guard.sendMail(buyer.email, mail.subject, mail.text, mail.html).catch(() => {})
    }
    await AFTER[p.kind]?.(p, meta)
  }
  return { ...base, ok: true }
}
onSettle({
  owner: async (reference) => (await q.get('SELECT user_id FROM purchases WHERE reference = ?', reference))?.user_id,
  settle: settlePurchase,
})

// ── Plans ────────────────────────────────────────────────────────────
sells('plan', {
  fulfil: async (t, p, meta) => {
    const row = await t.get('SELECT plan, plan_until, plan_queue FROM users WHERE id = ? FOR UPDATE', p.user_id)
    const { plans } = await catalogue()
    // More of the same is added to the end, a higher plan starts now and a
    // lower one waits its turn (server/plan-time.js).
    const next = addPlanTime(row, meta.plan, PERIODS[meta.period] * DAY, (id) => plans.find((x) => x.id === id)?.rank ?? 0, now())
    await t.run('UPDATE users SET plan = ?, plan_until = ?, plan_queue = ?, plan_noticed = 0, plan_cancelled = 0 WHERE id = ?', next.plan, next.until, JSON.stringify(next.queue), p.user_id)
  },
})
sells('slot', {
  fulfil: (t, p, meta) => t.run('INSERT INTO extra_slots (id, user_id, entitlement, amount, until, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    p.id, p.user_id, meta.entitlement, meta.quantity, now() + PERIODS[meta.period] * DAY, now()),
})
sells('addon', {
  fulfil: async (t, p, meta) => {
    const row = await t.get('SELECT addons FROM users WHERE id = ? FOR UPDATE', p.user_id)
    const has = activeAddons(row, now())
    await t.run('UPDATE users SET addons = ? WHERE id = ?', JSON.stringify({ ...has, [meta.addon]: Math.max(now(), Number(has[meta.addon]) || 0) + PERIODS.month * DAY }), p.user_id)
  },
})
// Bumping again before it runs out moves it back to the top and adds the days.
sells('bump', {
  fulfil: (t, p) => t.run('UPDATE jobs SET bumped_at = ?, bumped_until = GREATEST(COALESCE(bumped_until, 0), ?) + ? WHERE id = ?', now(), now(), BUMP_DAYS * DAY, p.item_id),
})
onCron(async () => {
  // Someone whose plan ended with another waiting: move them onto it.
  for (const u of await q.all("SELECT id, plan, plan_until, plan_queue FROM users WHERE plan_until <= ? AND COALESCE(plan_queue, '[]') <> '[]' LIMIT 200", now())) {
    const a = activePlan(u)
    await q.run('UPDATE users SET plan = ?, plan_until = ?, plan_queue = ?, plan_noticed = 0 WHERE id = ? AND plan_until = ?', a.plan || u.plan, a.until || u.plan_until, JSON.stringify(a.queue), u.id, u.plan_until)
  }
  const { plans } = await catalogue()
  const rows = await q.all(`SELECT id, name, email, plan, plan_until FROM users WHERE plan_until IS NOT NULL AND plan_until > ? AND plan_until < ? AND COALESCE(plan_noticed, 0) = 0 AND COALESCE(plan_cancelled, 0) = 0 AND COALESCE(plan_queue, '[]') = '[]' AND deleted_at IS NULL LIMIT 100`, now(), now() + 3 * DAY)
  for (const u of rows) {
    const { changes } = await q.run('UPDATE users SET plan_noticed = 1 WHERE id = ? AND COALESCE(plan_noticed, 0) = 0', u.id)
    if (!changes || !u.email) continue
    const mail = noticeEmail({ subject: 'Your VOIDAJ plan ends in 3 days', name: u.name, heading: 'Your plan is ending',
      paragraphs: [`Your ${plans.find((p) => p.id === u.plan)?.name || ''} plan ends on ${new Date(Number(u.plan_until)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. You won’t be charged again unless you choose to renew it, in Settings → Subscription & Plans.`] })
    guard.sendMail(u.email, mail.subject, mail.text, mail.html).catch(() => {})
  }
  // Checkouts nobody finished.
  await q.run("UPDATE purchases SET status = 'expired' WHERE status = 'pending' AND created_at < ?", now() - 7 * DAY)
})

export function pricingRoutes(app, { requireAdmin, isFounder, audit }) {
  // What people see: plans with a price, and what an advert or a promoted
  // listing costs. An item with no price is left out (it's free for now).
  app.get('/api/prices', async (_req, res) => {
    const on = paymentsReady()
    const all = on ? await allPrices() : {}
    const paid = Object.fromEntries(Object.entries(all).filter(([, v]) => v > 0))
    const { plans, limitsOn } = await catalogue()
    res.json({
      enabled: on, prices: paid, adDays: AD_DAYS, adReach: AD_REACH, promoDays: PROMO_DAYS,
      // Every plan side by side, the free one included, and extra room.
      limitsOn,
      entitlements: ENTITLEMENTS.map(({ id, kind, label, one, many, unit, always }) => ({ id, kind, label, one, many, unit, always: !!always })),
      compare: plans.map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, rank: p.rank, gives: p.gives, month: paid[`plan_${p.id}_month`] || null, year: paid[`plan_${p.id}_year`] || null }))
        .filter((p) => p.id === 'basic' || plans.find((x) => x.id === p.id).onSale),
      // Only sold while limits are on: until then there's nothing to add to.
      slots: !limitsOn ? [] : SLOTS.map((e) => ({ id: e.id, label: e.label, one: e.one, month: paid[`slot_${e.id}_month`] || null, year: paid[`slot_${e.id}_year`] || null })).filter((e) => e.month || e.year),
      addons: ADDONS.filter((e) => paid[`addon_${e.id}_month`]).map((e) => ({ id: e.id, name: e.addon, about: e.about, month: paid[`addon_${e.id}_month`] })),
      plans: plans.filter((p) => p.id !== 'basic' && p.onSale).map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, month: paid[`plan_${p.id}_month`] || null, year: paid[`plan_${p.id}_year`] || null }))
        .filter((p) => p.month || p.year),
    })
  })

  app.post('/api/plans/checkout', requireAuth, async (req, res) => {
    const plan = (await catalogue()).plans.find((p) => p.id === req.body?.plan && p.id !== 'basic' && p.onSale)
    const period = PERIODS[req.body?.period] ? req.body.period : null
    if (!plan || !period) return err(res, 400, 'Pick a plan, and a month or a year.')
    const amount = await priceOf(`plan_${plan.id}_${period}`)
    if (!amount) return err(res, 503, 'That plan isn’t on sale yet.')
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const c = await checkout(req, { kind: 'plan', itemId: plan.id, amount, meta: { plan: plan.id, period }, back: '/settings/plan', label: `VOIDAJ ${plan.name}, one ${period}` })
      res.json(await c.start())
    } catch (e) { err(res, e.status || 500, e.message) }
  })
  // Extra room without changing plan (Nuel, Dec 24: "Additional purchases").
  app.post('/api/slots/checkout', requireAuth, async (req, res) => {
    const e = SLOTS.find((x) => x.id === req.body?.entitlement)
    const period = PERIODS[req.body?.period] ? req.body.period : null
    const quantity = Number(req.body?.quantity ?? 1)
    if (!e || !period || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) return err(res, 400, 'Pick what you need more of, how many (up to 20), and a month or a year.')
    const each = await priceOf(`slot_${e.id}_${period}`)
    if (!each || !(await catalogue()).limitsOn) return err(res, 503, 'That isn’t on sale yet.')
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const c = await checkout(req, { kind: 'slot', itemId: e.id, amount: each * quantity, meta: { entitlement: e.id, period, quantity }, back: '/settings/plan', label: `${quantity} more ${quantity === 1 ? e.one : e.many}, one ${period}` })
      res.json(await c.start())
    } catch (x) { err(res, x.status || 500, x.message) }
  })
  app.post('/api/addons/checkout', requireAuth, async (req, res) => {
    const e = ADDONS.find((x) => x.id === req.body?.addon)
    if (!e) return err(res, 400, 'Pick one of the extras.')
    const amount = await priceOf(`addon_${e.id}_month`)
    if (!amount) return err(res, 503, 'That isn’t on sale yet.')
    const plan = await planOf(req.userRow)
    if (plan.gives[e.id]) return err(res, 409, `You already have this with ${plan.name}.`)
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const c = await checkout(req, { kind: 'addon', itemId: e.id, amount, meta: { addon: e.id }, back: '/settings/plan', label: `${e.addon}, one month` })
      res.json(await c.start())
    } catch (x) { err(res, x.status || 500, x.message) }
  })
  app.post('/api/jobs/:id/bump', requireAuth, async (req, res) => {
    const job = await q.get('SELECT id, title, kind, status, poster_id FROM jobs WHERE id = ?', String(req.params.id).slice(0, 80))
    if (!job || job.poster_id !== req.userId) return err(res, 404, 'Listing not found.')
    if (job.status !== 'open') return err(res, 400, 'Only an open listing can be bumped up.')
    const kind = job.kind === 'service' ? 'service' : 'job'
    const amount = await priceOf(`bump_${kind}`)
    if (!amount) return err(res, 503, 'That isn’t on sale yet.')
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const back = kind === 'service' ? `/services?view=mine&s=${encodeURIComponent(job.id)}` : `/jobs?job=${encodeURIComponent(job.id)}`
      const c = await checkout(req, { kind: 'bump', itemId: job.id, amount, back, label: `Bumping up “${job.title}”, ${BUMP_DAYS} days` })
      res.json(await c.start())
    } catch (e) { err(res, e.status || 500, e.message) }
  })
  // Nothing renews by itself, so cancelling keeps the time already paid for
  // and stops the reminder to renew.
  app.post('/api/plans/cancel', requireAuth, async (req, res) => {
    if (!activePlan(req.userRow).plan) return err(res, 400, 'You’re on the free plan.')
    await q.run('UPDATE users SET plan_cancelled = ? WHERE id = ?', req.body?.cancelled === false ? 0 : 1, req.userId)
    res.json({ ok: true })
  })
  app.get('/api/me/plan', requireAuth, async (req, res) => {
    const u = await selfUser(await getUserById(req.userId))
    const rows = await q.all("SELECT label, amount, fee, share, paid_at, reference FROM purchases WHERE user_id = ? AND status = 'paid' ORDER BY paid_at DESC LIMIT 50", req.userId)
    const row = await getUserById(req.userId)
    const { plans, limitsOn } = await catalogue()
    const a = activePlan(row)
    const name = (id) => plans.find((p) => p.id === id)?.name || id
    const { extra, ...allowances } = await entitlementsFor(row)
    const lastPlan = await q.get("SELECT meta FROM purchases WHERE user_id = ? AND kind = 'plan' AND status = 'paid' AND item_id = ? ORDER BY paid_at DESC LIMIT 1", req.userId, a.plan || '')
    let from = a.until
    res.json({
      name: name(a.plan || 'basic'), cancelled: !!a.plan && !!row.plan_cancelled, limitsOn, allowances, extra, usage: await usageOf(req.userId),
      period: a.plan && lastPlan ? JSON.parse(lastPlan.meta || '{}').period || null : null,
      next: a.queue.map((x) => { const start = from; from += x.ms; return { plan: x.plan, name: name(x.plan), from: start, until: from } }),
      slots: (await q.all('SELECT entitlement, amount, until FROM extra_slots WHERE user_id = ? AND until > ? ORDER BY until', req.userId, now())).map((s) => ({ id: s.entitlement, amount: s.amount, until: Number(s.until) })),
      addons: Object.fromEntries(Object.entries(activeAddons(row)).map(([id, until]) => [id, Number(until)])), planHas: (await planOf(row)).gives,
      plan: u.plan, planUntil: u.planUntil, user: u, purchases: rows.map((r) => ({ label: r.label, total: Number(r.amount) + Number(r.fee) + Number(r.share), paidAt: Number(r.paid_at), reference: r.reference })) })
  })

  // ── Admin → Prices & Plans ──
  const ticketRates = async () => (await q.all(`SELECT r.*, e.title AS event_title, u.name AS host_name, u.handle AS host_handle FROM ticket_rates r
    LEFT JOIN events e ON r.scope = 'event' AND e.id = r.ref_id LEFT JOIN users u ON r.scope = 'host' AND u.id = r.ref_id ORDER BY r.created_at DESC`))
    .map((r) => ({ scope: r.scope, ref: r.ref_id, kind: r.kind, percent: r.percent, note: r.note || '', name: r.scope === 'event' ? r.event_title || 'Deleted event' : r.host_name || 'Former member', handle: r.host_handle || '' }))
  const view = async (req) => ({
    founder: isFounder(req.userRow), enabled: paymentsReady(), items: (await priceItems()).map((i) => ({ ...i, suggest: SUGGESTED[i.id] || null })), ticketRates: await ticketRates(), hostPaysShare: (await catalogue()).hostPaysShare, prices: await allPrices(), plans: (await catalogue()).plans, limitsOn: (await catalogue()).limitsOn, entitlements: ENTITLEMENTS, adDays: AD_DAYS, adReach: AD_REACH,
    subscribers: Object.fromEntries((await q.all('SELECT plan, COUNT(*)::int AS n FROM users WHERE plan_until > ? AND deleted_at IS NULL GROUP BY plan', now())).map((r) => [r.plan, r.n])),
  })
  app.get('/api/admin/prices', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  // { prices: { ad_city_7: '5,000', plan_pro_month: '' } }: '' takes a price off.
  app.put('/api/admin/prices', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change prices.')
    const input = req.body?.prices && typeof req.body.prices === 'object' ? req.body.prices : {}
    const changes = []
    const ITEM = await itemsById()
    for (const [id, raw] of Object.entries(input)) {
      const item = ITEM[id]
      if (!item) continue
      const text = String(raw ?? '').trim()
      if (!text) { changes.push([id, null]); continue }
      let amount
      if (item.percent) {
        const n = Number(text.replace('%', ''))
        if (!Number.isFinite(n) || n < 0 || n > 30) return err(res, 400, `${item.label}: enter a percentage from 0 to 30.`)
        amount = Math.round(n * 100)
      } else {
        amount = parseAmount(text)
        if (amount === null) return err(res, 400, `${item.label}: enter an amount like 5,000. The least is ₦100.`)
      }
      changes.push([id, amount])
    }
    if (!changes.length) return err(res, 400, 'Nothing to change.')
    await transaction(async (t) => {
      for (const [id, amount] of changes) {
        if (amount === null) await t.run('DELETE FROM prices WHERE id = ?', id)
        else await t.run(`INSERT INTO prices (id, amount, updated_by, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`, id, amount, req.userId, now())
      }
    })
    await audit(q, req, 'prices.changed', changes.map(([id, a]) => `${id} ${a === null ? 'removed' : ITEM[id].percent ? `${a / 100}%` : money(a)}`).join(', ').slice(0, 480))
    res.json(await view(req))
  })

  // A different ticket commission for one organiser or one event (Nuel, Dec
  // 24: "negotiated commission rates for approved high-volume organisers and
  // special events"). `who` is a @username, an event's link or its id.
  app.put('/api/admin/ticket-rates', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change prices.')
    const { scope, kind } = req.body || {}
    if (!['host', 'event'].includes(scope) || !['managed', 'agreed'].includes(kind)) return err(res, 400, 'Pick an organiser or an event, and a rate.')
    const who = String(req.body.who || '').trim().split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop().slice(0, 80)
    const row = !who ? null : scope === 'event'
      ? await q.get('SELECT id, title AS name FROM events WHERE id = ? AND removed_at IS NULL', who)
      : await q.get('SELECT id, name FROM users WHERE LOWER(handle) = LOWER(?) AND deleted_at IS NULL', `@${who.replace(/^@/, '')}`)
    if (!row) return err(res, 404, scope === 'event' ? 'We couldn’t find that event. Paste its link.' : 'We couldn’t find that member. Type their @username.')
    let percent = null
    if (kind === 'agreed') {
      const text = String(req.body.percent ?? '').replace('%', '').trim()
      const n = Number(text)
      if (!text || !Number.isFinite(n) || n < 0 || n > 30) return err(res, 400, 'Enter the agreed percentage, from 0 to 30.')
      percent = Math.round(n * 100)
    }
    await q.run(`INSERT INTO ticket_rates (scope, ref_id, kind, percent, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (scope, ref_id) DO UPDATE SET kind = EXCLUDED.kind, percent = EXCLUDED.percent, note = EXCLUDED.note, created_by = EXCLUDED.created_by, created_at = EXCLUDED.created_at`,
    scope, row.id, kind, percent, String(req.body.note || '').trim().slice(0, 160), req.userId, now())
    await audit(q, req, 'prices.changed', `ticket commission for ${scope} ${row.id}: ${kind === 'managed' ? 'event management rate' : `${percent / 100}%`}`)
    res.json(await view(req))
  })
  app.delete('/api/admin/ticket-rates/:scope/:ref', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change prices.')
    await q.run('DELETE FROM ticket_rates WHERE scope = ? AND ref_id = ?', req.params.scope, req.params.ref)
    await audit(q, req, 'prices.changed', `ticket commission for ${req.params.scope} ${req.params.ref}: back to standard`.slice(0, 480))
    res.json(await view(req))
  })

  // Names, blurbs and allowances of plans, new plans, and the limits switch.
  app.put('/api/admin/plans', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change plans.')
    const { plans } = await catalogue()
    const save = []
    try {
      for (const p of Array.isArray(req.body?.plans) ? req.body.plans.slice(0, 20) : []) {
        const was = plans.find((x) => x.id === p?.id)
        if (!was) throw new Error('That plan isn’t there any more. Reload the page.')
        const name = String(p.name ?? was.name).trim().slice(0, 30)
        const rank = Number(p.rank ?? was.rank)
        if (name.length < 2) throw new Error('Give the plan a name.')
        if (!Number.isInteger(rank) || rank < 0 || rank > 1000 || (was.id !== 'basic' && rank === 0)) throw new Error(`${name}: order is a whole number from 1 to 1000.`)
        save.push({ id: was.id, name, rank, blurb: String(p.blurb ?? was.blurb).trim().slice(0, 160), onSale: p.onSale ?? was.onSale, gives: cleanGives(p.gives, was.gives) })
      }
      if (req.body?.add) {
        const name = String(req.body.add).trim().slice(0, 30)
        const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
        if (id.length < 2) throw new Error('Give the plan a name.')
        if (plans.some((p) => p.id === id || p.name.toLowerCase() === name.toLowerCase())) throw new Error('There’s already a plan with that name.')
        if (plans.length >= 12) throw new Error('Twelve plans is the most.')
        // Starts off sale and as the free plan, for a founder to fill in.
        save.push({ id, name, rank: Math.max(...plans.map((p) => p.rank)) + 10, blurb: '', onSale: false, gives: plans[0].gives })
      }
    } catch (e) { return err(res, 400, e.message) }
    if (typeof req.body?.limitsOn === 'boolean') save.push({ id: '_limits', name: '', rank: 0, blurb: '', onSale: req.body.limitsOn, gives: {} })
    if (typeof req.body?.hostPaysShare === 'boolean') save.push({ id: '_ticket_share', name: '', rank: 0, blurb: '', onSale: req.body.hostPaysShare, gives: {} })
    if (!save.length) return err(res, 400, 'Nothing to change.')
    await transaction(async (t) => {
      for (const p of save) {
        await t.run(`INSERT INTO plan_settings (id, name, blurb, rank, on_sale, gives, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, blurb = EXCLUDED.blurb, rank = EXCLUDED.rank, on_sale = EXCLUDED.on_sale, gives = EXCLUDED.gives, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
        p.id, p.name, p.blurb, p.rank, p.onSale ? 1 : 0, JSON.stringify(p.gives), req.userId, now())
      }
    })
    forgetPlans()
    await audit(q, req, 'plans.changed', save.map((p) => (p.id === '_limits' ? `limits ${p.onSale ? 'on' : 'off'}` : p.id === '_ticket_share' ? `ticket commission from the ${p.onSale ? 'organiser' : 'buyer'}` : `${p.name} ${JSON.stringify(p.gives)}`)).join('; ').slice(0, 480))
    res.json(await view(req))
  })

  // ── Insights: the last 30 days of what you've put on VOIDAJ ──
  app.get('/api/me/insights', requireAuth, async (req, res) => {
    if (!(await entitlementsFor(req.userRow)).insights) return err(res, 403, 'Insights are part of our paid plans. See Settings → Subscription & Plans.', { code: 'plan_limit' })
    const me = req.userId, month = now() - 30 * DAY, before = now() - 60 * DAY
    const both = async (sql, ...first) => {
      const n = async (a, b) => (await q.get(sql, ...first, a, b)).n
      return { now: await n(month, now()), before: await n(before, month) }
    }
    const AT = (c) => `${c} > ? AND ${c} <= ?`
    res.json({
      posts: await both(`SELECT COUNT(*)::int AS n FROM posts WHERE author_id = ? AND ${AT('created_at')}`, me),
      sparks: await both(`SELECT COUNT(*)::int AS n FROM post_sparks s JOIN posts p ON p.id = s.post_id WHERE p.author_id = ? AND s.user_id <> ? AND ${AT('s.created_at')}`, me, me),
      takes: await both(`SELECT COUNT(*)::int AS n FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.author_id = ? AND c.author_id <> ? AND c.hidden = 0 AND ${AT('c.created_at')}`, me, me),
      looms: await both(`SELECT COUNT(*)::int AS n FROM posts l JOIN posts p ON p.id = l.loom_of WHERE p.author_id = ? AND l.author_id <> ? AND ${AT('l.created_at')}`, me, me),
      followers: await both(`SELECT COUNT(*)::int AS n FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND u.deleted_at IS NULL AND ${AT('f.created_at')}`, me),
      applications: await both(`SELECT COUNT(*)::int AS n FROM job_interests i JOIN jobs j ON j.id = i.job_id WHERE j.poster_id = ? AND ${AT('i.created_at')}`, me),
      topPosts: (await q.all(`SELECT * FROM (SELECT p.id, p.title, p.body,
          (SELECT COUNT(*)::int FROM post_sparks s WHERE s.post_id = p.id AND s.user_id <> p.author_id) AS sparks,
          (SELECT COUNT(*)::int FROM comments c WHERE c.post_id = p.id AND c.hidden = 0 AND c.author_id <> p.author_id) AS takes
        FROM posts p WHERE p.author_id = ? AND p.created_at > ? AND p.loom_of IS NULL) x WHERE sparks + takes > 0 ORDER BY sparks + takes DESC LIMIT 5`, me, month))
        .map((p) => ({ id: p.id, title: String(p.title || p.body || 'Photo post').slice(0, 80), sparks: p.sparks, takes: p.takes })),
      events: (await q.all(`SELECT e.id, e.title, e.date, (SELECT COUNT(*)::int FROM event_rsvps r WHERE r.event_id = e.id AND r.status = 'going') AS going
        FROM events e WHERE e.creator_id = ? ORDER BY e.date DESC LIMIT 5`, me)),
    })
  })
}
