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
// A plan is paid for a month or a year at a time and simply ends; the card
// isn't kept and nobody is charged again without asking. Paying never makes
// anyone "verified": a plan adds a Plus badge, which is a different mark.
import crypto from 'crypto'
import q, { getUserById, transaction, selfUser } from './db.js'
import { requireAuth } from './auth.js'
import { baseUrl } from './social.js'
import * as guard from './guard.js'
import { noticeEmail } from './email-templates.js'
import { PLANS, planOf, limitsFor } from './plans.js'
export { PLANS, planOf, limitsFor }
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
const PERIODS = { month: 30, year: 365 }

// Every price a founder can set. `percent` ones are a share, not naira.
export const PRICE_ITEMS = [
  ...PLANS.flatMap((p) => [
    { id: `plan_${p.id}_month`, group: 'plans', label: `${p.name}, one month` },
    { id: `plan_${p.id}_year`, group: 'plans', label: `${p.name}, one year` },
  ]),
  ...AD_REACH.flatMap((r) => AD_DAYS.map((d) => ({ id: `ad_${r.id}_${d}`, group: 'ads', label: `${r.label}, ${d} days` }))),
  ...PROMO_DAYS.map((d) => ({ id: `promo_${d}`, group: 'promotions', label: `Promoted listing, ${d} days` })),
  { id: 'ticket_percent', group: 'tickets', label: 'VOIDAJ’s share of each paid ticket, added on top for the buyer', percent: true },
]
const ITEM = Object.fromEntries(PRICE_ITEMS.map((i) => [i.id, i]))

export async function allPrices() {
  const rows = await q.all('SELECT id, amount FROM prices')
  return Object.fromEntries(rows.filter((r) => ITEM[r.id]).map((r) => [r.id, Number(r.amount)]))
}
// What something costs right now in kobo, or null when it can't be charged for.
export async function priceOf(id) {
  if (!paymentsReady()) return null
  const row = await q.get('SELECT amount FROM prices WHERE id = ?', id)
  return row && Number(row.amount) > 0 ? Number(row.amount) : null
}
export async function ticketShare(subtotal) {
  const row = await q.get("SELECT amount FROM prices WHERE id = 'ticket_percent'")
  return row ? Math.round((subtotal * Number(row.amount)) / 10000) : 0 // hundredths of a percent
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

const REVENUE = { plan: 'subscriptions', ad: 'advertising', promotion: 'promotions', ticket: 'other_revenue' }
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
    const row = await t.get('SELECT plan, plan_until FROM users WHERE id = ? FOR UPDATE', p.user_id)
    // More of the same plan is added to the end; a different plan starts now.
    const from = row?.plan === meta.plan && Number(row.plan_until) > now() ? Number(row.plan_until) : now()
    await t.run('UPDATE users SET plan = ?, plan_until = ?, plan_noticed = 0 WHERE id = ?', meta.plan, from + PERIODS[meta.period] * DAY, p.user_id)
  },
})
onCron(async () => {
  const rows = await q.all('SELECT id, name, email, plan, plan_until FROM users WHERE plan_until IS NOT NULL AND plan_until > ? AND plan_until < ? AND COALESCE(plan_noticed, 0) = 0 AND deleted_at IS NULL LIMIT 100', now(), now() + 3 * DAY)
  for (const u of rows) {
    const { changes } = await q.run('UPDATE users SET plan_noticed = 1 WHERE id = ? AND COALESCE(plan_noticed, 0) = 0', u.id)
    if (!changes || !u.email) continue
    const mail = noticeEmail({ subject: 'Your VOIDAJ plan ends in 3 days', name: u.name, heading: 'Your plan is ending',
      paragraphs: [`Your ${PLANS.find((p) => p.id === u.plan)?.name || ''} plan ends on ${new Date(Number(u.plan_until)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. You won’t be charged again unless you choose to renew it, in Settings → Plan.`] })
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
    res.json({
      enabled: on, prices: paid, adDays: AD_DAYS, adReach: AD_REACH, promoDays: PROMO_DAYS,
      plans: PLANS.map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, benefits: p.benefits, month: paid[`plan_${p.id}_month`] || null, year: paid[`plan_${p.id}_year`] || null }))
        .filter((p) => p.month || p.year),
    })
  })

  app.post('/api/plans/checkout', requireAuth, async (req, res) => {
    const plan = PLANS.find((p) => p.id === req.body?.plan)
    const period = PERIODS[req.body?.period] ? req.body.period : null
    if (!plan || !period) return err(res, 400, 'Pick a plan, and a month or a year.')
    const amount = await priceOf(`plan_${plan.id}_${period}`)
    if (!amount) return err(res, 503, 'That plan isn’t on sale yet.')
    if (planOf(req.userRow)?.id === 'business' && plan.id === 'pro') return err(res, 400, 'You have Business Pro, which already includes everything in Pro.')
    if (await guard.over(`buy:${req.userId}`, { max: 20, windowMs: 3600000 })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`buy:${req.userId}`)
    try {
      const c = await checkout(req, { kind: 'plan', itemId: plan.id, amount, meta: { plan: plan.id, period }, back: '/settings/plan', label: `VOIDAJ ${plan.name}, one ${period}` })
      res.json(await c.start())
    } catch (e) { err(res, e.status || 500, e.message) }
  })
  app.get('/api/me/plan', requireAuth, async (req, res) => {
    const u = await selfUser(await getUserById(req.userId))
    const rows = await q.all("SELECT label, amount, fee, share, paid_at, reference FROM purchases WHERE user_id = ? AND status = 'paid' ORDER BY paid_at DESC LIMIT 50", req.userId)
    res.json({ plan: u.plan, planUntil: u.planUntil, user: u, purchases: rows.map((r) => ({ label: r.label, total: Number(r.amount) + Number(r.fee) + Number(r.share), paidAt: Number(r.paid_at), reference: r.reference })) })
  })

  // ── Admin → Prices & Plans ──
  const view = async (req) => ({
    founder: isFounder(req.userRow), enabled: paymentsReady(), items: PRICE_ITEMS, prices: await allPrices(), plans: PLANS, adDays: AD_DAYS, adReach: AD_REACH,
    subscribers: Object.fromEntries((await q.all('SELECT plan, COUNT(*)::int AS n FROM users WHERE plan_until > ? AND deleted_at IS NULL GROUP BY plan', now())).map((r) => [r.plan, r.n])),
  })
  app.get('/api/admin/prices', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  // { prices: { ad_city_7: '5,000', plan_pro_month: '' } }: '' takes a price off.
  app.put('/api/admin/prices', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return err(res, 403, 'Only founders can change prices.')
    const input = req.body?.prices && typeof req.body.prices === 'object' ? req.body.prices : {}
    const changes = []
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
}
