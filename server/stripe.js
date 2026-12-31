// ── Stripe: cards and bank payouts for Canada and the US ─────────────
// David, Dec 24: Paystack can only pay African banks, so paid jobs in
// Canadian and US dollars go through Stripe. Same promise as Paystack: the
// worker gets the whole agreed price, VOIDAJ takes no cut.
//   - A poster saves a card on Stripe's own page. Nothing is charged.
//   - A worker adds their bank on Stripe's own page, which also checks who
//     they are. VOIDAJ never sees the bank or ID details.
//   - When the job is done the card is charged and Stripe sends the price to
//     the worker's account; only the processing fee stays behind to pay
//     Stripe ("destination charges").
//
// This file only talks to Stripe and remembers its ids. When to charge, and
// what a payment means for a job, stays in server/payments.js.
//
// Off until STRIPE_SECRET_KEY is set. STRIPE_WEBHOOK_SECRETS holds the
// signing secrets, separated by commas: Stripe needs one endpoint for our
// own account and one for connected accounts.
import crypto from 'crypto'
import q from './db.js'
import { STRIPE_COUNTRY, countryFor, up } from './pay-rules.js'
import { paymentsStopped, STOPPED } from './pay-safety.js'

const API = 'https://api.stripe.com/v1'
const VERSION = '2026-12-16.endive'
const env = (k) => (process.env[k] || '').trim()
const now = () => Date.now()

export const stripeReady = () => !!env('STRIPE_SECRET_KEY')
export const stripeCurrencies = () => (stripeReady() ? (env('STRIPE_CURRENCIES') || 'CAD,USD').split(',').map((c) => c.trim().toUpperCase()).filter((c) => STRIPE_COUNTRY[c]) : [])

// Stripe's standard card price in both countries: 2.9% + 30 cents.
export const stripeFee = (total) => Math.ceil((total * Number(env('STRIPE_FEE_PERCENT') || 2.9)) / 100) + Number(env('STRIPE_FEE_FLAT') || 30)

// ── Talking to Stripe ────────────────────────────────────────────────
// Stripe takes forms, with nested names: transfer_data[destination]=…
function form(body, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined || v === null) continue
    const name = prefix ? `${prefix}[${k}]` : k
    if (typeof v === 'object') form(v, name, out)
    else out.append(name, String(v))
  }
  return out
}
// `key` makes a repeat of the same request safe: Stripe answers it with the
// first result instead of doing it twice. An error with a `status` under 500
// is a definite no from Stripe; anything else leaves it unknown whether the
// request went through.
export async function stripe(path, { method = 'GET', body, key } = {}) {
  const fail = (message, extra) => Object.assign(new Error(message), extra)
  // The founders' emergency stop: nothing that takes money, or a card, starts.
  if (method === 'POST' && ['/payment_intents', '/checkout/sessions'].includes(path) && await paymentsStopped()) throw fail(STOPPED, { status: 503 })
  let r
  try {
    r = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${env('STRIPE_SECRET_KEY')}`, 'Stripe-Version': VERSION,
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body ? form(body).toString() : undefined,
      signal: AbortSignal.timeout(20000),
    })
  } catch { throw fail('The payment provider didn’t answer. Try again in a minute.') }
  const data = await r.json().catch(() => null)
  if (!r.ok || !data) {
    const e = data?.error || {}
    // Card errors are written for the cardholder. Others are for developers.
    if (e.type !== 'card_error') console.error('[stripe]', method, path.split('?')[0], r.status, e.type || '', e.code || '', e.message || '')
    throw fail(e.type === 'card_error' ? e.message : 'The payment provider couldn’t do that. Try again, or contact us if it keeps happening.',
      { code: e.code || '', status: r.status })
  }
  return data
}

// Stripe-Signature: t=…,v1=…  HMAC-SHA256 of "t.body", within five minutes.
export function stripeSignatureOk(raw, header, at = now()) {
  const secrets = env('STRIPE_WEBHOOK_SECRETS').split(',').map((s) => s.trim()).filter(Boolean)
  if (!raw || !header || !secrets.length) return false
  const parts = String(header).split(',').map((p) => p.trim().split('='))
  const t = parts.find(([k]) => k === 't')?.[1]
  if (!/^\d+$/.test(t || '') || Math.abs(at - Number(t) * 1000) > 5 * 60 * 1000) return false
  const given = parts.filter(([k]) => k === 'v1').map(([, v]) => Buffer.from(v || ''))
  return secrets.some((s) => {
    const want = Buffer.from(crypto.createHmac('sha256', s).update(`${t}.`).update(raw).digest('hex'))
    return given.some((g) => g.length === want.length && crypto.timingSafeEqual(g, want))
  })
}

// Stripe repeats a first answer for a day, a refusal too. Double taps should
// be caught, but someone trying again later should get a fresh go.
const soon = (key) => `${key}-${Math.floor(now() / 600_000)}`

// ── Cards ────────────────────────────────────────────────────────────
export async function stripeCardOf(userId) {
  const c = await q.get('SELECT * FROM stripe_cards WHERE user_id = ?', userId)
  return c?.payment_method ? c : null
}
async function customerFor(user) {
  const had = await q.get('SELECT customer_id FROM stripe_cards WHERE user_id = ?', user.id)
  if (had) return had.customer_id
  const c = await stripe('/customers', { method: 'POST', body: { email: user.email, metadata: { userId: user.id } }, key: soon(`cus-${user.id}`) })
  await q.run('INSERT INTO stripe_cards (user_id, customer_id, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING', user.id, c.id, now())
  return (await q.get('SELECT customer_id FROM stripe_cards WHERE user_id = ?', user.id)).customer_id
}
const withRef = (url, reference) => `${url}${url.includes('?') ? '&' : '?'}reference=${encodeURIComponent(reference)}`

// Stripe's page for saving a card. Nothing is charged.
export async function startCard(user, { reference, back, cancel }) {
  return stripe('/checkout/sessions', {
    method: 'POST', key: reference,
    body: { mode: 'setup', customer: await customerFor(user), payment_method_types: ['card'], client_reference_id: reference, success_url: withRef(back, reference), cancel_url: cancel },
  })
}
// The card behind a finished page, saved. Null if they didn't finish.
export async function finishCard(userId, sessionId, reference) {
  const s = await stripe(`/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=setup_intent.payment_method`)
  const pm = s.setup_intent?.payment_method
  if (s.status !== 'complete' || s.client_reference_id !== reference || s.setup_intent?.status !== 'succeeded' || !pm?.card) return null
  const old = await stripeCardOf(userId)
  await q.run('UPDATE stripe_cards SET payment_method = ?, brand = ?, last4 = ?, exp = ?, country = ?, signature = ? WHERE user_id = ? AND customer_id = ?',
    pm.id, pm.card.brand || 'Card', pm.card.last4 || '', `${String(pm.card.exp_month).padStart(2, '0')}/${String(pm.card.exp_year).slice(-2)}`, pm.card.country || '',
    pm.card.fingerprint ? `stripe:${pm.card.fingerprint}` : null, userId, typeof s.customer === 'string' ? s.customer : s.customer?.id)
  if (old && old.payment_method !== pm.id) forgetCard(old)
  return stripeCardOf(userId)
}
const forgetCard = (c) => stripe(`/payment_methods/${encodeURIComponent(c.payment_method)}/detach`, { method: 'POST' }).catch(() => {})
export async function removeStripeCard(userId) {
  const c = await stripeCardOf(userId)
  if (!c) return
  await q.run('UPDATE stripe_cards SET payment_method = NULL, brand = NULL, last4 = NULL, exp = NULL, country = NULL, signature = NULL WHERE user_id = ?', userId)
  await forgetCard(c)
}
// Someone deleted their VOIDAJ account: Stripe forgets them as a customer.
export const deleteCustomer = (customerId) => stripe(`/customers/${encodeURIComponent(customerId)}`, { method: 'DELETE' }).catch(() => {})

// ── Bank accounts ────────────────────────────────────────────────────
export const stripeAccountOf = (userId) => q.get('SELECT * FROM stripe_accounts WHERE user_id = ?', userId)
// Shaped like a Paystack payout account, for the checks in job-safety.js.
export async function stripePayoutOf(userId, currency) {
  const a = await stripeAccountOf(userId)
  return a?.ready && a.country === countryFor(currency) ? { account_id: a.account_id, bank_name: a.bank_name || '', last4: a.last4 || '', account_name: '', account_hash: null } : null
}

// Stripe's page for adding a bank account and proving who you are.
export async function startAccount(user, country, base) {
  let a = await stripeAccountOf(user.id)
  if (a && a.country !== country) {
    if (a.submitted) throw Object.assign(new Error('You already have a bank account in another country. Contact us to change country.'), { status: 400 })
    await q.run('DELETE FROM stripe_accounts WHERE user_id = ?', user.id)
    a = null
  }
  if (!a) {
    const made = await stripe('/accounts', {
      method: 'POST', key: soon(`acct-${user.id}-${country}`),
      body: {
        country, email: user.email, business_type: 'individual', metadata: { userId: user.id },
        controller: { losses: { payments: 'application' }, fees: { payer: 'application' }, stripe_dashboard: { type: 'express' } },
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
        business_profile: { product_description: 'Paid jobs found on VOIDAJ' },
      },
    })
    await q.run('INSERT INTO stripe_accounts (user_id, account_id, country, ready, submitted, created_at) VALUES (?, ?, ?, 0, 0, ?) ON CONFLICT (user_id) DO NOTHING', user.id, made.id, country, now())
    a = await stripeAccountOf(user.id)
  }
  const link = await stripe('/account_links', {
    method: 'POST',
    body: { account: a.account_id, type: 'account_onboarding', refresh_url: `${base}/settings/payments?stripe=again`, return_url: `${base}/settings/payments?stripe=back` },
  })
  return link.url
}
// What Stripe says about an account now. `became` is true the moment it can
// first be paid.
export async function syncAccount(accountId) {
  const row = await q.get('SELECT * FROM stripe_accounts WHERE account_id = ?', accountId)
  if (!row) return null
  const a = await stripe(`/accounts/${encodeURIComponent(accountId)}`)
  const ready = a.capabilities?.transfers === 'active' && a.payouts_enabled ? 1 : 0
  const bank = a.external_accounts?.data?.[0]
  await q.run('UPDATE stripe_accounts SET ready = ?, submitted = ?, country = ?, bank_name = COALESCE(?, bank_name), last4 = COALESCE(?, last4) WHERE account_id = ?',
    ready, a.details_submitted ? 1 : 0, a.country || row.country, bank?.bank_name || null, bank?.last4 || null, accountId)
  return { userId: row.user_id, became: !!ready && !row.ready }
}

// ── Charging ─────────────────────────────────────────────────────────
const split = (p, accountId, reference) => ({ application_fee_amount: Number(p.fee), transfer_data: { destination: accountId }, metadata: { purpose: 'job', kind: p.kind || 'job', jobId: p.job_id, paymentId: p.id, reference } })
const total = (p) => Number(p.amount) + Number(p.fee)
// A charge in the words server/payments.js uses for both companies.
const inShort = (i) => ({
  status: i?.status === 'succeeded' ? 'success' : ['processing', 'requires_capture'].includes(i?.status) ? 'pending' : 'failed',
  amount: Number(i?.amount_received || 0), currency: up(i?.currency), intentId: i?.id,
})

// The saved card, while the poster isn't here.
export async function chargeCard(p, card, accountId, reference) {
  try {
    return inShort(await stripe('/payment_intents', {
      method: 'POST', key: reference,
      body: {
        amount: total(p), currency: p.currency.toLowerCase(), customer: card.customer_id, payment_method: card.payment_method,
        payment_method_types: ['card'], off_session: true, confirm: true, ...split(p, accountId, reference),
      },
    }))
  } catch (e) {
    if (e.code === 'authentication_required') e.message = 'Your bank wants you to approve this payment. Use Pay another way.'
    throw e
  }
}
// "Pay another way": Stripe's page for this one payment.
export async function payPage(user, p, accountId, { reference, back, cancel, label }) {
  return stripe('/checkout/sessions', {
    method: 'POST', key: reference,
    body: {
      mode: 'payment', customer: await customerFor(user), payment_method_types: ['card'], client_reference_id: reference,
      line_items: [{ quantity: 1, price_data: { currency: p.currency.toLowerCase(), unit_amount: total(p), product_data: { name: label } } }],
      payment_intent_data: split(p, accountId, reference), success_url: withRef(back, reference), cancel_url: cancel,
    },
  })
}
// What became of one attempt (a row of job_payment_refs). A page that can
// still be paid is 'open', and one that never can be is 'closed'. Throws a
// 404 when Stripe never heard of the attempt.
export async function whatHappened(ref, payerId, intentId) {
  const never = () => Object.assign(new Error('Payment not found.'), { status: 404 })
  if (intentId || ref.intent_id) {
    const i = await stripe(`/payment_intents/${encodeURIComponent(intentId || ref.intent_id)}`)
    if (i.metadata?.reference !== ref.reference) throw never()
    return inShort(i)
  }
  if (ref.session_id) {
    const s = await stripe(`/checkout/sessions/${encodeURIComponent(ref.session_id)}?expand[]=payment_intent`)
    return s.status === 'open' ? { status: 'open' } : s.status === 'expired' ? { status: 'closed' } : inShort(s.payment_intent)
  }
  const c = await q.get('SELECT customer_id FROM stripe_cards WHERE user_id = ?', payerId)
  const list = c && await stripe(`/payment_intents?customer=${encodeURIComponent(c.customer_id)}&limit=50`)
  const i = list?.data.find((x) => x.metadata?.reference === ref.reference)
  if (!i) throw never()
  return inShort(i)
}
// Close an unfinished payment page so it can't be paid as well as the card.
export const closePage = (sessionId) => stripe(`/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, { method: 'POST' })
