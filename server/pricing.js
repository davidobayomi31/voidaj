// ── Prices, plans and what VOIDAJ sells (Dec 24) ─────────────────────
// Nuel, Dec 23: "a spot where I input payment prices for certain things and
// how the whole subscription and advert function … especially people
// selecting their duration period".
//
// Prices live in the `prices` table and are typed in by a founder under
// Admin → Prices & Plans, one set for each currency. Where nobody has saved
// one, plans and extras use the list in server/price-list.js; adverts and
// promoted listings stay free, and tickets have no commission.
//
// Everyone sees prices in the money of their account's country (David, Dec
// 27). Something can only be bought in a currency we can charge: naira, once
// PAYSTACK_SECRET_KEY is set. Elsewhere the price shows with no way to buy.
//
// What each plan gives is in server/plans.js. A plan, or extra room, is
// paid for a month or a year at a time and simply ends, unless they ticked
// automatic renewal (server/plan-money.js); nobody is charged without asking. Paying never makes
// anyone "verified": a plan adds a Pro or Prime badge, a different mark.
import { AD_SIZES, AD_SETTINGS, cleanAdSettings } from './ad-sizes.js'
import crypto from 'crypto'
import q, { getUserById, transaction, selfUser } from './db.js'
import { requireAuth } from './auth.js'
import { baseUrl } from './social.js'
import * as guard from './guard.js'
import { noticeEmail } from './email-templates.js'
import { BUYS, BUY_AGAIN, BUY_DAYS, DEFAULTS, ENTITLEMENTS, GROUPS, ROOM, catalogue, entitlementsFor, planOf, usageOf, cleanBuys, cleanGives, cleanRoom, forgetPlans } from './plans.js'
import { useCredit, giveBack } from './journey-credits.js'
import { FREE_UNTIL_SAVED, PRICE_LIST } from './price-list.js'
import { CURRENCIES, cleanCurrency, currencyOf, priceText } from './countries.js'
import { activeAddons, activePlan } from './plan-time.js'
import { switchedOff } from './site-switches.js'
import { beingCharged, cardLine, codeFor, codePaid, creditFor, dropHold, givePlan, myRenewal, planMoneyRoutes, renewPlans, renewalAgreed, renewalWords, spendCode, stopRenewal } from './plan-money.js'
import { checkPurchase, paySafety } from './pay-safety.js'
import { paymentsReady, parseAmount, paystackFee, paystack, onSettle, onCron } from './payments.js'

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
const PERIODS = { month: 30, year: 365 }
const FOR_GOOD = Date.UTC(9999, 0, 1)
const LASTS = { 0: 'for good', 7: 'one week', 30: 'one month', 90: '3 months', 180: '6 months', 365: 'one year' }

// Every price a founder can set. `percent` ones are a share, not naira.
// Plans come from the catalogue, so one a founder adds gets its own prices.
// Anything sold on its own has one price, for as long as a founder says it
// lasts; the ids are from when that was fixed ("once", "month").
const priceIdOf = (b) => (b.kind === 'slot' ? `${b.id}_${ENTITLEMENTS.find((e) => e.id === b.of).forever ? 'once' : 'month'}` : b.kind === 'addon' ? `${b.id}_month` : b.id)
const priceItems = async () => [
  ...(await catalogue()).plans.filter((p) => p.id !== 'basic').flatMap((p) => [
    { id: `plan_${p.id}_month`, group: 'plans', label: `${p.name}, one month` },
    { id: `plan_${p.id}_year`, group: 'plans', label: `${p.name}, one year` },
  ]),
  ...BUYS.map((b) => ({ id: priceIdOf(b), group: 'buys', label: b.name })),
  ...AD_REACH.flatMap((r) => AD_DAYS.map((d) => ({ id: `ad_${r.id}_${d}`, group: 'ads', label: `${r.label}, ${d} days` }))),
  ...PROMO_DAYS.map((d) => ({ id: `promo_${d}`, group: 'promotions', label: `Promoted listing, ${d} days` })),
  { id: 'ticket_percent', group: 'tickets', label: 'Standard', percent: true },
  { id: 'ticket_percent_managed', group: 'tickets', label: 'When VOIDAJ helps run the event', percent: true },
]
// Shown beside an empty box for a founder to use. Tickets: 7% for everyone
// (Nuel, Dec 27).
const suggested = (id, currency) => (id === 'ticket_percent' || id === 'ticket_percent_managed' ? 700 : FREE_UNTIL_SAVED.test(id) ? PRICE_LIST[currency]?.[id] : null) ?? null
const itemsById = async () => Object.fromEntries((await priceItems()).map((i) => [i.id, i]))

// Naira prices are saved under the item's id, others as "id@CAD".
const keyOf = (id, currency) => (currency === 'NGN' ? id : `${id}@${currency}`)
// Which currencies we can take money in right now.
export const chargeable = (currency) => currency === 'NGN' && paymentsReady()
// The currency someone pays in: their country's. While a paid plan is
// running it stays what they paid in, so moving to a cheaper country doesn't
// reprice anything until the plan ends.
export const currencyFor = (row) => (row && activePlan(row).plan && row.plan_currency) || currencyOf(row?.country)

// What founders saved. 0 means they took it off sale.
export async function allPrices(currency = 'NGN') {
  const rows = await q.all('SELECT id, amount FROM prices')
  const ITEM = await itemsById()
  const out = {}
  for (const r of rows) {
    const [id, cur = 'NGN'] = r.id.split('@')
    if (cur === currency && ITEM[id]) out[id] = Number(r.amount)
  }
  return out
}
// The advert sizes on sale, and how the pop-up behaves.
export async function adSettings() {
  const row = await q.get("SELECT value FROM site_settings WHERE id = 'ads'")
  const v = row ? JSON.parse(row.value) : {}
  return { names: { ...v.names }, times: { ...AD_SETTINGS.times, ...v.times }, popup: { ...AD_SETTINGS.popup, ...v.popup } }
}
export const sizesOn = (set) => AD_SIZES.filter((s) => s.id === 'basic' || set.times[s.id]).map((s) => ({ id: s.id, name: set.names[s.id] || s.name, gets: s.gets, times: set.times[s.id] || 1 }))

// The price of everything that has one: saved, or from the list.
export async function livePrices(currency = 'NGN') {
  const list = Object.fromEntries(Object.entries(PRICE_LIST[currency] || {}).filter(([id]) => !FREE_UNTIL_SAVED.test(id)))
  return Object.fromEntries(Object.entries({ ...list, ...(await allPrices(currency)) }).filter(([, v]) => v > 0))
}
// What something costs right now, in hundredths, or null when it can't be
// charged for.
export const priceOf = async (id, currency = 'NGN') => (chargeable(currency) ? (await livePrices(currency))[id] ?? null : null)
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
// given twice when Paystack repeats itself. `fulfil` gives back false when
// there's nothing left to give, and the money is then marked to go back.
// `after` runs once that's saved, and again by the hourly job if it failed, so
// it has to be safe to repeat.
const FULFIL = {}
const AFTER = {}
const LOCK = {}
export function sells(kind, { fulfil, after, lock }) { FULFIL[kind] = fulfil; if (after) AFTER[kind] = after; if (lock) LOCK[kind] = lock }

export async function checkout(req, { kind, itemId = '', payeeId = null, amount, fee = 0, share = 0, currency = 'NGN', meta = {}, back, subaccount, label, runner }) {
  if (!chargeable(currency)) throw Object.assign(new Error('You can’t pay in your currency yet.'), { status: 503 })
  if (!req.userRow.email) throw Object.assign(new Error('Add an email address to your account first.'), { status: 400 })
  const code = req.body?.code && ['plan', 'addon', 'slot'].includes(kind) ? await codeFor(req.userRow, req.body.code, { kind, itemId, amount, currency }) : null
  if (code) { amount -= code.off; meta = { ...meta, code: { id: code.id, code: code.code, off: code.off } } }
  await checkPurchase(req.userRow, { kind, itemId, amount, currency, label })
  const id = uid('buy')
  const reference = uid('vjb')
  const write = (t) => t.run(`INSERT INTO purchases (id, reference, user_id, payee_id, kind, item_id, amount, fee, share, currency, status, label, meta, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`, id, reference, req.userId, payeeId, kind, itemId, amount, fee, share, currency, String(label || '').slice(0, 160), JSON.stringify(meta), now())
  if (code) await transaction(async (t) => { await code.hold(t, id); await write(t) })
  else await write(runner || q)
  return { id, start: async () => {
    try {
      const d = await paystack('/transaction/initialize', {
        method: 'POST',
        body: {
          email: req.userRow.email, amount: amount + fee + share, currency, reference,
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
      if (code) await dropHold(id)
      throw Object.assign(new Error(e.message), { status: 502 })
    }
  } }
}

const teamEmail = () => (process.env.TEAM_NOTIFY_EMAIL || process.env.ADS_NOTIFY_EMAIL || '').trim() || 'hello@voidaj.com'
const REVENUE = { plan: 'subscriptions', slot: 'subscriptions', addon: 'subscriptions', ad: 'advertising', promotion: 'promotions', bump: 'promotions', ticket: 'other_revenue' }
async function settlePurchase(reference, data) {
  const p = await q.get('SELECT * FROM purchases WHERE reference = ?', reference)
  if (!p) return null
  const total = Number(p.amount) + Number(p.fee) + Number(p.share)
  const base = { kind: p.kind, userId: p.user_id, itemId: p.item_id }
  if (p.status === 'refund_due') return { ...base, ok: false, soldOut: true }
  const meta = JSON.parse(p.meta || '{}')
  const finish = async () => {
    try {
      await AFTER[p.kind]?.(p, meta, data)
      await q.run('UPDATE purchases SET after_due = 0 WHERE id = ?', p.id)
    } catch (e) { console.error('[purchase] after', p.reference, e.message) }
  }
  if (p.status === 'paid') {
    if (p.after_due && data?.status === 'success') await finish()
    return { ...base, ok: true }
  }
  if (data?.status !== 'success' || Number(data.amount) !== total || String(data.currency || 'NGN').toUpperCase() !== p.currency) return { ...base, ok: false }
  let codeFirst = true
  let gone = false
  const first = await transaction(async (t) => {
    await LOCK[p.kind]?.(t, p)
    const was = (await t.get('SELECT status FROM purchases WHERE id = ? FOR UPDATE', p.id)).status
    if (was === 'paid' || was === 'refund_due') return false
    await t.run("UPDATE purchases SET status = 'paid', paid_at = ?, card_country = ?, after_due = ? WHERE id = ?", now(), String(data.authorization?.country_code || '').slice(0, 2).toUpperCase(), AFTER[p.kind] ? 1 : 0, p.id)
    if (await FULFIL[p.kind](t, { ...p, was }, meta) === false) {
      gone = true
      await t.run("UPDATE purchases SET status = 'refund_due', after_due = 0 WHERE id = ?", p.id)
      // Shows in Admin → Job disputes → Payment checks until someone has looked.
      await t.run('INSERT INTO risk_flags (id, user_id, other_id, kind, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)', uid('rf'), p.user_id, p.payee_id, 'sold_out',
        `${priceText(total, p.currency)} arrived for ${p.label} after the places had gone (reference ${p.reference}). No ticket was issued. Refund it in the Paystack dashboard.`, now())
      return true
    }
    if (meta.code) codeFirst = await spendCode(t, p, meta.code)
    // The founders' books: what VOIDAJ earned and what Paystack took. A
    // ticket's price is the host's money, so only VOIDAJ's share counts.
    const earned = p.kind === 'ticket' ? Number(p.share) : Number(p.amount)
    const today = new Date().toISOString().slice(0, 10)
    const add = (id, kind, category, amount, note) => t.run(`INSERT INTO finance_entries (id, kind, category, amount, currency, occurred_on, settled, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL, ?) ON CONFLICT (id) DO NOTHING`, id, kind, category, amount, p.currency, today, note, now())
    if (earned > 0) await add(`fin-${p.id}`, 'revenue', REVENUE[p.kind], earned, `${p.label} (automatic, ${p.reference})`)
    if (earned > 0 && p.kind !== 'ticket') await add(`fee-${p.id}`, 'expense', 'payment_fees', Number(data.fees) > 0 ? Number(data.fees) : paystackFee(total), `Paystack fee, ${p.reference}`)
    return true
  })
  if (gone) {
    const buyer = first && await getUserById(p.user_id)
    if (first) guard.sendMail(teamEmail(), `Refund needed: ${p.label}`, `A ticket payment of ${priceText(total, p.currency)} arrived after the places had gone (reference ${p.reference}). No ticket was issued.\n\nRefund it in the Paystack dashboard. It’s listed in Admin → Job disputes → Payment checks.`).catch(() => {})
    if (buyer?.email) {
      const mail = noticeEmail({ subject: `No ticket for ${p.label}: your money is coming back`, name: buyer.name, heading: 'Those places had gone',
        paragraphs: [`Your payment of ${priceText(total, p.currency)} for ${p.label} arrived after the places were taken, so no ticket was issued. The VOIDAJ team will refund you.`], callout: { label: 'Reference', text: p.reference } })
      guard.sendMail(buyer.email, mail.subject, mail.text, mail.html).catch(() => {})
    }
    return { ...base, ok: false, soldOut: true }
  }
  if (first) {
    const buyer = await getUserById(p.user_id)
    if (buyer?.email) {
      const mail = noticeEmail({ subject: `Receipt: ${priceText(total, p.currency)} for ${p.label}`, name: buyer.name, heading: 'Payment received',
        paragraphs: [`You paid ${priceText(total, p.currency)} for ${p.label}.`], callout: { label: 'Reference', text: p.reference } })
      guard.sendMail(buyer.email, mail.subject, mail.text, mail.html).catch(() => {})
    }
    // Naira prices are much lower than most, so a plan or extra bought in
    // naira with a card from another country is worth a look. It isn't
    // blocked: plenty of Nigerians have foreign cards.
    const card = String(data.authorization?.country_code || '').toUpperCase()
    if (p.currency === 'NGN' && card && card !== 'NG' && ['plan', 'slot', 'addon'].includes(p.kind)) {
      guard.sendMail(teamEmail(), 'Naira price paid with a card from another country', `${buyer?.name || 'Someone'} (${buyer?.handle || p.user_id}) bought ${p.label} at the Nigerian price with a card from ${card}.\n\nReference: ${p.reference}. If their account isn’t really in Nigeria, talk to them before their plan ends.`).catch(() => {})
    }
    await finish()
    if (meta.code) await codePaid(p, meta.code, codeFirst, data)
  }
  return { ...base, ok: true }
}
onSettle({
  owner: async (reference) => (await q.get('SELECT user_id FROM purchases WHERE reference = ?', reference))?.user_id,
  settle: settlePurchase,
})

// ── Plans ────────────────────────────────────────────────────────────
sells('plan', {
  fulfil: givePlan,
  // Not again if it was already set up: they may have turned it off since.
  after: async (p, meta, data) => (meta.renew && !(await q.get('SELECT 1 FROM plan_renewals WHERE user_id = ? AND agreed_at >= ?', p.user_id, p.created_at)) ? renewalAgreed(p, meta, data) : null),
})
// How long it lasts was fixed when they pressed Buy. Ones from before Dec 27
// say `period` instead.
const lasts = (meta) => meta.days ?? (meta.period === 'once' ? 0 : PERIODS[meta.period] ?? 30)
const endOf = (days, from = now()) => (days ? Math.min(from + days * DAY, FOR_GOOD) : FOR_GOOD)
sells('slot', {
  fulfil: (t, p, meta) => t.run('INSERT INTO extra_slots (id, user_id, entitlement, amount, until, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    p.id, p.user_id, meta.entitlement, meta.quantity, endOf(lasts(meta)), now()),
})
sells('addon', {
  fulfil: async (t, p, meta) => {
    const row = await t.get('SELECT addons FROM users WHERE id = ? FOR UPDATE', p.user_id)
    const has = activeAddons(row, now())
    await t.run('UPDATE users SET addons = ? WHERE id = ?', JSON.stringify({ ...has, [meta.addon]: endOf(lasts(meta), Math.max(now(), Number(has[meta.addon]) || 0)) }), p.user_id)
  },
})
// Bumping again before it runs out moves it back to the top and adds the days.
sells('bump', {
  fulfil: (t, p, meta) => t.run('UPDATE jobs SET bumped_at = ?, bumped_until = GREATEST(COALESCE(bumped_until, 0), ?) + ? WHERE id = ?', now(), now(), (lasts(meta) || 30) * DAY, p.item_id),
})
// Something sold on its own, if it's on sale: its settings and price.
async function forSale(id, currency) {
  const { buys, buysOn, limitsOn } = await catalogue()
  const b = buys.find((x) => x.id === id)
  if (!b || !b.on || !buysOn) return null
  // More room is only worth something where there's a limit.
  if (b.kind === 'slot' && !limitsOn && !ENTITLEMENTS.find((e) => e.id === b.of).always) return null
  const price = await priceOf(priceIdOf(b), currency)
  return price ? { ...b, price } : null
}
// Can this person buy it again? `until` is when the one they have ends.
// Says why not, or returns nothing.
async function notAgain(b, userId, itemId, until) {
  if (b.again === 'ended' && until > now()) return until >= FOR_GOOD ? 'You already have this for good.' : 'You can buy this again once the one you have ends.'
  if (b.again === 'once' && await q.get("SELECT 1 AS x FROM purchases WHERE user_id = ? AND kind = ? AND item_id = ? AND status = 'paid' LIMIT 1", userId, b.kind, itemId)) return 'This can only be bought once.'
  return ''
}
onCron(async () => {
  // Someone whose plan ended with another waiting: move them onto it.
  for (const u of await q.all("SELECT id, plan, plan_until, plan_queue FROM users WHERE plan_until <= ? AND COALESCE(plan_queue, '[]') <> '[]' LIMIT 200", now())) {
    const a = activePlan(u)
    await q.run('UPDATE users SET plan = ?, plan_until = ?, plan_queue = ?, plan_noticed = 0 WHERE id = ? AND plan_until = ?', a.plan || u.plan, a.until || u.plan_until, JSON.stringify(a.queue), u.id, u.plan_until)
  }
  const { plans } = await catalogue()
  const rows = await q.all(`SELECT id, name, email, plan, plan_until FROM users WHERE plan_until IS NOT NULL AND plan_until > ? AND plan_until < ? AND COALESCE(plan_noticed, 0) = 0 AND COALESCE(plan_cancelled, 0) = 0 AND COALESCE(plan_queue, '[]') = '[]' AND deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM plan_renewals r WHERE r.user_id = users.id AND r.status <> 'off') LIMIT 100`, now(), now() + 3 * DAY)
  for (const u of rows) {
    const { changes } = await q.run('UPDATE users SET plan_noticed = 1 WHERE id = ? AND COALESCE(plan_noticed, 0) = 0', u.id)
    if (!changes || !u.email) continue
    const mail = noticeEmail({ subject: 'Your VOIDAJ plan ends in 3 days', name: u.name, heading: 'Your plan is ending',
      paragraphs: [`Your ${plans.find((p) => p.id === u.plan)?.name || ''} plan ends on ${new Date(Number(u.plan_until)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. You won’t be charged again unless you choose to renew it, in Settings → Subscription & Plans.`] })
    guard.sendMail(u.email, mail.subject, mail.text, mail.html).catch(() => {})
  }
  // Someone may have paid and closed the page before we heard. Paystack is
  // asked about each unfinished checkout, once after a while and once a day
  // later, so nobody pays and gets nothing.
  if (paymentsReady()) {
    const { pending } = await paySafety()
    for (const p of await q.all("SELECT id, reference FROM purchases WHERE status = 'pending' AND COALESCE(meta, '') NOT LIKE '%\"renewal\":true%' AND ((COALESCE(checks, 0) = 0 AND created_at < ?) OR (checks = 1 AND created_at < ?)) ORDER BY created_at LIMIT 25", now() - pending * 60000, now() - DAY)) {
      try {
        const d = await paystack(`/transaction/verify/${encodeURIComponent(p.reference)}`)
        if (d?.status === 'success') await settlePurchase(p.reference, d)
        await q.run('UPDATE purchases SET checks = COALESCE(checks, 0) + 1 WHERE id = ?', p.id)
      } catch (e) { if ([400, 404].includes(e.status)) await q.run('UPDATE purchases SET checks = COALESCE(checks, 0) + 1 WHERE id = ?', p.id) }
    }
  }
  // Paid, but what comes after it failed: do that part again.
  if (paymentsReady()) {
    for (const p of await q.all("SELECT reference FROM purchases WHERE status = 'paid' AND after_due = 1 AND paid_at > ? LIMIT 25", now() - 7 * DAY)) {
      try { await settlePurchase(p.reference, await paystack(`/transaction/verify/${encodeURIComponent(p.reference)}`)) } catch (e) { console.error('[purchase] again', p.reference, e.message) }
    }
  }
  await renewPlans({ priceOf, settle: settlePurchase })
  // Checkouts nobody finished.
  await q.run("UPDATE purchases SET status = 'expired' WHERE status = 'pending' AND created_at < ?", now() - 7 * DAY)
})

export function pricingRoutes(app, { requireAdmin, isFounder, audit }) {
  planMoneyRoutes(app, { requireAdmin, priceOf, currencyFor })
  // What people see: plans with a price, and what an advert or a promoted
  // listing costs. An item with no price is left out (it's free for now).
  app.get('/api/prices', async (req, res) => {
    const currency = req.userRow ? currencyFor(req.userRow) : currencyOf(req.query.country)
    const canPay = chargeable(currency)
    const live = await livePrices(currency)
    const sizes = sizesOn(await adSettings())
    const { plans, limitsOn, plansOn, buys, buysOn, room } = await catalogue()
    const onSale = plansOn ? plans.filter((p) => p.id !== 'basic' && p.onSale) : []
    const sold = buys.filter((b) => b.on && buysOn && live[priceIdOf(b)] && (b.kind !== 'slot' || limitsOn || ENTITLEMENTS.find((e) => e.id === b.of).always))
    for (const b of buys) if (!sold.includes(b)) delete live[priceIdOf(b)]
    const item = (b) => ({ id: b.of, price: live[priceIdOf(b)], days: b.days, again: b.again })
    const costs = (p) => ({ id: p.id, name: p.name, blurb: p.blurb, month: live[`plan_${p.id}_month`] || null, year: live[`plan_${p.id}_year`] || null })
    res.json({
      // `prices` and `plans` are only what can be bought now; `compare`,
      // `slots` and `addons` show the price either way.
      enabled: paymentsReady(), currency, canPay, prices: canPay ? live : {}, adDays: AD_DAYS, adReach: AD_REACH, adSizes: sizes.length > 1 ? sizes : [], promoDays: PROMO_DAYS,
      limitsOn, room,
      entitlements: ENTITLEMENTS.filter((e) => !e.soon).map(({ id, kind, label, one, many, unit, always }) => ({ id, kind, label, one, many, unit, always: !!always })),
      compare: [plans[0], ...onSale].map((p) => ({ ...costs(p), rank: p.rank, gives: p.gives })),
      slots: sold.filter((b) => b.kind === 'slot').map((b) => { const e = ENTITLEMENTS.find((x) => x.id === b.of); return { ...item(b), qty: b.qty, label: e.label, one: e.one, many: e.many } }),
      addons: sold.filter((b) => b.kind === 'addon').map((b) => ({ ...item(b), name: b.name, about: ENTITLEMENTS.find((x) => x.id === b.of).about })),
      bumpDays: Object.fromEntries(buys.filter((b) => b.kind === 'bump').map((b) => [b.of, b.days])),
      plans: canPay ? onSale.map(costs).filter((p) => p.month || p.year) : [],
    })
  })

  app.post('/api/plans/checkout', requireAuth, async (req, res) => {
    const { plans, plansOn } = await catalogue()
    const plan = plans.find((p) => p.id === req.body?.plan && p.id !== 'basic' && p.onSale)
    const period = PERIODS[req.body?.period] ? req.body.period : null
    if (!plan || !period) return err(res, 400, 'Pick a plan, and a month or a year.')
    const currency = currencyFor(req.userRow)
    const amount = await priceOf(`plan_${plan.id}_${period}`, currency)
    const renew = req.body.renew === true
    if (renew && await switchedOff('renewals')) return err(res, 503, 'Automatic renewal is paused. Untick it to pay just this once.')
    if (!amount || !plansOn) return err(res, 503, 'That plan isn’t on sale yet.')
    if (await beingCharged(req.userId)) return err(res, 409, 'Your automatic renewal is going through right now. Look again in a few minutes.')
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      // What's left of the plan they have, if they'd rather it came off now
      // than waited for afterwards.
      const credit = req.body.credit === true ? await creditFor(req.userRow, plan.id, amount, currency) : null
      const c = await checkout(req, { kind: 'plan', itemId: plan.id, amount: amount - (credit?.amount || 0), currency,
        meta: { plan: plan.id, period, ...(credit ? { credit } : {}), ...(renew ? { renew: { amount, words: renewalWords(plan.name, period, amount, currency), at: now() } } : {}) }, back: '/settings/plan', label: `VOIDAJ ${plan.name}, one ${period}` })
      res.json(await c.start())
    } catch (e) { err(res, e.status || 500, e.message) }
  })
  // Extra room without changing plan (Nuel, Dec 24: "Additional purchases").
  app.post('/api/slots/checkout', requireAuth, async (req, res) => {
    const e = ENTITLEMENTS.find((x) => x.slots && x.id === req.body?.entitlement)
    const packs = Number(req.body?.quantity ?? 1)
    if (!e || !Number.isInteger(packs) || packs < 1 || packs > 20) return err(res, 400, 'Pick what you need more of, and how many (up to 20).')
    const currency = currencyFor(req.userRow)
    const b = await forSale(`slot_${e.id}`, currency)
    if (!b) return err(res, 503, 'That isn’t on sale yet.')
    const quantity = packs * b.qty
    const { room } = await catalogue()
    const left = Math.max(0, room[e.id].max - (await entitlementsFor(req.userRow))[e.id])
    if (quantity > left) return err(res, 400, left ? `The most anyone can have is ${room[e.id].max} ${e.many}. You can add ${left} more.` : `You already have room for ${room[e.id].max} ${e.many}, the most anyone can have.`)
    const has = await q.get('SELECT MAX(until) AS until FROM extra_slots WHERE user_id = ? AND entitlement = ?', req.userId, e.id)
    const no = await notAgain(b, req.userId, e.id, Number(has?.until) || 0) || (b.again !== 'any' && packs > 1 ? 'You can buy one of these at a time.' : '')
    if (no) return err(res, 409, no)
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const c = await checkout(req, { kind: 'slot', itemId: e.id, amount: b.price * packs, currency, meta: { entitlement: e.id, days: b.days, quantity }, back: '/settings/plan', label: `${quantity} more ${quantity === 1 ? e.one : e.many}, ${LASTS[b.days]}` })
      res.json(await c.start())
    } catch (x) { err(res, x.status || 500, x.message) }
  })
  app.post('/api/addons/checkout', requireAuth, async (req, res) => {
    const e = ENTITLEMENTS.find((x) => x.addon && x.id === req.body?.addon)
    if (!e) return err(res, 400, 'Pick one of the extras.')
    const currency = currencyFor(req.userRow)
    const b = await forSale(`addon_${e.id}`, currency)
    if (!b) return err(res, 503, 'That isn’t on sale yet.')
    const plan = await planOf(req.userRow)
    if (plan.gives[e.id]) return err(res, 409, `You already have this with ${plan.name}.`)
    const until = Number(activeAddons(req.userRow)[e.id]) || 0
    const no = until >= FOR_GOOD ? 'You already have this for good.' : await notAgain(b, req.userId, e.id, until)
    if (no) return err(res, 409, no)
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const c = await checkout(req, { kind: 'addon', itemId: e.id, amount: b.price, currency, meta: { addon: e.id, days: b.days }, back: '/settings/plan', label: `${e.addon}, ${LASTS[b.days]}` })
      res.json(await c.start())
    } catch (x) { err(res, x.status || 500, x.message) }
  })
  app.post('/api/jobs/:id/bump', requireAuth, async (req, res) => {
    const job = await q.get('SELECT id, title, kind, status, poster_id, bumped_until FROM jobs WHERE id = ?', String(req.params.id).slice(0, 80))
    if (!job || job.poster_id !== req.userId) return err(res, 404, 'Listing not found.')
    if (job.status !== 'open') return err(res, 400, 'Only an open listing can be bumped up.')
    const kind = job.kind === 'service' ? 'service' : 'job'
    // A free bump from Journey, only when they chose to use it.
    if (req.body?.reward) {
      const credit = await useCredit(req.userId, 'bump', job.title)
      if (!credit) return err(res, 409, 'You don’t have a free bump to use.')
      const days = (await catalogue()).buys.find((x) => x.id === `bump_${kind}`)?.days || 30
      try { await q.run('UPDATE jobs SET bumped_at = ?, bumped_until = GREATEST(COALESCE(bumped_until, 0), ?) + ? WHERE id = ?', now(), now(), days * DAY, job.id) } catch (e) { await giveBack(credit); throw e }
      return res.json({ ok: true, bumped: true })
    }
    const currency = currencyFor(req.userRow)
    const b = await forSale(`bump_${kind}`, currency)
    if (!b) return err(res, 503, 'That isn’t on sale yet.')
    const no = await notAgain(b, req.userId, job.id, Number(job.bumped_until) || 0)
    if (no) return err(res, 409, no)
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const back = kind === 'service' ? `/services?view=mine&s=${encodeURIComponent(job.id)}` : `/jobs?job=${encodeURIComponent(job.id)}`
      const c = await checkout(req, { kind: 'bump', itemId: job.id, amount: b.price, currency, meta: { days: b.days }, back, label: `Bumping up “${job.title}”, ${LASTS[b.days]}` })
      res.json(await c.start())
    } catch (e) { err(res, e.status || 500, e.message) }
  })
  // Cancelling keeps the time already paid for, and stops the reminder and
  // any automatic renewal. Changing their mind doesn't switch that back on.
  app.post('/api/plans/cancel', requireAuth, async (req, res) => {
    if (!activePlan(req.userRow).plan) return err(res, 400, 'You’re on the free plan.')
    await q.run('UPDATE users SET plan_cancelled = ? WHERE id = ?', req.body?.cancelled === false ? 0 : 1, req.userId)
    if (req.body?.cancelled !== false) await stopRenewal(req.userId)
    res.json({ ok: true })
  })
  app.get('/api/me/plan', requireAuth, async (req, res) => {
    const u = await selfUser(await getUserById(req.userId))
    const rows = await q.all("SELECT label, amount, fee, share, currency, paid_at, reference FROM purchases WHERE user_id = ? AND status = 'paid' ORDER BY paid_at DESC LIMIT 50", req.userId)
    const row = await getUserById(req.userId)
    const { plans, limitsOn } = await catalogue()
    const a = activePlan(row)
    const name = (id) => plans.find((p) => p.id === id)?.name || id
    const { extra, ...allowances } = await entitlementsFor(row)
    const lastPlan = await q.get("SELECT meta FROM purchases WHERE user_id = ? AND kind = 'plan' AND status = 'paid' AND item_id = ? ORDER BY paid_at DESC LIMIT 1", req.userId, a.plan || '')
    let from = a.until
    // What moving up would take off each plan's price today.
    const currency = currencyFor(row)
    const credits = {}
    if (a.plan) for (const p of plans) for (const period of ['month', 'year']) {
      const price = p.onSale && await priceOf(`plan_${p.id}_${period}`, currency)
      const c = price && await creditFor(row, p.id, price, currency)
      if (c) credits[`${p.id}_${period}`] = c.amount
    }
    res.json({
      renewal: await myRenewal(req.userId), card: await cardLine(req.userId), credits, renewals: !(await switchedOff('renewals')), codes: !(await switchedOff('codes')),
      name: name(a.plan || 'basic'), cancelled: !!a.plan && !!row.plan_cancelled, limitsOn, allowances, extra, usage: await usageOf(req.userId),
      period: a.plan && lastPlan ? JSON.parse(lastPlan.meta || '{}').period || null : null,
      next: a.queue.map((x) => { const start = from; from += x.ms; return { plan: x.plan, name: name(x.plan), from: start, until: from } }),
      slots: (await q.all('SELECT entitlement, amount, until FROM extra_slots WHERE user_id = ? AND until > ? ORDER BY until', req.userId, now())).map((s) => ({ id: s.entitlement, amount: s.amount, until: Number(s.until) >= FOR_GOOD ? null : Number(s.until) })),
      addons: Object.fromEntries(Object.entries(activeAddons(row)).map(([id, until]) => [id, Number(until)])), planHas: (await planOf(row)).gives,
      plan: u.plan, planUntil: u.planUntil, user: u, purchases: rows.map((r) => ({ label: r.label, total: Number(r.amount) + Number(r.fee) + Number(r.share), currency: r.currency || 'NGN', paidAt: Number(r.paid_at), reference: r.reference })) })
  })

  // ── Admin → Prices & Plans ──
  const ticketRates = async () => (await q.all(`SELECT r.*, e.title AS event_title, u.name AS host_name, u.handle AS host_handle FROM ticket_rates r
    LEFT JOIN events e ON r.scope = 'event' AND e.id = r.ref_id LEFT JOIN users u ON r.scope = 'host' AND u.id = r.ref_id ORDER BY r.created_at DESC`))
    .map((r) => ({ scope: r.scope, ref: r.ref_id, kind: r.kind, percent: r.percent, note: r.note || '', name: r.scope === 'event' ? r.event_title || 'Deleted event' : r.host_name || 'Former member', handle: r.host_handle || '' }))
  // Prices are one currency at a time (?currency=CAD); plans and limits are
  // the same everywhere, and so is the ticket commission.
  const view = async (req) => {
    const currency = cleanCurrency(req.query.currency || req.body?.currency) || 'NGN'
    const { plans, limitsOn, plansOn, buys, buysOn, hostPaysShare, room } = await catalogue()
    const saved = await allPrices(currency)
    const list = PRICE_LIST[currency] || {}
    return {
    founder: isFounder(req.userRow), enabled: paymentsReady(), currency, canPay: chargeable(currency),
    currencies: CURRENCIES,
    items: (await priceItems()).filter((i) => currency === 'NGN' || !i.percent).map((i) => ({ ...i, suggest: suggested(i.id, currency), listed: FREE_UNTIL_SAVED.test(i.id) ? null : list[i.id] ?? null })),
    ticketRates: await ticketRates(), hostPaysShare, prices: saved, plans, defaults: DEFAULTS, room, roomDefaults: ROOM, limitsOn, plansOn, buysOn, buys: buys.map((b) => ({ ...b, price: priceIdOf(b) })), buysDefaults: BUYS, buyDays: BUY_DAYS, buyAgain: BUY_AGAIN, groups: GROUPS, entitlements: ENTITLEMENTS, adDays: AD_DAYS, adReach: AD_REACH, adSizes: AD_SIZES, adSettings: await adSettings(),
    subscribers: Object.fromEntries((await q.all('SELECT plan, COUNT(*)::int AS n FROM users WHERE plan_until > ? AND deleted_at IS NULL GROUP BY plan', now())).map((r) => [r.plan, r.n])),
    }
  }
  app.get('/api/admin/prices', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  // { prices: { ad_city_7: '5,000', plan_pro_month: '' } }: '' takes a price off.
  app.put('/api/admin/prices', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change prices.')
    const input = req.body?.prices && typeof req.body.prices === 'object' ? req.body.prices : {}
    const currency = req.body?.currency ? cleanCurrency(req.body.currency) : 'NGN'
    if (!currency) return err(res, 400, 'Pick a currency.')
    const changes = []
    const ITEM = await itemsById()
    for (const [id, raw] of Object.entries(input)) {
      const item = ITEM[id]
      if (!item || (item.percent && currency !== 'NGN')) continue
      const text = String(raw ?? '').trim()
      // Emptying one takes it off sale, so the price list doesn't put it back.
      if (!text) { changes.push([id, PRICE_LIST[currency]?.[id] && !FREE_UNTIL_SAVED.test(id) ? 0 : null]); continue }
      let amount
      if (item.percent) {
        const n = Number(text.replace('%', ''))
        if (!Number.isFinite(n) || n < 0 || n > 30) return err(res, 400, `${item.label}: enter a percentage from 0 to 30.`)
        amount = Math.round(n * 100)
      } else {
        amount = currency === 'NGN' ? parseAmount(text) : /^\d{1,3}(,?\d{3})*(\.\d{1,2})?$/.test(text) ? Math.round(Number(text.replace(/,/g, '')) * 100) : null
        if (amount === null || amount < 50 || amount > 1e11) return err(res, 400, currency === 'NGN' ? `${item.label}: enter an amount like 5,000. The least is ₦100.` : `${item.label}: enter an amount like 4.99.`)
      }
      changes.push([id, amount])
    }
    if (!changes.length) return err(res, 400, 'Nothing to change.')
    await transaction(async (t) => {
      for (const [id, amount] of changes) {
        if (amount === null) await t.run('DELETE FROM prices WHERE id = ?', keyOf(id, currency))
        else await t.run(`INSERT INTO prices (id, amount, updated_by, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`, keyOf(id, currency), amount, req.userId, now())
      }
    })
    await audit(q, req, 'prices.changed', changes.map(([id, a]) => `${id} ${!a ? 'removed' : ITEM[id].percent ? `${a / 100}%` : priceText(a, currency)}`).join(', ').slice(0, 480))
    res.json(await view(req))
  })

  // How much more the bigger adverts cost, what they're called, the pop-up.
  app.put('/api/admin/ad-settings', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change adverts.')
    let next
    try { next = cleanAdSettings(req.body || {}, await adSettings()) } catch (e) { return err(res, 400, e.message) }
    await q.run("INSERT INTO site_settings (id, value) VALUES ('ads', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(next))
    await audit(q, req, 'prices.changed', `adverts: ${JSON.stringify(next)}`.slice(0, 480))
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
      ? await q.get('SELECT id, title AS name FROM events WHERE id = ? AND removed_at IS NULL AND suspended_at IS NULL', who)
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
    const { plans, room, buys, buysOn } = await catalogue()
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
      if (req.body?.room) save.push({ id: '_room', name: '', rank: 0, blurb: '', onSale: false, gives: cleanRoom(req.body.room, room) })
      if (req.body?.buys || typeof req.body?.buysOn === 'boolean') save.push({ id: '_buys', name: '', rank: 0, blurb: '', onSale: req.body.buysOn ?? buysOn, gives: cleanBuys(req.body.buys, buys) })
    } catch (e) { return err(res, 400, e.message) }
    if (typeof req.body?.limitsOn === 'boolean') save.push({ id: '_limits', name: '', rank: 0, blurb: '', onSale: req.body.limitsOn, gives: {} })
    if (typeof req.body?.plansOn === 'boolean') save.push({ id: '_plans', name: '', rank: 0, blurb: '', onSale: req.body.plansOn, gives: {} })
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
    await audit(q, req, 'plans.changed', save.map((p) => (p.id === '_plans' ? `subscriptions ${p.onSale ? 'on' : 'off'}` : p.id === '_buys' ? `single purchases ${p.onSale ? 'on' : 'off'} ${JSON.stringify(p.gives)}` : p.id === '_limits' ? `limits ${p.onSale ? 'on' : 'off'}` : p.id === '_ticket_share' ? `ticket commission from the ${p.onSale ? 'organiser' : 'buyer'}` : p.id === '_room' ? `most and how often ${JSON.stringify(p.gives)}` : `${p.name} ${JSON.stringify(p.gives)}`)).join('; ').slice(0, 480))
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
