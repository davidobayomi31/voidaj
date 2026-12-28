// ── Codes, credit for unused time, and renewals (Nuel, Dec 24 and 27) ──
//   • Discount codes, once per account.
//   • Moving up: what's left of the plan you paid for comes off the price.
//   • Automatic renewal, only for people who ticked a box that says how much
//     and when. "Individual purchases should not automatically renew unless
//     the user explicitly authorizes recurring billing."
//   • Plans the team gives for free.
// Nothing here may charge someone twice: one attempt at a time, and when we
// can't tell whether a charge went through, Paystack is asked before anything
// else happens (`charging` below). A price above the one they agreed to is
// never charged.
import crypto from 'crypto'
import q, { getUserById, transaction, confirmNeeded } from './db.js'
import { requireAuth } from './auth.js'
import { isFounder, audit } from './founder.js'
import * as guard from './guard.js'
import { noticeEmail } from './email-templates.js'
import { catalogue } from './plans.js'
import { activePlan, addPlanTime } from './plan-time.js'
import { paySafety } from './pay-safety.js'
import { paymentsReady, paystack, cardOf } from './payments.js'
import { priceText, currencyOf } from './countries.js'
import { switchedOff, offWords } from './site-switches.js'
import { raiseFlag } from './job-safety.js'
import { notice } from './dec18.js'
import { takesOff, LEAST, CODE_FOR } from '../src/codeMath.js'

const now = () => Date.now()
const DAY = 86400000
const HOUR = 3600000
const DAYS = { month: 30, year: 365 }
const uid = (p) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const json = (v, or = {}) => { try { return JSON.parse(v || '') ?? or } catch { return or } }
const date = (t) => new Date(Number(t)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
const stop = (message, status = 400, code) => { throw Object.assign(new Error(message), { status, code }) }
const say = async (userId, subject, paragraphs) => {
  await notice(userId, { title: subject, body: paragraphs[0], link: '/settings/plan', email: false })
  const u = await getUserById(userId)
  if (!u?.email) return
  const mail = noticeEmail({ subject, name: u.name, heading: subject, paragraphs })
  guard.sendMail(u.email, mail.subject, mail.text, mail.html).catch(() => {})
}

// ── Codes ──
const tidy = (v) => String(v ?? '').toUpperCase().replace(/\s+/g, '').slice(0, 30)
const codeOut = (c) => ({ code: c.code, percent: c.percent, amount: Number(c.amount) || 0, covers: json(c.covers, []), plans: json(c.plans, []) })
const HOLD = HOUR // how long a checkout keeps its place in a limited code
// Whether this person can use it on this. Throws with what to say.
async function readCode(user, text, { kind, itemId } = {}, t = q, lock = false) {
  if (await switchedOff('codes')) stop(await offWords('codes'), 503)
  const c = await t.get(`SELECT * FROM discount_codes WHERE code = ?${lock ? ' FOR UPDATE' : ''}`, tidy(text))
  if (!c || !c.active || (c.starts_at && now() < c.starts_at)) stop('We don’t know that code. Check the spelling.', 404)
  if (c.ends_at && now() >= c.ends_at) stop('That code has ended.', 410)
  if (confirmNeeded() && !user.email_confirmed_at) stop('Confirm your email first, then use the code.', 403)
  const used = await t.get('SELECT * FROM code_uses WHERE code_id = ? AND user_id = ?', c.id, user.id)
  if (used?.status === 'used') stop('You’ve already used that code.', 409)
  if (c.first_only && await t.get("SELECT 1 AS x FROM purchases WHERE user_id = ? AND status = 'paid' AND kind IN ('plan', 'addon', 'slot') LIMIT 1", user.id)) stop('That code is for a first purchase.', 409)
  if (c.most) {
    const { n } = await t.get("SELECT COUNT(*)::int AS n FROM code_uses WHERE code_id = ? AND user_id <> ? AND (status = 'used' OR at > ?)", c.id, user.id, now() - HOLD)
    if (n >= c.most) stop('That code has all been used.', 410)
  }
  if (kind) {
    const out = codeOut(c)
    if (!out.covers.includes(kind) || (kind === 'plan' && out.plans.length && !out.plans.includes(itemId))) stop('That code isn’t for this.')
  }
  return c
}
// For checkout() in pricing.js: what the code takes off, then its place kept
// for this purchase, in the same step that writes the purchase down.
export async function codeFor(user, text, { kind, itemId, amount, currency }) {
  // Counted before looking, so codes can't be guessed at speed.
  if (await guard.over(`code:${user.id}`, { max: 20, windowMs: HOUR })) stop('That’s a lot of codes. Try again in an hour.', 429)
  await guard.record(`code:${user.id}`)
  if (currency !== 'NGN') stop('Codes only work in naira for now.')
  const c = await readCode(user, text, { kind, itemId })
  const off = takesOff({ percent: c.percent, amount: Number(c.amount) }, amount)
  if (off <= 0) stop('That code doesn’t take anything off this.')
  return { id: c.id, code: c.code, off, hold: async (t, purchaseId) => {
    await readCode(user, text, { kind, itemId }, t, true)
    await t.run("INSERT INTO code_uses (code_id, user_id, purchase_id, off, status, at) VALUES (?, ?, ?, ?, 'held', ?) ON CONFLICT (code_id, user_id) DO UPDATE SET purchase_id = excluded.purchase_id, off = excluded.off, at = excluded.at", c.id, user.id, purchaseId, off, now())
  } }
}
export const dropHold = (purchaseId) => q.run("DELETE FROM code_uses WHERE purchase_id = ? AND status = 'held'", purchaseId)
// Paid: the code is spent. False when it had been already, through another
// checkout left open. They paid, so they still get what they bought.
export const spendCode = async (t, p, code) => (await t.run(`INSERT INTO code_uses (code_id, user_id, purchase_id, off, status, at) VALUES (?, ?, ?, ?, 'used', ?)
  ON CONFLICT (code_id, user_id) DO UPDATE SET status = 'used', purchase_id = excluded.purchase_id, off = excluded.off, at = excluded.at WHERE code_uses.status <> 'used'`, code.id, p.user_id, p.id, code.off, now())).changes > 0
// The same card behind the same code on two accounts is worth a look.
export async function codePaid(p, code, first, data) {
  if (!first) await raiseFlag({ userId: p.user_id, kind: 'code_twice', detail: `The code ${code.code} was paid with twice (${p.reference}).` })
  const card = data?.authorization?.signature
  if (!card) return
  await q.run('UPDATE code_uses SET card = ? WHERE code_id = ? AND user_id = ?', String(card).slice(0, 80), code.id, p.user_id)
  const other = await q.get("SELECT user_id FROM code_uses WHERE code_id = ? AND card = ? AND user_id <> ? AND status = 'used' LIMIT 1", code.id, String(card).slice(0, 80), p.user_id)
  if (other) await raiseFlag({ userId: p.user_id, otherId: other.user_id, kind: 'shared_card', detail: `The code ${code.code} was used on two accounts with the same card.` })
}

// ── Time left, and what it's worth ──
// While a failed renewal is being retried the plan stays on for a few days
// (grace). Those days aren't paid for, so they never count as time left.
const renewalOf = (userId, t = q, lock = false) => t.get(`SELECT * FROM plan_renewals WHERE user_id = ?${lock ? ' FOR UPDATE' : ''}`, userId)
const paidRow = (row, r) => (r?.grace_from && row.plan === r.plan ? { ...row, plan_until: Number(r.grace_from) } : row)
// What moving up to `to` would take off its price, in hundredths. Worked out
// from what they really paid; a plan the team gave them is worth nothing.
export async function creditFor(row, to, price, currency) {
  const { plans } = await catalogue()
  const rank = (id) => plans.find((p) => p.id === id)?.rank ?? 0
  const a = activePlan(paidRow(row, await renewalOf(row.id)))
  if (!a.plan || a.plan === to || rank(to) <= rank(a.plan)) return null
  const [bought, given] = await Promise.all([
    q.all("SELECT amount, meta, paid_at AS at FROM purchases WHERE user_id = ? AND kind = 'plan' AND item_id = ? AND status = 'paid' AND currency = ? ORDER BY paid_at DESC LIMIT 60", row.id, a.plan, currency),
    q.all('SELECT days, at FROM plan_gifts WHERE user_id = ? AND plan = ? ORDER BY at DESC LIMIT 60', row.id, a.plan),
  ])
  const spans = [...bought.map((p) => { const m = json(p.meta); return { at: p.at, ms: (DAYS[m.period] || 30) * DAY, worth: Number(p.amount) + (m.credit?.amount || 0) } }), ...given.map((g) => ({ at: g.at, ms: g.days * DAY, worth: 0 }))].sort((x, y) => y.at - x.at)
  const ms = a.until - now()
  let left = ms, worth = 0
  // The latest bought is the last to be used up.
  for (const s of spans) { if (left <= 0) break; const n = Math.min(left, s.ms); worth += (s.worth * n) / s.ms; left -= n }
  const amount = Math.min(Math.floor(worth / 100) * 100, price - LEAST)
  return amount > 0 ? { plan: a.plan, ms, amount, price } : null
}

// What a paid plan does to someone's time (`fulfil` in pricing.js).
export async function givePlan(t, p, meta) {
  const row = await t.get('SELECT plan, plan_until, plan_queue FROM users WHERE id = ? FOR UPDATE', p.user_id)
  const r = await renewalOf(p.user_id, t, true)
  const { plans } = await catalogue()
  const rank = (id) => plans.find((x) => x.id === id)?.rank ?? 0
  let u = paidRow(row, r)
  // Paid during the extra days: the new time starts where the old time ended.
  const at = u !== row && meta.plan === row.plan ? Math.min(now(), Number(r.grace_from) - 1) : now()
  let ms = DAYS[meta.period] * DAY
  const c = meta.credit
  if (c) {
    // The time they swapped for a lower price goes. If less of it is left than
    // when the price was worked out (the checkout sat open, or was paid
    // twice), the new time is shorter by the same worth.
    const a = activePlan(u, at)
    const left = a.plan === c.plan ? a.until - at : 0
    const gone = Math.min(left, c.ms)
    ms -= Math.round(ms * (c.amount / c.price) * (1 - gone / c.ms))
    if (gone) u = { ...u, plan: a.plan, plan_until: a.until - gone, plan_queue: JSON.stringify(a.queue) }
  }
  // More of the same is added to the end, a higher plan starts now and a
  // lower one waits its turn (server/plan-time.js).
  const next = addPlanTime(u, meta.plan, ms, rank, at)
  await t.run('UPDATE users SET plan = ?, plan_until = ?, plan_queue = ?, plan_currency = ?, plan_noticed = 0, plan_cancelled = 0 WHERE id = ?', next.plan, next.until, JSON.stringify(next.queue), p.currency, p.user_id)
  // Renewing the old plan as well would charge for two.
  if (r) await t.run(`UPDATE plan_renewals SET grace_from = NULL, tries = 0, error = '', reminded_at = NULL, next_at = NULL${r.plan !== meta.plan ? ", status = 'off'" : ''} WHERE user_id = ?`, p.user_id)
}

// ── Renewal ──
const cardWords = (r) => `${r.brand || 'Card'} ••${r.last4}`
export const renewalWords = (plan, period, price, currency) => `Renew ${plan} by itself every ${period} for ${priceText(price, currency)}, on this card, until I turn it off.`
const saveRenewal = (userId, { plan, period, amount, currency, words, auth, email }) => q.run(`INSERT INTO plan_renewals (user_id, plan, period, amount, currency, authorization_code, email, brand, last4, status, words, agreed_at, tries, error)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'on', ?, ?, 0, '') ON CONFLICT (user_id) DO UPDATE SET plan = excluded.plan, period = excluded.period, amount = excluded.amount, currency = excluded.currency,
  authorization_code = excluded.authorization_code, email = excluded.email, brand = excluded.brand, last4 = excluded.last4, status = 'on', words = excluded.words, agreed_at = excluded.agreed_at, tries = 0, error = '', reminded_at = NULL, next_at = NULL
  WHERE plan_renewals.status <> 'charging'`, userId, plan, period, amount, currency, auth.code, email, auth.brand, auth.last4, words, now())
// They ticked the box when they paid. Only a card the bank lets us keep.
export async function renewalAgreed(p, meta, data) {
  const a = data?.authorization
  if (!a?.authorization_code || !a.reusable) return say(p.user_id, 'Your plan won’t renew by itself', ['Your payment went through, but it can’t be used for automatic renewal. Your plan ends on its date unless you pay again.'])
  await saveRenewal(p.user_id, { plan: meta.plan, period: meta.period, amount: meta.renew.amount, currency: p.currency, words: meta.renew.words, email: data.customer?.email || '', auth: { code: a.authorization_code, brand: String(a.card_type || a.brand || 'Card').trim(), last4: a.last4 || '' } })
}
// Off means off straight away. Extra days from a failed payment end with it,
// because they were only there while we kept trying.
export async function stopRenewal(userId, why = '') {
  return transaction(async (t) => {
    const u = await t.get('SELECT plan FROM users WHERE id = ? FOR UPDATE', userId)
    const r = await renewalOf(userId, t, true)
    if (!r || r.status === 'off') return false
    // One is with the bank right now: it's sorted out first, then stays off.
    if (r.status === 'charging') { await t.run('UPDATE plan_renewals SET stop_after = 1 WHERE user_id = ?', userId); return true }
    if (r.grace_from && u?.plan === r.plan) await t.run('UPDATE users SET plan_until = LEAST(plan_until, ?) WHERE id = ?', r.grace_from, userId)
    await t.run("UPDATE plan_renewals SET status = 'off', grace_from = NULL, error = ? WHERE user_id = ?", why, userId)
    return true
  })
}
export const renewalOut = (r) => (r && r.status !== 'off' && !r.stop_after ? { plan: r.plan, period: r.period, amount: Number(r.amount), currency: r.currency, card: cardWords(r), charging: r.status === 'charging', paidUntil: r.grace_from ? Number(r.grace_from) : null, error: r.error || '' } : null)
export const myRenewal = async (userId) => renewalOut(await renewalOf(userId))
export const beingCharged = async (userId) => (await renewalOf(userId))?.status === 'charging'
export const cardLine = async (userId) => { const c = await cardOf(userId); return c ? cardWords(c) : null }

// The next time to try, or giving up, after the bank said no.
async function refused(r, why) {
  const { grace } = await paySafety()
  const done = await transaction(async (t) => {
    const u = await t.get('SELECT plan, plan_until FROM users WHERE id = ? FOR UPDATE', r.user_id)
    const x = await renewalOf(r.user_id, t, true)
    if (x?.status !== 'charging' || x.reference !== r.reference) return null
    const { changes } = await t.run("UPDATE purchases SET status = 'failed' WHERE reference = ? AND status IN ('pending', 'expired')", r.reference)
    // Paystack told us it was paid in the meantime: that's the truth.
    if (!changes) { await t.run("UPDATE plan_renewals SET status = CASE WHEN stop_after = 1 THEN 'off' ELSE 'on' END, stop_after = 0 WHERE user_id = ?", r.user_id); return null }
    const from = Number(x.grace_from) || Number(u.plan_until)
    const end = from + grace * DAY
    const next = now() + DAY
    const over = !!x.stop_after || next >= end + HOUR
    const same = u.plan === x.plan
    if (over) {
      if (same) await t.run('UPDATE users SET plan_until = LEAST(plan_until, ?) WHERE id = ?', x.stop_after ? from : end, r.user_id)
      await t.run("UPDATE plan_renewals SET status = 'off', stop_after = 0, grace_from = NULL, error = ? WHERE user_id = ?", clip(why, 200), r.user_id)
    } else {
      if (same) await t.run('UPDATE users SET plan_until = GREATEST(plan_until, ?) WHERE id = ?', end, r.user_id)
      await t.run("UPDATE plan_renewals SET status = 'on', tries = tries + 1, grace_from = ?, next_at = ?, error = ? WHERE user_id = ?", from, next, clip(why, 200), r.user_id)
    }
    return { over, end, first: !x.tries, quiet: !!x.stop_after }
  })
  if (!done || done.quiet) return
  const name = (await catalogue()).plans.find((p) => p.id === r.plan)?.name || 'plan'
  if (done.over) await say(r.user_id, `Your ${name} plan didn’t renew`, [`We couldn’t take the payment from ${cardWords(r)}, so automatic renewal is off and we won’t try again. Nothing you made is deleted.`, 'You can start the plan again any time in Settings → Subscription & Plans.'])
  else if (done.first) await say(r.user_id, `We couldn’t renew your ${name} plan`, [`${cardWords(r)} was refused${why ? `: ${clip(why, 120)}` : ''}. You keep your plan until ${date(done.end)} while we try again once a day.`, 'You can also pay another way, or turn renewal off, in Settings → Subscription & Plans.'])
}
async function went(r, data, settle) {
  const out = await settle(r.reference, data)
  if (!out?.ok) { console.error('[renewal] paid but not settled', r.reference); return }
  await q.run("UPDATE plan_renewals SET status = CASE WHEN stop_after = 1 OR status = 'off' THEN 'off' ELSE 'on' END, stop_after = 0 WHERE user_id = ? AND reference = ?", r.user_id, r.reference)
}
const NO = ['failed', 'abandoned', 'reversed']
export async function renewPlans({ priceOf, settle }) {
  if (!paymentsReady()) return
  // First, any charge whose answer never came. This runs even while renewals
  // are switched off, because the money may already have moved.
  for (const r of await q.all("SELECT * FROM plan_renewals WHERE status = 'charging' AND charging_at < ? LIMIT 50", now() - 10 * 60000)) {
    try {
      const d = await paystack(`/transaction/verify/${encodeURIComponent(r.reference)}`)
      if (d?.status === 'success') await went(r, d, settle)
      else if (NO.includes(d?.status)) await refused(r, d.gateway_response || '')
    } catch (e) {
      // Paystack has never heard of it, an hour on: it was never charged.
      if ([400, 404].includes(e.status) && r.charging_at < now() - HOUR) await refused(r, 'The payment didn’t reach the bank.')
    }
  }
  const s = await paySafety()
  if (s.stop || await switchedOff('renewals')) return
  const { plans, plansOn } = await catalogue()
  const rows = await q.all(`SELECT r.*, u.plan AS on_plan, u.plan_until, u.plan_cancelled FROM plan_renewals r JOIN users u ON u.id = r.user_id
    WHERE r.status = 'on' AND u.deleted_at IS NULL AND u.suspended_at IS NULL AND u.paused_at IS NULL AND u.plan_until < ? ORDER BY u.plan_until LIMIT 200`, now() + 3 * DAY)
  for (const r of rows) {
    const plan = plans.find((p) => p.id === r.plan)
    const name = plan?.name || 'plan'
    // Someone who has moved to something else, or left it to end long ago
    // (renewals were switched off for a while, say), is never charged.
    if (r.on_plan !== r.plan || r.plan_cancelled) {
      await stopRenewal(r.user_id)
      if (!r.plan_cancelled) await say(r.user_id, `Your ${name} plan won’t renew by itself`, ['You’ve moved to another plan, so automatic renewal is off. You haven’t been charged.'])
      continue
    }
    if (Number(r.plan_until) < now() - s.grace * DAY) {
      await stopRenewal(r.user_id, 'too late')
      await say(r.user_id, `Your ${name} plan has ended`, ['It didn’t renew in time, so automatic renewal is off. You haven’t been charged.'])
      continue
    }
    const price = plan?.onSale && plansOn ? await priceOf(`plan_${r.plan}_${r.period}`, r.currency) : null
    if (!price || price > Number(r.amount)) {
      await stopRenewal(r.user_id, 'price')
      await say(r.user_id, `Your ${name} plan won’t renew by itself`, [price ? `The price is now ${priceText(price, r.currency)}, more than the ${priceText(r.amount, r.currency)} you agreed to, so we won’t charge you. You keep your plan until ${date(r.grace_from || r.plan_until)}.` : `${name} isn’t on sale any more, so we won’t charge you. You keep it until ${date(r.grace_from || r.plan_until)}.`, 'You can turn renewal on again in Settings → Subscription & Plans.'])
      continue
    }
    // A reminder first, always, and at least a day before any charge.
    if (!r.reminded_at && !r.tries) {
      const { changes } = await q.run('UPDATE plan_renewals SET reminded_at = ? WHERE user_id = ? AND reminded_at IS NULL', now(), r.user_id)
      if (changes) await say(r.user_id, `Your ${name} plan renews soon`, [`We’ll charge ${cardWords(r)} ${priceText(price, r.currency)} around ${date(Math.max(Number(r.plan_until) - DAY, now() + DAY))} for another ${r.period}.`, 'If you don’t want that, turn it off before then in Settings → Subscription & Plans.'])
      continue
    }
    // They're paying for it by hand right now: don't take it twice.
    if (await q.get("SELECT 1 AS x FROM purchases WHERE user_id = ? AND kind = 'plan' AND status = 'pending' AND created_at > ? LIMIT 1", r.user_id, now() - HOUR)) continue
    if (r.tries ? Number(r.next_at) > now() : Number(r.plan_until) > now() + DAY || Number(r.reminded_at) > now() - 23 * HOUR) continue
    await charge(r, price, name, settle)
  }
}
async function charge(r, price, name, settle) {
  const reference = uid('vjr'), id = uid('buy')
  // Taken by one runner only, and the purchase written down first, so a
  // payment can always be traced and given.
  const mine = await transaction(async (t) => {
    const c = await t.run("UPDATE plan_renewals SET status = 'charging', reference = ?, charging_at = ? WHERE user_id = ? AND status = 'on' AND agreed_at = ? AND tries = ?", reference, now(), r.user_id, r.agreed_at, r.tries)
    if (!c.changes) return false
    await t.run(`INSERT INTO purchases (id, reference, user_id, kind, item_id, amount, fee, share, currency, status, label, meta, created_at) VALUES (?, ?, ?, 'plan', ?, ?, 0, 0, ?, 'pending', ?, ?, ?)`,
      id, reference, r.user_id, r.plan, price, r.currency, `VOIDAJ ${name}, one ${r.period} (renewal)`, JSON.stringify({ plan: r.plan, period: r.period, renewal: true }), now())
    return true
  })
  if (!mine) return
  const x = { ...r, reference }
  let d
  try {
    d = await paystack('/transaction/charge_authorization', { method: 'POST', body: { authorization_code: r.authorization_code, email: r.email, amount: price, currency: r.currency, reference, metadata: { purpose: 'plan', purchaseId: id, renewal: true } } })
  } catch (e) {
    // Our own key or too many requests: nothing reached the bank, and it isn't
    // the member's card. Put back, for the next run.
    if ([401, 403, 429].includes(e.status)) {
      await q.run("UPDATE purchases SET status = 'failed' WHERE id = ? AND status = 'pending'", id)
      await q.run("UPDATE plan_renewals SET status = CASE WHEN stop_after = 1 THEN 'off' ELSE 'on' END, stop_after = 0 WHERE user_id = ? AND reference = ? AND status = 'charging'", r.user_id, reference)
      console.error('[renewal] not sent', e.status, e.message)
      return
    }
    // A clear no from Paystack. Anything else (no answer, a server error) is
    // looked up on the next run before another try.
    if (e.status >= 400 && e.status < 500) await refused(x, e.message)
    return
  }
  if (d?.status === 'success') await went(x, d, settle)
  else if (NO.includes(d?.status)) await refused(x, d.gateway_response || '')
}

export function planMoneyRoutes(app, { requireAdmin, priceOf, currencyFor }) {
  const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra })
  // What a code gives, before paying.
  app.post('/api/codes/check', requireAuth, async (req, res) => {
    if (await guard.over(`code:${req.userId}`, { max: 20, windowMs: HOUR })) return err(res, 429, 'That’s a lot of codes. Try again in an hour.')
    await guard.record(`code:${req.userId}`)
    try { res.json({ code: codeOut(await readCode(req.userRow, req.body?.code)) }) } catch (e) { if (!e.status) throw e; err(res, e.status, e.message) }
  })
  // { on: true, period } uses the card saved in Settings → Payments.
  app.post('/api/plans/renewal', requireAuth, async (req, res) => {
    if (req.body?.on !== true) { await stopRenewal(req.userId); return res.json({ renewal: await myRenewal(req.userId) }) }
    if (await switchedOff('renewals')) return err(res, 503, await offWords('renewals'))
    const a = activePlan(req.userRow)
    const plan = (await catalogue()).plans.find((p) => p.id === a.plan)
    const period = DAYS[req.body.period] ? req.body.period : null
    if (!plan || !period) return err(res, 400, 'You need a plan first, then pick a month or a year.')
    const currency = currencyFor(req.userRow)
    const price = plan.onSale ? await priceOf(`plan_${plan.id}_${period}`, currency) : null
    if (!price) return err(res, 503, 'That plan isn’t on sale right now.')
    // The amount they saw is the amount they agree to.
    if (Number(req.body.amount) !== price) return err(res, 409, `The price is ${priceText(price, currency)}. Check it, then turn renewal on.`, { code: 'price_changed', price })
    const card = await cardOf(req.userId)
    if (!card) return err(res, 400, 'Add a card in Settings → Payments first.', { code: 'card_required' })
    if ((await renewalOf(req.userId))?.status === 'charging') return err(res, 409, 'A payment is going through right now. Try again in a few minutes.')
    await saveRenewal(req.userId, { plan: plan.id, period, amount: price, currency, words: renewalWords(plan.name, period, price, currency), email: card.email, auth: { code: card.authorization_code, brand: card.brand, last4: card.last4 } })
    await q.run('UPDATE users SET plan_cancelled = 0 WHERE id = ?', req.userId)
    res.json({ renewal: await myRenewal(req.userId) })
  })

  // ── Admin ──
  const founder = (req, res, next) => (isFounder(req.userRow) ? next() : err(res, 403, 'Only founders can change this.'))
  const view = async (req) => ({
    founder: isFounder(req.userRow), kinds: CODE_FOR,
    plans: (await catalogue()).plans.filter((p) => p.id !== 'basic').map((p) => ({ id: p.id, name: p.name })),
    codes: (await q.all(`SELECT c.*, COUNT(u.user_id) FILTER (WHERE u.status = 'used')::int AS used, COALESCE(SUM(u.off) FILTER (WHERE u.status = 'used'), 0) AS given FROM discount_codes c LEFT JOIN code_uses u ON u.code_id = c.id GROUP BY c.id ORDER BY c.created_at DESC`))
      .map((c) => ({ id: c.id, ...codeOut(c), most: c.most, firstOnly: !!c.first_only, starts: c.starts_at, ends: c.ends_at, on: !!c.active, note: c.note || '', used: c.used, given: Number(c.given) })),
    renewals: await q.get("SELECT COUNT(*) FILTER (WHERE status <> 'off')::int AS active, COUNT(*) FILTER (WHERE grace_from IS NOT NULL)::int AS failing FROM plan_renewals"),
    gifts: (await q.all('SELECT g.*, u.name, u.handle, b.name AS by_name FROM plan_gifts g LEFT JOIN users u ON u.id = g.user_id LEFT JOIN users b ON b.id = g.by_id ORDER BY g.at DESC LIMIT 50')).map((g) => ({ id: g.id, name: g.name || 'Former member', handle: g.handle || '', plan: g.plan, days: g.days, reason: g.reason, at: g.at, by: g.by_name || '' })),
  })
  app.get('/api/admin/codes', requireAuth, requireAdmin, async (req, res) => res.json(await view(req)))
  app.post('/api/admin/codes', requireAuth, requireAdmin, founder, async (req, res) => {
    const b = req.body || {}
    const code = tidy(b.code)
    if (!/^[A-Z0-9-]{4,30}$/.test(code)) return err(res, 400, 'A code is 4 to 30 letters and numbers.')
    const percent = Number(b.percent) || 0, amount = Math.round((Number(String(b.amount ?? '').replace(/,/g, '')) || 0) * 100)
    if (!percent === !amount) return err(res, 400, 'Pick a percentage or an amount, not both.')
    if (percent && (!Number.isInteger(percent) || percent < 1 || percent > 90)) return err(res, 400, 'A percentage from 1 to 90. To give a plan for free, use “Give a plan”.')
    if (amount && (amount < 10000 || amount > 1e10)) return err(res, 400, 'Enter an amount of ₦100 or more.')
    const covers = CODE_FOR.map(([k]) => k).filter((k) => b.covers?.includes?.(k))
    if (!covers.length) return err(res, 400, 'Pick what it’s for.')
    const known = (await catalogue()).plans.map((p) => p.id)
    const plans = (Array.isArray(b.plans) ? b.plans : []).filter((p) => known.includes(p) && p !== 'basic')
    const most = Number(b.most || 0), starts = Number(b.starts) || null, ends = Number(b.ends) || null
    if (!Number.isInteger(most) || most < 0 || most > 1e6) return err(res, 400, 'How many people can use it: a whole number, or 0 for no limit.')
    if (ends && (ends <= now() || (starts && ends <= starts))) return err(res, 400, 'It has to end later than that.')
    const { changes } = await q.run('INSERT INTO discount_codes (id, code, percent, amount, covers, plans, most, first_only, starts_at, ends_at, active, note, by_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT (code) DO NOTHING',
      uid('code'), code, percent, amount, JSON.stringify(covers), JSON.stringify(plans), most, b.firstOnly ? 1 : 0, starts, ends, clip(b.note, 160), req.userId, now())
    if (!changes) return err(res, 409, 'There’s already a code with that name.')
    await audit(q, req, 'codes.added', `${code}: ${percent ? `${percent}%` : priceText(amount, 'NGN')} off ${covers.join(', ')}`)
    res.json(await view(req))
  })
  // A code can only be switched on or off, so nobody's terms change halfway.
  app.put('/api/admin/codes/:id', requireAuth, requireAdmin, founder, async (req, res) => {
    const c = await q.get('UPDATE discount_codes SET active = ? WHERE id = ? RETURNING code', req.body?.on === true ? 1 : 0, String(req.params.id).slice(0, 40))
    if (!c) return err(res, 404, 'That code isn’t there any more.')
    await audit(q, req, req.body?.on === true ? 'codes.on' : 'codes.off', c.code)
    res.json(await view(req))
  })
  app.post('/api/admin/plan-gifts', requireAuth, requireAdmin, founder, async (req, res) => {
    const plans = (await catalogue()).plans
    const plan = plans.find((p) => p.id === req.body?.plan && p.id !== 'basic')
    const days = Number(req.body?.days)
    const reason = clip(req.body?.reason, 200)
    const who = clip(req.body?.who, 80).replace(/^@/, '')
    if (!plan || !Number.isInteger(days) || days < 1 || days > 730) return err(res, 400, 'Pick a plan, and from 1 to 730 days.')
    if (reason.length < 5) return err(res, 400, 'Say why, in a few words. It’s kept with the record.')
    const u = who && await q.get('SELECT id FROM users WHERE LOWER(handle) = LOWER(?) AND deleted_at IS NULL AND COALESCE(is_seed, 0) = 0', `@${who}`)
    if (!u) return err(res, 404, 'Nobody has that username.')
    await transaction(async (t) => {
      const row = await t.get('SELECT plan, plan_until, plan_queue, country, plan_currency FROM users WHERE id = ? FOR UPDATE', u.id)
      const next = addPlanTime(row, plan.id, days * DAY, (id) => plans.find((x) => x.id === id)?.rank ?? 0, now())
      await t.run('UPDATE users SET plan = ?, plan_until = ?, plan_queue = ?, plan_currency = COALESCE(plan_currency, ?), plan_noticed = 0 WHERE id = ?', next.plan, next.until, JSON.stringify(next.queue), currencyOf(row.country), u.id)
      await t.run('INSERT INTO plan_gifts (id, user_id, plan, days, reason, by_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)', uid('gift'), u.id, plan.id, days, reason, req.userId, now())
    })
    await notice(u.id, { title: `The VOIDAJ team gave you ${plan.name}`, body: `You have it for ${days} ${days === 1 ? 'day' : 'days'}, free. Nothing is charged when it ends.`, link: '/settings/plan' })
    await audit(q, req, 'plans.given', `${plan.name}, ${days} days, to @${who}: ${reason}`)
    res.json(await view(req))
  })
}
