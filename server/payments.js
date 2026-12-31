// ── Quick Job payments (Paystack) ────────────────────────────────────
// David, Nov 21: the worker gets 100% of the agreed price, VOIDAJ takes no
// cut and never holds the money. It works like Uber:
//   - A worker adds the bank account they want paying into. That becomes a
//     Paystack subaccount.
//   - A poster saves a card (a ₦50 check that is refunded; the bank can take
//     a few days to show it) before they can hire someone for a paid job.
//   - When the job is done the saved card is charged, split straight to the
//     worker's subaccount. If the poster marks it done, that happens at once.
//     If the worker marks it done, the poster confirms, asks for changes or
//     reports a problem; after 48 hours without any of those, it's charged
//     (the cron runs hourly, and reminds the poster 24 and 4 hours before).
//   - If the charge fails, the card is tried again a day and then two days
//     later (as Uber does), the poster can't hire again until it's paid, and
//     they get a Pay now link (any method).
// Paystack's processing fee is added on top for the poster, so the worker's
// share is exactly the agreed price and VOIDAJ nets nothing.
// A job can also have a part paid up front and a cancellation fee; each is
// its own row in job_payments ("kind"). The rules that keep both sides
// honest live in server/job-safety.js.
//
// Jobs in Canadian and US dollars follow the same rules through Stripe
// (server/stripe.js); the job's currency decides which company is used.
//
// Everything here is off until PAYSTACK_SECRET_KEY is set; without it jobs
// work as before (payment arranged between the two people).
import { sweepUploads, moveInlineMedia } from './storage.js'
import { keepActiveTick } from './dec18.js'
import crypto from 'crypto'
import q, { getUserById, transaction } from './db.js'
import { requireAuth } from './auth.js'
import { baseUrl } from './social.js'
import * as guard from './guard.js'
import { noticeEmail } from './email-templates.js'
import { paymentsStopped, paySafety, STOPPED } from './pay-safety.js'
import { accountHash, raiseFlag, eventsFor, logEvent, bankNameMatches, cleanLegalName, legalNameOk } from './job-safety.js'
import { STRIPE_COUNTRY, countryFor, priceHint, rulesFor, up } from './pay-rules.js'
import * as S from './stripe.js'

const API = 'https://api.paystack.co'
const env = (k) => (process.env[k] || '').trim()
const now = () => Date.now()
const uid = (p) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra })

export const paymentsReady = () => !!env('PAYSTACK_SECRET_KEY')
// Currencies the Paystack account can take. Nigeria-first: NGN.
export const payableCurrencies = () => (env('PAYSTACK_CURRENCIES') || 'NGN').split(',').map((c) => c.trim().toUpperCase()).filter(Boolean)
// A paid job in a currency we can take, while payments are switched on.
export const isPayable = (job) => anyPayments() && (job.opportunity || 'paid') === 'paid' && allCurrencies().includes(up(job.currency))
// Paid jobs work if either company is switched on. Tickets, plans and
// adverts are Paystack only, so they still ask paymentsReady().
export const anyPayments = () => paymentsReady() || S.stripeReady()
export const allCurrencies = () => (anyPayments() ? [...new Set([...(paymentsReady() ? payableCurrencies() : []), ...S.stripeCurrencies()])] : payableCurrencies())
export const providerOf = (currency) => (STRIPE_COUNTRY[up(currency)] && (S.stripeReady() || !payableCurrencies().includes(up(currency))) ? 'stripe' : 'paystack')

// The card check: ₦50, refunded once the card is saved.
const CARD_CHECK = 5000
const HOUR = 60 * 60 * 1000
// How long a worker-marked job waits for the poster before it is charged.
export const CONFIRM_MS = 48 * HOUR
// A failed charge is tried again this long after each failure, up to three
// tries in all.
const RETRY_AFTER = [24 * HOUR, 48 * HOUR]
export const MAX_ATTEMPTS = 3
const CODE_MS = 30 * 60 * 1000
const teamEmail = () => env('TEAM_NOTIFY_EMAIL') || env('ADS_NOTIFY_EMAIL') || 'hello@voidaj.com'
const KIND_LABEL = { job: '', upfront: ' (up-front part)', cancel_fee: ' (cancellation fee)', part: ' (part payment)' }
const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex')

// ── Money ────────────────────────────────────────────────────────────
// The agreed price is typed by hand ("₦35,000", "35000", "NGN 35,000.50").
// Anything else ("35k", "about 30") is refused rather than guessed at, so
// a card is never charged the wrong amount. Returns kobo, or null.
export function parseAmount(text, currency = 'NGN') {
  const { min, max } = rulesFor(currency)
  let s = String(text ?? '').trim().replace(/^(CA|C|US)(?=\$)/i, '')
  s = s.replace(/^[A-Za-z]{3}\s*/, '').replace(/\s*[A-Za-z]{3}$/, '').replace(/^[^0-9A-Za-z]+/, '').trim()
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(s)) return null
  const kobo = Math.round(Number(s.replace(/,/g, '')) * 100)
  return kobo >= min && kobo <= max ? kobo : null
}

// Paystack's local Nigerian card fee: 1.5% + ₦100, the ₦100 waived under
// ₦2,500, capped at ₦2,000. Confirm against the dashboard before going
// live; PAYSTACK_FEE_PERCENT / _FLAT / _CAP override it (flat and cap in kobo).
const feeRule = () => ({
  percent: Number(env('PAYSTACK_FEE_PERCENT') || 1.5),
  flat: Number(env('PAYSTACK_FEE_FLAT') || 10000),
  flatFrom: 250000,
  cap: Number(env('PAYSTACK_FEE_CAP') || 200000),
})
export function paystackFee(total) {
  const r = feeRule()
  return Math.min(Math.ceil((total * r.percent) / 100) + (total >= r.flatFrom ? r.flat : 0), r.cap)
}
// The fee to add on top so that, after Paystack takes its cut of the whole
// charge, the worker still gets exactly `amount`.
export function feeFor(amount, currency = 'NGN') {
  const cost = providerOf(currency) === 'stripe' ? S.stripeFee : paystackFee
  let fee = 0
  for (let i = 0; i < 30; i++) {
    const next = cost(amount + fee)
    if (next <= fee) break
    fee = next
  }
  return fee
}
export const money = (kobo, currency = 'NGN') => {
  try { return new Intl.NumberFormat('en-NG', { style: 'currency', currency, minimumFractionDigits: kobo % 100 ? 2 : 0 }).format(kobo / 100) } catch { return `${currency} ${(kobo / 100).toLocaleString('en-NG')}` }
}

// ── Paystack ─────────────────────────────────────────────────────────
export async function paystack(path, { method = 'GET', body } = {}) {
  // Every new charge goes through here, so the founders' emergency stop does too.
  if (method === 'POST' && path.startsWith('/transaction/') && await paymentsStopped()) throw Object.assign(new Error(STOPPED), { status: 503 })
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${env('PAYSTACK_SECRET_KEY')}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || data.status === false) {
    const e = new Error(data.message || 'The payment provider didn’t answer. Try again in a minute.')
    e.status = r.status
    throw e
  }
  return data.data
}

// The signature Paystack puts on every webhook: HMAC-SHA512 of the raw
// body with the secret key.
export const signatureOk = (raw, sig) => {
  if (!raw || !sig || !paymentsReady()) return false
  const want = crypto.createHmac('sha512', env('PAYSTACK_SECRET_KEY')).update(raw).digest('hex')
  const a = Buffer.from(want)
  const b = Buffer.from(String(sig))
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

// ── What we keep ─────────────────────────────────────────────────────
export const cardOf = (userId, currency = 'NGN') => (providerOf(currency) === 'stripe' ? S.stripeCardOf(userId) : q.get('SELECT * FROM payment_cards WHERE user_id = ?', userId))

// A payout change that has waited (48 hours, or as founders set it) becomes the account payments
// go to. Checked whenever the account is looked up, so it doesn't depend on
// the cron running.
async function applyChange(c) {
  const r = await q.run('UPDATE payout_changes SET applied_at = ?, account_number = NULL WHERE id = ? AND applied_at IS NULL AND cancelled_at IS NULL', now(), c.id)
  if (!r.changes) return
  const old = await q.get('SELECT subaccount_code FROM payout_accounts WHERE user_id = ?', c.user_id)
  // A change made before legal names were asked for keeps the one already saved.
  await q.run(`INSERT INTO payout_accounts (user_id, subaccount_code, bank_code, bank_name, account_name, last4, account_hash, legal_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET subaccount_code = EXCLUDED.subaccount_code, bank_code = EXCLUDED.bank_code, bank_name = EXCLUDED.bank_name,
      account_name = EXCLUDED.account_name, last4 = EXCLUDED.last4, account_hash = EXCLUDED.account_hash,
      legal_name = COALESCE(EXCLUDED.legal_name, payout_accounts.legal_name), created_at = EXCLUDED.created_at`,
  c.user_id, c.subaccount_code, c.bank_code, c.bank_name || '', c.account_name || '', c.last4 || '', c.account_hash || null, c.legal_name || null, now())
  // The old subaccount is switched off, so nothing can be paid into it.
  if (old?.subaccount_code && old.subaccount_code !== c.subaccount_code) {
    paystack(`/subaccount/${encodeURIComponent(old.subaccount_code)}`, { method: 'PUT', body: { active: false } }).catch(() => {})
  }
}
export async function payoutOf(userId, currency = 'NGN') {
  if (providerOf(currency) === 'stripe') return S.stripePayoutOf(userId, currency)
  const due = await q.all(`SELECT * FROM payout_changes WHERE user_id = ? AND confirmed_at IS NOT NULL AND applied_at IS NULL
    AND cancelled_at IS NULL AND effective_at <= ? ORDER BY created_at`, userId, now())
  for (const c of due) await applyChange(c)
  return q.get('SELECT * FROM payout_accounts WHERE user_id = ?', userId)
}
// A change that's waiting: for its code, or for the wait after it.
const pendingChange = (userId) => q.get(`SELECT * FROM payout_changes WHERE user_id = ? AND applied_at IS NULL AND cancelled_at IS NULL
  AND (confirmed_at IS NOT NULL OR code_expires > ?) ORDER BY created_at DESC LIMIT 1`, userId, now())

const cardOut = (c) => (c ? { brand: c.brand || 'Card', last4: c.last4 || '', exp: c.exp || '', bank: c.bank || '' } : null)
// Only ever sent to the member themselves (Settings → Payments).
const payoutOut = (p) => (p ? { bankName: p.bank_name || '', accountName: p.account_name || '', last4: p.last4 || '', legalName: p.legal_name || '' } : null)

// Worth a look for the team: the name the bank has on the account shares
// nothing with the member's legal name (or, if they haven't given one yet,
// their profile name).
async function checkBankName(userId, accountName, legalName, displayName) {
  if (!accountName || bankNameMatches(accountName, { legalName, displayName })) return
  const detail = legalName
    ? `Payout account name “${accountName}” doesn’t match the legal name they gave (“${legalName}”).`
    : `Payout account name “${accountName}” doesn’t match the profile name. They haven’t added a legal name yet.`
  await raiseFlag({ userId, kind: 'name_mismatch', detail })
}

async function mine(userId) {
  const [card, payout] = await Promise.all([cardOf(userId), payoutOf(userId)])
  const change = await pendingChange(userId)
  const [sCard, sAccount] = S.stripeReady() ? await Promise.all([S.stripeCardOf(userId), S.stripeAccountOf(userId)]) : []
  return {
    stripe: S.stripeReady() ? {
      countries: S.stripeCurrencies().map(countryFor), card: sCard ? { ...cardOut(sCard), country: sCard.country || '' } : null,
      payout: sAccount ? { country: sAccount.country, ready: !!sAccount.ready, submitted: !!sAccount.submitted, bankName: sAccount.bank_name || '', last4: sAccount.last4 || '' } : null,
    } : null,
    paystack: paymentsReady(),
    enabled: anyPayments(), currencies: allCurrencies(), payoutHours: (await paySafety()).payout, card: cardOut(card), payout: payoutOut(payout),
    pendingPayout: change ? {
      ...payoutOut(change), confirmed: !!change.confirmed_at, effectiveAt: change.effective_at || null,
      nameMatches: change.legal_name ? bankNameMatches(change.account_name, { legalName: change.legal_name }) : null,
    } : null,
  }
}

async function saveCard(userId, data) {
  const a = data?.authorization
  if (!a?.authorization_code || !a.reusable) return false
  await q.run(`INSERT INTO payment_cards (user_id, authorization_code, email, brand, last4, exp, bank, signature, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET authorization_code = EXCLUDED.authorization_code, email = EXCLUDED.email, brand = EXCLUDED.brand,
      last4 = EXCLUDED.last4, exp = EXCLUDED.exp, bank = EXCLUDED.bank, signature = EXCLUDED.signature, created_at = EXCLUDED.created_at`,
  userId, a.authorization_code, data.customer?.email || '', String(a.card_type || a.brand || 'Card').trim(), a.last4 || '',
  a.exp_month && a.exp_year ? `${a.exp_month}/${String(a.exp_year).slice(-2)}` : '', a.bank || '', a.signature || null, now())
  // The same card saved on another account is worth a look (one person with
  // two accounts, or a card that isn't theirs).
  if (a.signature) {
    const other = await q.get('SELECT user_id FROM payment_cards WHERE signature = ? AND user_id <> ? LIMIT 1', a.signature, userId)
    if (other) await raiseFlag({ userId, otherId: other.user_id, kind: 'shared_card', detail: 'The same card is saved on another VOIDAJ account.' })
  }
  return true
}

// ── One job's payments ───────────────────────────────────────────────
// The charge for the job itself. A round the poster sent back for changes
// ('reopened') no longer counts.
export const paymentFor = (jobId) => q.get("SELECT * FROM job_payments WHERE job_id = ? AND kind = 'job' AND status <> 'reopened' ORDER BY created_at DESC LIMIT 1", jobId)
// The other charges on a job: a part paid up front, a cancellation fee, and
// money paid on an earlier payment page before the price went up ('part').
export const extrasFor = (jobId) => q.all("SELECT * FROM job_payments WHERE job_id = ? AND kind <> 'job' ORDER BY created_at", jobId)

export const paidParts = (extras) => extras.filter((x) => x.kind === 'part' && x.status === 'paid').reduce((s, x) => s + Number(x.amount), 0)

export function paymentView(p, agreement, already = 0) {
  if (!p && !agreement?.amount) return null
  const amount = p ? Number(p.amount) : Math.max(0, Number(agreement.amount) - Number(agreement.upfront || 0) - already)
  const currency = p?.currency || agreement?.currency || 'NGN'
  const fee = p ? Number(p.fee) : feeFor(amount, currency)
  return {
    provider: providerOf(currency),
    id: p?.id || null, kind: p?.kind || 'job',
    status: p?.status || 'not_started', amount, fee, total: amount + fee, currency,
    label: { amount: money(amount, currency), fee: money(fee, currency), total: money(amount + fee, currency) },
    failure: p?.failure || '', paidAt: p?.paid_at || null,
    confirmBy: p?.status === 'awaiting' ? Number(p.created_at) + CONFIRM_MS : null,
    // When the card will be tried again by itself, after a failure.
    retryAt: p?.status === 'due' && p.next_try_at && (p.attempts || 0) < MAX_ATTEMPTS ? Number(p.next_try_at) : null,
  }
}

const sendTo = async (userId, email) => {
  const u = await getUserById(userId)
  if (u?.email) guard.sendMail(u.email, email.subject, email.text, email.html).catch(() => {})
}
const fmtWhen = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })

// What the team would show a bank if the poster disputes the charge: the
// agreement, the job's record and how the payment was triggered. Saved
// with the payment the moment it's paid.
async function evidenceFor(p, how) {
  const [agreement, events, photos] = await Promise.all([
    q.get('SELECT price, terms, created_at, accepted_at FROM job_agreements WHERE job_id = ?', p.job_id),
    eventsFor(p.job_id),
    q.get('SELECT COUNT(*)::int AS n FROM job_photos WHERE job_id = ?', p.job_id),
  ])
  return JSON.stringify({
    how, agreement: agreement ? { price: agreement.price, terms: agreement.terms, hiredAt: agreement.created_at, acceptedAt: agreement.accepted_at } : null,
    events: events.map((e) => ({ action: e.action, by: e.user_id, at: e.at, ip: e.ip })), photos: photos.n,
  })
}

// Money the team has to give back.
const dashboardOf = (currency) => (providerOf(currency) === 'stripe' ? 'the Stripe dashboard (tick the box that takes it back from the worker)' : 'the Paystack dashboard')
async function refundDue(p, kind, detail) {
  await raiseFlag({ userId: p.payer_id, otherId: p.payee_id, jobId: p.job_id, kind, detail })
  guard.sendMail(teamEmail(), `Refund needed on job ${p.job_id}`, `${detail}\n\nOpen Admin → Job disputes → Payment checks.`).catch(() => {})
}

async function markPaid(attempt, reference, how = 'card') {
  const { p, extra, over = 0 } = await transaction(async (t) => {
    await lockJob(t, attempt.job_id)
    await keepRef(t, { ...attempt, reference }, how)
    const seen = await t.run("UPDATE job_payment_refs SET status = 'paid', closed_at = ? WHERE reference = ? AND status <> 'paid'", now(), reference)
    if (!seen.changes) return {} // told about the same payment twice
    const ref = await t.get('SELECT * FROM job_payment_refs WHERE reference = ?', reference)
    const all = await t.all(`SELECT * FROM job_payments x WHERE job_id = ? AND ${GROUP} = ? ORDER BY created_at DESC`, attempt.job_id, groupOf(attempt))
    const own = all.find((x) => x.id === ref.payment_id)
    const whole = own.status === 'paid' ? own : all.find((x) => x.status === 'paid' && x.kind !== 'part')
    if (whole) return whole.reference === reference ? {} : { extra: true }
    const waiting = all.find((x) => [...CHARGEABLE, 'charging'].includes(x.status))
    const came = Number(ref.amount)
    let it = own
    let kind = own.kind || 'job'
    let over = 0
    if (waiting?.id === own.id) over = came - Number(own.amount) // the team may have lowered it since
    else if (waiting && came >= Number(waiting.amount)) {
      // Paid on a page opened before the work was sent back: it counts for
      // the charge that's waiting now.
      it = waiting
      over = came - Number(waiting.amount)
      await t.run('UPDATE job_payments SET reference = NULL WHERE id = ? AND reference = ?', own.id, reference)
      await t.run('UPDATE job_payment_refs SET payment_id = ? WHERE reference = ?', it.id, reference)
    } else if (waiting) {
      // The price went up after that page was opened: the rest stays owing.
      const rest = Number(waiting.amount) - came
      kind = 'part'
      await t.run('UPDATE job_payments SET amount = ?, fee = ? WHERE id = ?', rest, feeFor(rest, waiting.currency), waiting.id)
    } else {
      const job = await t.get('SELECT status FROM jobs WHERE id = ?', own.job_id)
      // Work still going on: it comes off the price when the job is done.
      // Otherwise nothing was owed any more.
      if (own.status === 'reopened' && ['in_progress', 'disputed'].includes(job?.status)) kind = 'part'
      else over = came
    }
    // Money that actually arrived is recorded even on a cancelled payment, so
    // the team can see it and refund it. The amount is what was really paid.
    await t.run("UPDATE job_payments SET status = 'paid', kind = ?, paid_at = ?, failure = '', next_try_at = NULL, how = ?, reference = ?, amount = ?, fee = ? WHERE id = ?",
      kind, now(), how, reference, ref.amount, ref.fee, it.id)
    return { p: { ...it, kind, amount: ref.amount, fee: ref.fee }, over }
  })
  // Two payments that were both under way. The team gives one back.
  if (extra) await refundDue(attempt, 'paid_twice', `A second payment of ${money(Number(attempt.amount) + Number(attempt.fee), attempt.currency)} arrived (reference ${reference}). Refund it in ${dashboardOf(attempt.currency)}.`)
  if (over > 0) await refundDue(attempt, 'overpaid', `${money(Number(attempt.amount), attempt.currency)} was paid (reference ${reference}), which is ${money(over, attempt.currency)} more than was owed by then. Refund ${money(over, attempt.currency)} in ${dashboardOf(attempt.currency)}.`)
  if (!p) return false
  await q.run('UPDATE job_payments SET evidence = ? WHERE id = ?', await evidenceFor(p, how), p.id).catch(() => {})
  await logEvent(null, p.job_id, 'paid', `${p.kind || 'job'} ${how}`)
  const job = await q.get('SELECT title FROM jobs WHERE id = ?', p.job_id)
  const [payer, payee] = await Promise.all([getUserById(p.payer_id), getUserById(p.payee_id)])
  const total = money(Number(p.amount) + Number(p.fee), p.currency)
  const amount = money(Number(p.amount), p.currency)
  const what = `“${job?.title || 'your job'}”${KIND_LABEL[p.kind] || ''}`
  const counts = p.kind === 'part' ? ['It counts towards the agreed price. Anything still owed is paid separately.'] : []
  await sendTo(p.payer_id, noticeEmail({
    subject: `Receipt: ${total} for ${what}`, name: payer?.name, heading: 'Payment sent',
    paragraphs: [`You paid ${total} for ${what}. ${payee?.name || 'The worker'} receives the full ${amount}; the rest is the card processing fee.`, ...counts],
    callout: { label: 'Reference', text: reference || p.reference || p.id },
  }))
  await sendTo(p.payee_id, noticeEmail({
    subject: `You’ve been paid ${amount}`, name: payee?.name, heading: 'You’ve been paid',
    paragraphs: [`${payer?.name || 'The poster'} paid ${amount} for ${what}. ${providerOf(p.currency) === 'stripe' ? 'Stripe sends it to your bank account on its next payout. A first payout can take a week or two; after that it’s usually a few working days.' : 'Paystack sends it to your bank account on its next payout, usually the next working day.'}`, ...counts],
  }))
  return true
}

async function markDue(p, failure) {
  // Each failure counts as a try; the card is tried again later by itself
  // (a day, then two days), unless that was the last try.
  const attempts = (p.attempts || 0) + 1
  const nextTry = attempts < MAX_ATTEMPTS ? now() + RETRY_AFTER[Math.min(attempts - 1, RETRY_AFTER.length - 1)] : null
  const r = await q.run("UPDATE job_payments SET status = 'due', failure = ?, was_due = 1, attempts = ?, next_try_at = ? WHERE id = ? AND status IN ('charging', 'pending', 'awaiting')",
    String(failure || '').slice(0, 200), attempts, nextTry, p.id)
  if (!r.changes) return
  await logEvent(null, p.job_id, 'charge_failed', String(failure || '').slice(0, 120))
  const job = await q.get('SELECT title FROM jobs WHERE id = ?', p.job_id)
  const [payer, payee] = await Promise.all([getUserById(p.payer_id), getUserById(p.payee_id)])
  const what = `“${job?.title || 'your job'}”${KIND_LABEL[p.kind] || ''}`
  await sendTo(p.payer_id, noticeEmail({
    subject: 'Your VOIDAJ job payment didn’t go through', name: payer?.name, heading: 'Payment didn’t go through',
    paragraphs: [
      `We couldn’t charge your saved card for ${what}. Open the job on VOIDAJ and use Pay another way, or make sure the card has enough money.`,
      nextTry ? `We’ll try your card again on ${fmtWhen(nextTry)}.` : 'We won’t try the card again.',
      'You can’t hire anyone new on VOIDAJ until this is paid.',
    ],
    callout: failure ? { label: 'What the bank said', text: String(failure).slice(0, 200) } : undefined,
  }))
  await sendTo(p.payee_id, noticeEmail({
    subject: `Your payment for “${job?.title || 'the job'}” is delayed`, name: payee?.name, heading: 'Payment delayed',
    paragraphs: [`${payer?.name || 'The poster'}’s card didn’t go through for ${what}. They’ve been asked to pay another way${nextTry ? ', and we’ll try the card again' : ''}. They can’t hire anyone else on VOIDAJ until you’re paid. If it isn’t sorted, report a problem on the job and the VOIDAJ team will follow it up.`],
  }))
}

// ── One charge per job ───────────────────────────────────────────────
// Every time a payment is sent to Paystack it gets its own reference, and
// all of them are kept in job_payment_refs. So:
//   - money that arrives on any of them is matched to its job;
//   - before a new charge starts, Paystack is asked what became of the
//     earlier ones, and nothing new starts until that's known;
//   - a payment page that's been opened holds the saved card back for a day,
//     because it can still be paid.
// One job's money is decided one request at a time, under a lock.
const CHECKOUT_HOLD = 24 * HOUR
// Long enough for a request that's still on its way to have arrived.
const SETTLE_MS = 2 * 60 * 1000
const CHARGEABLE = ['awaiting', 'due', 'pending']
// What Paystack calls a payment that took no money.
const NOTHING_TAKEN = ['failed', 'abandoned', 'reversed']
export const waitWords = ({ wait, until }) => ({
  checkout: 'You’ve already opened a payment page for this. Tap Pay another way to finish there, so you aren’t charged twice.',
  checking: 'We’re still checking your last payment with the bank. Try again in a few minutes.',
  old_price: `The payment page you opened earlier is for an old, higher price, so don’t pay on it. You can pay the new price with your card or another way from ${fmtWhen(until)}.`,
}[wait])
const lockJob = (t, jobId) => t.get('SELECT pg_advisory_xact_lock(hashtext(?))', `job-pay:${jobId}`)
const closeRef = (reference) => q.run("UPDATE job_payment_refs SET status = 'failed', closed_at = ? WHERE reference = ? AND status = 'open'", now(), reference)
// Every round of the job itself is one thing to pay for.
const GROUP = "CASE WHEN x.kind = 'part' THEN 'job' ELSE COALESCE(x.kind, 'job') END"
const groupOf = (p) => (p.kind === 'part' ? 'job' : p.kind || 'job')
const openRefs = (db, p) => db.all(`SELECT r.* FROM job_payment_refs r JOIN job_payments x ON x.id = r.payment_id
  WHERE x.job_id = ? AND ${GROUP} = ? AND r.status = 'open' ORDER BY r.created_at`, p.job_id, groupOf(p))
// Whether the poster has a page open that still holds their card back.
export const pageOpenFor = async (jobId) => (await openRefs(q, { job_id: jobId })).some((r) => r.how === 'checkout' && r.url && now() - Number(r.created_at) <= CHECKOUT_HOLD)
// Payments started before references were kept have theirs on the payment.
const keepRef = (db, p, how = 'checkout') => db.run(`INSERT INTO job_payment_refs (reference, payment_id, how, amount, fee, created_at) VALUES (?, ?, ?, ?, ?, 0)
  ON CONFLICT (reference) DO NOTHING`, p.reference, p.id, how, p.amount, p.fee)
const paymentByRef = async (reference) => (await q.get('SELECT p.* FROM job_payment_refs r JOIN job_payments p ON p.id = r.payment_id WHERE r.reference = ?', reference))
  || q.get('SELECT * FROM job_payments WHERE reference = ?', reference)
// Paystack answered, and the answer was no. Anything else (no answer, or an
// error on their side) leaves it unknown whether money moved.
const refused = (e) => e.message === STOPPED || (!!e.status && e.status < 500)

// What became of one attempt, from whichever company it went to, in the
// words Paystack uses: { status, amount, currency }.
async function lookUp(p, r, intentId) {
  if (providerOf(p.currency) !== 'stripe') return paystack(`/transaction/verify/${encodeURIComponent(r.reference)}`)
  const d = await S.whatHappened(r, p.payer_id, intentId)
  if (d.intentId) await q.run('UPDATE job_payment_refs SET intent_id = ? WHERE reference = ?', d.intentId, r.reference)
  return d
}

// Asks about this job's earlier attempts, and settles any that were paid.
// Gives back 'checking' while one of them is still undecided. Unlike
// Paystack's, a Stripe page can be closed for good, so an open one gives way
// to the card (or to a page for the new price) instead of holding it back.
async function checkEarlier(p, how) {
  if (p.reference) await keepRef(q, p)
  let wait = null
  for (const r of await openRefs(q, p)) {
    const settled = now() - Number(r.created_at) > SETTLE_MS
    // A payment page that was never handed to anyone can't be paid.
    if (r.how === 'checkout' && !r.url && Number(r.created_at) && settled) { await closeRef(r.reference); continue }
    let d
    try {
      d = await lookUp(p, r)
      if (d?.status === 'open' && !(how === 'checkout' && Number(r.amount) === Number(p.amount))) { await S.closePage(r.session_id); d = { status: 'closed' } }
    } catch (e) {
      if (e.status === 404 || (refused(e) && /not found/i.test(e.message))) {
        if (settled) await closeRef(r.reference)
        else if (r.how !== 'checkout') wait = 'checking'
      } else wait = 'checking'
      continue
    }
    if (d?.status === 'closed') await closeRef(r.reference)
    else if (d?.status === 'open') continue
    else if (d?.status === 'success') { if (!(await settle(r.reference, d)).ok) wait = 'checking' }
    else if (!NOTHING_TAKEN.includes(d?.status)) wait = 'checking'
    // A page that's been left can still be opened and paid, so it stays open.
    else if (r.how !== 'checkout') await closeRef(r.reference)
  }
  return wait
}

// Starts one attempt, if nothing else is under way for this job: gives back
// its new reference, the payment page that's already open, or what to wait for.
const claim = (paymentId, how, wait) => transaction(async (t) => {
  const first = await t.get('SELECT job_id FROM job_payments WHERE id = ?', paymentId)
  await lockJob(t, first.job_id)
  const p = await t.get('SELECT * FROM job_payments WHERE id = ?', paymentId)
  if (!CHARGEABLE.includes(p.status)) return { p }
  const page = how === 'checkout'
  let until = 0
  for (const r of await openRefs(t, p)) {
    if (r.how === 'checkout' && now() - Number(r.created_at) > CHECKOUT_HOLD) continue
    if (r.how !== 'checkout' || !r.url) { wait ||= 'checking'; continue }
    until = Math.max(until, Number(r.created_at) + CHECKOUT_HOLD)
    // A page for more than is owed now isn't one to send them to. One for
    // less is: what's left can be paid as soon as that has arrived.
    if (Number(r.amount) > Number(p.amount)) wait = 'old_price'
    else if (page) return { p, url: r.url }
    else wait ||= 'checkout'
  }
  if (wait) return { p, wait, until }
  const reference = uid('vjp')
  await t.run('INSERT INTO job_payment_refs (reference, payment_id, how, amount, fee, created_at) VALUES (?, ?, ?, ?, ?, ?)', reference, p.id, how, p.amount, p.fee, now())
  await t.run('UPDATE job_payments SET reference = ?, status = ? WHERE id = ?', reference, page ? p.status : 'charging', p.id)
  return { p: { ...p, reference, status: page ? p.status : 'charging' }, reference }
})

// Charge the poster's saved card, split straight to the worker. Only one
// attempt can run at a time (claim, above); anyone else stops. Gives back the
// payment row, and `wait` if an earlier payment has to be settled first.
// `started` runs once this attempt is the one going ahead.
export async function tryCharge(paymentId, how = 'card', { started } = {}) {
  const row = () => q.get('SELECT * FROM job_payments WHERE id = ?', paymentId)
  const before = await row()
  if (!before || !CHARGEABLE.includes(before.status)) return { row: before }
  // Automatic charges wait out a stop instead of being counted as failed.
  if (how === 'auto' && await paymentsStopped()) return { row: before }
  const { p, reference, wait, until } = await claim(paymentId, how, await checkEarlier(before, how))
  if (wait) {
    // Nobody is there to try these again, so the hourly run does.
    if (how === 'team' || p.status === 'pending') {
      await q.run(`UPDATE job_payments SET status = 'due', failure = ?, next_try_at = ?, attempts = LEAST(COALESCE(attempts, 0), ${MAX_ATTEMPTS - 1}) WHERE id = ? AND status IN ('awaiting', 'due', 'pending')`,
        wait === 'checking' ? 'We’re still checking an earlier payment with the bank.' : 'A payment page opened earlier can still be paid.', until || now() + HOUR, p.id)
    }
    return { row: await row(), wait, until: until || now() + HOUR }
  }
  if (!reference) return { row: await row() }
  await started?.()
  const [card, payout] = await Promise.all([cardOf(p.payer_id, p.currency), payoutOf(p.payee_id, p.currency)])
  if (!card || !payout) {
    await closeRef(reference)
    await markDue(p, card ? 'The worker hasn’t added a bank account yet.' : 'There is no saved card.')
    return { row: await row() }
  }
  try {
    const d = providerOf(p.currency) === 'stripe' ? await S.chargeCard(p, card, payout.account_id, reference) : await paystack('/transaction/charge_authorization', {
      method: 'POST',
      body: {
        authorization_code: card.authorization_code, email: card.email, amount: Number(p.amount) + Number(p.fee), currency: p.currency, reference,
        subaccount: payout.subaccount_code, transaction_charge: Number(p.fee), bearer: 'account',
        metadata: { purpose: 'job', kind: p.kind || 'job', jobId: p.job_id, paymentId: p.id },
      },
    })
    if (d?.intentId) await q.run('UPDATE job_payment_refs SET intent_id = ? WHERE reference = ?', d.intentId, reference)
    if (d?.status === 'success') await markPaid(p, reference, how)
    else {
      if (NOTHING_TAKEN.includes(d?.status)) await closeRef(reference)
      await markDue(p, d?.gateway_response || 'The card needs another check. Use Pay another way.')
    }
  } catch (e) {
    // No clear answer: ask what happened before calling it a failure. If it
    // did go through, it's marked paid here and markDue changes nothing.
    if (refused(e)) await closeRef(reference)
    else await checkEarlier(p).catch(() => {})
    await markDue(p, e.message)
  }
  return { row: await row() }
}
export const chargeSavedCard = async (paymentId, how) => (await tryCharge(paymentId, how)).row

// One charge of each kind per job, however many requests ask for it.
// `amountNow` works out what's owed once this request holds the lock.
const addPayment = (job, kind, currency, status, amountNow) => transaction(async (t) => {
  await lockJob(t, job.id)
  if (await t.get("SELECT 1 FROM job_payments WHERE job_id = ? AND COALESCE(kind, 'job') = ? AND status <> 'reopened' LIMIT 1", job.id, kind)) return null
  const amount = await amountNow(t)
  if (amount <= 0) return null
  const id = uid('jp')
  await t.run(`INSERT INTO job_payments (id, job_id, payer_id, payee_id, amount, fee, currency, status, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, job.id, job.poster_id, job.worker_id, amount, feeFor(amount, currency), currency, status, kind, now())
  return id
})

// A charge other than the job itself (the up-front part, a cancellation
// fee), made straight away.
export async function chargeExtra(job, kind, amount) {
  const id = await addPayment(job, kind, String(job.currency || 'NGN').toUpperCase(), 'pending', async (t) => {
    // Nothing goes up front on a job that has already been finished or cancelled.
    if (kind === 'upfront' && (await t.get('SELECT status FROM jobs WHERE id = ?', job.id))?.status !== 'in_progress') return 0
    return amount
  })
  return id ? chargeSavedCard(id) : null
}

// Called when a payable job is marked completed (server/jobs-flow.js).
// The poster marking it done is their go-ahead to charge; the worker
// marking it done waits for the poster (or 48 hours). What's charged is the
// price less any part paid up front.
export async function startJobPayment(job, agreement, byRole, { amount: override } = {}) {
  if (!agreement?.amount) return paymentFor(job.id)
  let over = 0
  const id = await addPayment(job, 'job', agreement.currency || 'NGN', byRole === 'worker' ? 'awaiting' : 'pending', async (t) => {
    // The team's figure already leaves out what has been paid.
    const parts = override == null ? paidParts(await t.all("SELECT * FROM job_payments WHERE job_id = ? AND kind = 'part'", job.id)) : 0
    const left = (await lessUpfront(t)) - parts
    if (parts && left <= 0) { over = -left; await coverWithParts(job.id, t) }
    return left
  })
  async function lessUpfront(t) {
    const total = override ?? Number(agreement.amount)
    const upfront = await t.get("SELECT * FROM job_payments WHERE job_id = ? AND kind = 'upfront' AND status <> 'cancelled' ORDER BY created_at LIMIT 1", job.id)
    if (!upfront) return total
    if (upfront.status === 'paid') return override == null ? total - Number(upfront.amount) : total
    // An up-front part that never went through is folded into the final
    // charge, unless it could still be paid: then it stays on its own.
    if (upfront.reference) await keepRef(t, upfront)
    const folded = !(await openRefs(t, upfront)).length
      && (await t.run("UPDATE job_payments SET status = 'cancelled', next_try_at = NULL WHERE id = ? AND status IN ('due', 'pending', 'awaiting')", upfront.id)).changes
    return folded ? total : total - Number(upfront.amount)
  }
  const currency = agreement.currency || 'NGN'
  if (over > 0) await refundDue({ payer_id: job.poster_id, payee_id: job.worker_id, job_id: job.id }, 'overpaid', `The job was finished for ${money(over, currency)} less than was already paid on it. Refund ${money(over, currency)} in ${dashboardOf(currency)}.`)
  if (!id) return paymentFor(job.id)
  if (byRole !== 'worker') return chargeSavedCard(id, byRole === 'team' ? 'team' : 'card')
  const [worker, poster] = await Promise.all([getUserById(job.worker_id), getUserById(job.poster_id)])
  await sendTo(job.poster_id, noticeEmail({
    subject: `${worker?.name || 'Your worker'} marked “${job.title}” as done`, name: poster?.name, heading: 'Confirm the job is done',
    paragraphs: [
      `${worker?.name || 'Your worker'} marked “${job.title}” as completed. Open the job on VOIDAJ to confirm and pay, ask for changes, or report a problem.`,
      `If you do none of those by ${fmtWhen(now() + CONFIRM_MS)}, your saved card is charged automatically.`,
    ],
  }))
  return paymentFor(job.id)
}

// What was paid early covered the whole job, so it's the job's payment.
export const coverWithParts = (jobId, db = q) => db.run("UPDATE job_payments SET kind = 'job' WHERE id = (SELECT id FROM job_payments WHERE job_id = ? AND kind = 'part' AND status = 'paid' ORDER BY paid_at DESC LIMIT 1)", jobId)

// Nothing more is owed on a job (a dispute decided that way, or below).
// Money already paid stays paid.
export const stopJobPayment = (jobId) =>
  q.run("UPDATE job_payments SET status = 'cancelled', next_try_at = NULL WHERE job_id = ? AND status IN ('awaiting', 'due', 'pending')", jobId)
// The job was cancelled. If some of its price had already been paid, the
// team is asked to give it back.
export async function cancelJobPayment(jobId) {
  await stopJobPayment(jobId)
  const paid = await q.all("SELECT * FROM job_payments WHERE job_id = ? AND kind = 'part' AND status = 'paid'", jobId)
  if (paid.length) await refundDue(paid[0], 'overpaid', `This job was cancelled after ${money(paidParts(paid), paid[0].currency)} had been paid towards it. Refund it in ${dashboardOf(paid[0].currency)}, less any cancellation fee.`)
}

// The unpaid charge on a job the poster is paying: the one asked for, or
// the first that's waiting.
async function payableRow(jobId, paymentId) {
  if (paymentId) return q.get("SELECT * FROM job_payments WHERE id = ? AND job_id = ? AND status <> 'reopened'", String(paymentId).slice(0, 80), jobId)
  return (await q.get("SELECT * FROM job_payments WHERE job_id = ? AND status IN ('awaiting', 'due') ORDER BY (status = 'due') DESC, created_at LIMIT 1", jobId)) || paymentFor(jobId)
}

// A hosted checkout for a payment the saved card couldn't cover.
async function checkoutFor(req, p) {
  const payout = await payoutOf(p.payee_id, p.currency)
  if (!payout) throw Object.assign(new Error('The worker hasn’t added a bank account yet.'), { status: 400 })
  const payer = await getUserById(p.payer_id)
  if (!payer?.email) throw Object.assign(new Error('Add an email address to your account first.'), { status: 400 })
  const got = await claim(p.id, 'checkout', await checkEarlier(p, 'checkout'))
  if (got.url) return got.url // the page that's already open
  if (!got.reference) throw Object.assign(new Error(got.wait ? waitWords(got) : got.p.status === 'paid' ? 'This job is already paid.' : 'A payment is already going through.'), { status: 400 })
  p = got.p
  const { reference } = got
  if (providerOf(p.currency) === 'stripe') {
    const job = await q.get('SELECT title FROM jobs WHERE id = ?', p.job_id)
    const here = `${baseUrl(req)}/jobs?job=${encodeURIComponent(p.job_id)}`
    const s = await S.payPage(payer, p, payout.account_id, { reference, back: `${here}&paystack=pay`, cancel: here, label: `${job?.title || 'Job'}${KIND_LABEL[p.kind] || ''}`.slice(0, 200) })
      .catch(async (e) => { await closeRef(reference); throw e }) // nobody was given the page
    await q.run('UPDATE job_payment_refs SET url = ?, session_id = ? WHERE reference = ?', s.url, s.id, reference)
    return s.url
  }
  const d = await paystack('/transaction/initialize', {
    method: 'POST',
    body: {
      email: payer.email, amount: Number(p.amount) + Number(p.fee), currency: p.currency, reference,
      subaccount: payout.subaccount_code, transaction_charge: Number(p.fee), bearer: 'account',
      callback_url: `${baseUrl(req)}/jobs?job=${encodeURIComponent(p.job_id)}&paystack=pay`,
      metadata: { purpose: 'job', jobId: p.job_id, paymentId: p.id },
    },
  }).catch(async (e) => { await closeRef(reference); throw e }) // nobody was given the page
  await q.run('UPDATE job_payment_refs SET url = ? WHERE reference = ?', d.authorization_url, reference)
  return d.authorization_url
}

// Other things VOIDAJ sells (server/pricing.js) add themselves here, so one
// webhook, one verify route and one cron serve them all.
const SETTLERS = []
const CRON_JOBS = []
export const onSettle = (s) => SETTLERS.push(s)
export const onCron = (fn) => CRON_JOBS.push(fn)

// Settle a reference that came back from Paystack (the browser returning,
// or the webhook). Always re-checked with Paystack, never trusted as sent.
async function settle(reference, data) {
  const setup = await q.get('SELECT * FROM payment_setups WHERE reference = ?', reference)
  if (setup) {
    if (setup.done_at) return { kind: 'card', userId: setup.user_id, ok: true }
    if (data?.status !== 'success' || Number(data.amount) !== CARD_CHECK) return { kind: 'card', userId: setup.user_id, ok: false }
    const saved = await saveCard(setup.user_id, data)
    const done = await q.run('UPDATE payment_setups SET done_at = ? WHERE reference = ? AND done_at IS NULL', now(), reference)
    // The ₦50 check goes back to the card.
    if (done.changes) paystack('/refund', { method: 'POST', body: { transaction: reference } }).catch(() => {})
    return { kind: 'card', userId: setup.user_id, ok: saved, jobId: setup.job_id }
  }
  const gift = await q.get('SELECT * FROM event_contributions WHERE reference = ?', reference)
  if (gift) {
    const ok = data?.status === 'success' && Number(data.amount) === Number(gift.amount) + Number(gift.fee) && String(data.currency || gift.currency).toUpperCase() === gift.currency
    if (ok) await q.run("UPDATE event_contributions SET status = 'paid', paid_at = ? WHERE id = ? AND status <> 'paid'", now(), gift.id)
    return { kind: 'event', userId: gift.payer_id, ok, eventId: gift.event_id }
  }
  const p = await paymentByRef(reference)
  if (p) {
    // Checked against what this attempt asked for: the price can change after.
    const ref = await q.get('SELECT * FROM job_payment_refs WHERE reference = ?', reference) || p
    const ok = data?.status === 'success' && Number(data.amount) === Number(ref.amount) + Number(ref.fee) && String(data.currency || p.currency).toUpperCase() === p.currency
    if (ok) await markPaid({ ...p, amount: ref.amount, fee: ref.fee }, reference, ref.how || 'checkout')
    return { kind: 'job', userId: p.payer_id, ok, jobId: p.job_id }
  }
  for (const s of SETTLERS) {
    const out = await s.settle(reference, data)
    if (out) return out
  }
  return { kind: 'unknown', ok: false }
}

// The same for Stripe: a saved card, or an attempt at paying for a job.
// `intentId` is the charge a webhook was about.
async function settleStripe(reference, intentId) {
  const setup = await q.get('SELECT * FROM payment_setups WHERE reference = ?', reference)
  if (setup) {
    const out = { kind: 'card', provider: 'stripe', userId: setup.user_id, jobId: setup.job_id }
    if (setup.done_at) return { ...out, ok: true }
    const card = await S.finishCard(setup.user_id, setup.session_id, reference)
    if (!card) return { ...out, ok: false }
    await q.run('UPDATE payment_setups SET done_at = ? WHERE reference = ? AND done_at IS NULL', now(), reference)
    const other = card.signature && await q.get('SELECT user_id FROM stripe_cards WHERE signature = ? AND user_id <> ? LIMIT 1', card.signature, setup.user_id)
    if (other) await raiseFlag({ userId: setup.user_id, otherId: other.user_id, kind: 'shared_card', detail: 'The same card is saved on another VOIDAJ account.' })
    return { ...out, ok: true }
  }
  const p = await paymentByRef(reference)
  const r = p && await q.get('SELECT * FROM job_payment_refs WHERE reference = ?', reference)
  if (!r || providerOf(p.currency) !== 'stripe') return { kind: 'unknown', ok: false }
  return { ...(await settle(reference, await lookUp(p, r, intentId))), provider: 'stripe' }
}

async function stripeEvent(event) {
  const o = event.data?.object || {}
  if (event.type === 'checkout.session.completed' && o.client_reference_id) return settleStripe(String(o.client_reference_id))
  if (event.type === 'payment_intent.succeeded' && o.metadata?.reference) return settleStripe(String(o.metadata.reference), String(o.id))
  if (event.type === 'account.updated') {
    const a = await S.syncAccount(String(o.id))
    if (a?.became) await tellReady(a.userId)
    return a
  }
  if (event.type === 'charge.dispute.created' || event.type === 'charge.dispute.closed') {
    const p = o.payment_intent && await q.get('SELECT p.* FROM job_payment_refs r JOIN job_payments p ON p.id = r.payment_id WHERE r.intent_id = ?', String(o.payment_intent))
    if (p) await noteChargeback(p, { created: event.type.endsWith('created'), open: event.type.endsWith('created'), detail: o.status, ref: o.payment_intent, company: 'Stripe' })
  }
}
const tellReady = async (userId) => {
  const u = await getUserById(userId)
  await sendTo(userId, noticeEmail({
    subject: 'You can now get paid on VOIDAJ', name: u?.name, heading: 'Your bank account is ready',
    paragraphs: ['Stripe has checked your details, so payments for jobs you do can now go to your bank account.', 'If you didn’t set this up, change your VOIDAJ password and contact us.'],
  }))
}

// ── Routes ───────────────────────────────────────────────────────────
let banksCache = null
export function paymentRoutes(app) {
  const on = (_req, res, next) => (paymentsReady() ? next() : err(res, 503, 'Payments aren’t switched on yet.'))

  const either = (_req, res, next) => (anyPayments() ? next() : err(res, 503, 'Payments aren’t switched on yet.'))

  // Public: whether paid jobs go through VOIDAJ, so listings say the right thing.
  app.get('/api/payments/config', (_req, res) => res.json({ enabled: anyPayments(), currencies: allCurrencies() }))
  app.get('/api/payments/me', requireAuth, async (req, res) => res.json(await mine(req.userId)))

  // What the poster will pay for an agreed price, fee included.
  app.get('/api/payments/quote', either, (req, res) => {
    const currency = up(req.query.currency)
    if (!allCurrencies().includes(currency)) return err(res, 400, 'Jobs in that currency aren’t paid through VOIDAJ.')
    const amount = parseAmount(req.query.price, currency)
    if (amount == null) return err(res, 400, priceHint('the price', currency))
    const fee = feeFor(amount, currency)
    res.json({ large: amount >= rulesFor(currency).large, amount, fee, total: amount + fee, currency, label: { amount: money(amount, currency), fee: money(fee, currency), total: money(amount + fee, currency) } })
  })

  app.get('/api/payments/banks', requireAuth, on, async (_req, res) => {
    if (!banksCache) {
      try {
        const list = await paystack('/bank?country=nigeria&currency=NGN&perPage=200')
        banksCache = list.filter((b) => b.active !== false && !b.is_deleted).map((b) => ({ code: b.code, name: b.name }))
      } catch (e) { return err(res, 502, e.message) }
    }
    res.json({ banks: banksCache })
  })

  // A worker's bank account → a Paystack subaccount that takes 0% for VOIDAJ.
  // Two steps, so a stolen password isn't enough to redirect someone's pay:
  // the account is checked with the bank and a code goes to the member's
  // email; once the code is in, a first account works straight away, and a
  // change takes effect some hours later (payments keep going to the old one
  // meanwhile, and the change can be cancelled).
  app.post('/api/payments/payout', requireAuth, on, async (req, res) => {
    const bankCode = String(req.body?.bankCode || '').trim().slice(0, 20)
    const accountNumber = String(req.body?.accountNumber || '').replace(/\s/g, '')
    const legalName = cleanLegalName(req.body?.legalName)
    if (!bankCode) return err(res, 400, 'Pick your bank.')
    if (!/^\d{10}$/.test(accountNumber)) return err(res, 400, 'Account numbers are 10 digits.')
    if (!legalNameOk(legalName)) return err(res, 400, 'Enter your legal name as it’s written on your bank account: first name and surname.')
    if (!req.userRow.email) return err(res, 400, 'Add an email address to your account first.')
    if (await guard.over(`payout:${req.userId}`, { max: 5, windowMs: HOUR })) return err(res, 429, 'Too many tries. Wait an hour and try again.')
    await guard.record(`payout:${req.userId}`)
    let resolved
    try { resolved = await paystack(`/bank/resolve?account_number=${accountNumber}&bank_code=${encodeURIComponent(bankCode)}`) } catch {
      return err(res, 400, 'We couldn’t find that account. Check the number and the bank.')
    }
    const bankName = (banksCache || []).find((b) => b.code === bankCode)?.name || ''
    await q.run('UPDATE payout_changes SET cancelled_at = ? WHERE user_id = ? AND confirmed_at IS NULL AND cancelled_at IS NULL', now(), req.userId)
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
    await q.run(`INSERT INTO payout_changes (id, user_id, bank_code, bank_name, account_name, last4, account_number, account_hash, legal_name, code_hash, code_expires, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    uid('poc'), req.userId, bankCode, bankName, resolved.account_name || '', accountNumber.slice(-4), accountNumber, accountHash(bankCode, accountNumber), legalName, hashCode(code), now() + CODE_MS, now())
    if (!guard.emailReady() && process.env.NODE_ENV !== 'test') console.log(`[email] payout code for ${req.userRow.email}: ${code}`)
    await sendTo(req.userId, noticeEmail({
      subject: `${code} is your code to confirm your bank account`, name: req.userRow.name, heading: 'Confirm where you get paid',
      preheader: `Your VOIDAJ code is ${code}`,
      paragraphs: [
        `Enter this code on VOIDAJ to have job payments sent to ${bankName || 'your bank'} account ••${accountNumber.slice(-4)} (${resolved.account_name || 'no name given'}). It works for 30 minutes.`,
        'If you didn’t ask for this, don’t share the code with anyone. Someone may know your password: change it in Settings → Account.',
      ],
      callout: { label: 'Your code', text: `${code.slice(0, 3)} ${code.slice(3)}` },
    }))
    res.json(await mine(req.userId))
  })

  app.post('/api/payments/payout/confirm', requireAuth, on, async (req, res) => {
    const c = await q.get(`SELECT * FROM payout_changes WHERE user_id = ? AND confirmed_at IS NULL AND cancelled_at IS NULL ORDER BY created_at DESC LIMIT 1`, req.userId)
    if (!c || Number(c.code_expires) < now()) return err(res, 400, 'That code has expired. Enter your bank details again for a new one.')
    if (!(await guard.takeTry('payout_changes', 'id', c.id, 'code_hash', c.code_hash))) return err(res, 400, 'Too many wrong codes. Enter your bank details again for a new one.')
    if (hashCode(String(req.body?.code || '').replace(/\D/g, '')) !== c.code_hash) return err(res, 400, 'That code isn’t right. Check the email and try again.')
    // Always a fresh subaccount: the old one keeps receiving until the
    // change takes effect, then it's switched off.
    let sub
    try {
      sub = await paystack('/subaccount', {
        method: 'POST',
        body: { business_name: String(req.userRow.name || c.account_name).slice(0, 100), settlement_bank: c.bank_code, bank_code: c.bank_code, account_number: c.account_number, percentage_charge: 0, description: `VOIDAJ worker ${req.userId}` },
      })
    } catch (e) { return err(res, 502, e.message) }
    const existing = await payoutOf(req.userId)
    const effective = existing ? now() + (await paySafety()).payout * HOUR : now()
    await q.run('UPDATE payout_changes SET confirmed_at = ?, effective_at = ?, subaccount_code = ?, code_hash = NULL, account_number = NULL WHERE id = ?',
      now(), effective, sub?.subaccount_code, c.id)
    const change = { ...c, subaccount_code: sub?.subaccount_code, effective_at: effective }
    if (!existing) await applyChange(change)
    else {
      await sendTo(req.userId, noticeEmail({
        subject: 'Your VOIDAJ payout account is changing', name: req.userRow.name, heading: 'Your payout account is changing',
        paragraphs: [
          `From ${fmtWhen(effective)}, your VOIDAJ job payments will go to ${c.bank_name || 'your new bank'} account ••${c.last4}. Until then they keep going to ${existing.bank_name || 'your current bank'} ••${existing.last4}.`,
          'If this wasn’t you, open Settings → Payments on VOIDAJ, cancel the change, and change your password.',
        ],
      }))
    }
    // Worth a look for the team: an account already paid into for someone
    // else, or a name on the account that shares nothing with the member's.
    const twin = await q.get('SELECT user_id FROM payout_accounts WHERE account_hash = ? AND user_id <> ? LIMIT 1', c.account_hash, req.userId)
    if (twin) await raiseFlag({ userId: req.userId, otherId: twin.user_id, kind: 'shared_bank', detail: 'This bank account is also the payout account of another VOIDAJ account.' })
    await checkBankName(req.userId, c.account_name, c.legal_name, req.userRow.name)
    res.json(await mine(req.userId))
  })

  // Members who added a bank account before legal names were asked for add
  // theirs here (Settings → Payments asks them; it doesn't stop anything).
  // It can be corrected the same way. Either way the bank's name is checked
  // against it again.
  app.post('/api/payments/payout/legal-name', requireAuth, on, async (req, res) => {
    const legalName = cleanLegalName(req.body?.legalName)
    if (!legalNameOk(legalName)) return err(res, 400, 'Enter your legal name as it’s written on your bank account: first name and surname.')
    const payout = await payoutOf(req.userId)
    if (!payout) return err(res, 400, 'Add your bank account first.')
    if (legalName === payout.legal_name) return res.json(await mine(req.userId))
    await q.run('UPDATE payout_accounts SET legal_name = ? WHERE user_id = ?', legalName, req.userId)
    await q.run('UPDATE payout_changes SET legal_name = ? WHERE user_id = ? AND applied_at IS NULL AND cancelled_at IS NULL AND legal_name IS NULL', legalName, req.userId)
    await checkBankName(req.userId, payout.account_name, legalName, req.userRow.name)
    res.json(await mine(req.userId))
  })

  // A Canadian or US bank account: Stripe's own page takes the details.
  app.post('/api/payments/stripe/account', requireAuth, async (req, res) => {
    const country = String(req.body?.country || '').toUpperCase()
    if (!S.stripeCurrencies().map(countryFor).includes(country)) return err(res, 503, 'Payments aren’t switched on for that country yet.')
    if (!req.userRow.email) return err(res, 400, 'Add an email address to your account first.')
    if (await guard.over(`payout:${req.userId}`, { max: 10, windowMs: HOUR })) return err(res, 429, 'Too many tries. Wait an hour and try again.')
    await guard.record(`payout:${req.userId}`)
    try { res.json({ url: await S.startAccount(req.userRow, country, baseUrl(req)) }) } catch (e) { err(res, e.status === 400 && !e.code ? 400 : 502, e.message) }
  })
  // Back from that page: ask Stripe how it went.
  app.post('/api/payments/stripe/sync', requireAuth, async (req, res) => {
    const a = S.stripeReady() && await S.stripeAccountOf(req.userId)
    try {
      const out = a && await S.syncAccount(a.account_id)
      if (out?.became) await tellReady(req.userId)
    } catch (e) { return err(res, 502, e.message) }
    res.json(await mine(req.userId))
  })

  app.post('/api/payments/payout/cancel', requireAuth, async (req, res) => {
    await q.run('UPDATE payout_changes SET cancelled_at = ?, account_number = NULL WHERE user_id = ? AND applied_at IS NULL AND cancelled_at IS NULL', now(), req.userId)
    res.json(await mine(req.userId))
  })

  // Save a card: a ₦50 card-only checkout, refunded once it's confirmed.
  // Limited per person and per connection, because fraudsters use small
  // checks like this to test stolen cards.
  app.post('/api/payments/card', requireAuth, either, async (req, res) => {
    const jobId = req.body?.jobId ? String(req.body.jobId).slice(0, 80) : null
    // From a job, its currency decides; from Settings, the country picked.
    const job = jobId && await q.get('SELECT currency FROM jobs WHERE id = ?', jobId)
    const currency = job ? up(job.currency) : Object.keys(STRIPE_COUNTRY).find((c) => STRIPE_COUNTRY[c] === req.body?.country) || 'NGN'
    const provider = providerOf(currency)
    if (!allCurrencies().includes(currency)) return err(res, 503, 'Payments aren’t switched on for that country yet.')
    if (!req.userRow.email) return err(res, 400, 'Add an email address to your account first.')
    const ip = guard.ipOf(req)
    if (await guard.over(`card:${req.userId}`, { max: 5, windowMs: 24 * HOUR }) || await guard.over(`card-ip:${ip}`, { max: 10, windowMs: 24 * HOUR })) {
      return err(res, 429, 'Too many cards tried today. Try again tomorrow, or contact us.')
    }
    await guard.record(`card:${req.userId}`)
    await guard.record(`card-ip:${ip}`)
    const reference = uid('vjc')
    await q.run('INSERT INTO payment_setups (reference, user_id, purpose, job_id, created_at) VALUES (?, ?, ?, ?, ?)', reference, req.userId, 'card', jobId, now())
    const back = jobId ? `/jobs?job=${encodeURIComponent(jobId)}&paystack=card` : '/settings/payments?paystack=card'
    try {
      if (provider === 'stripe') {
        const s = await S.startCard(req.userRow, { reference, back: baseUrl(req) + back, cancel: baseUrl(req) + (jobId ? `/jobs?job=${encodeURIComponent(jobId)}` : '/settings/payments') })
        await q.run('UPDATE payment_setups SET session_id = ? WHERE reference = ?', s.id, reference)
        return res.json({ url: s.url })
      }
      const d = await paystack('/transaction/initialize', {
        method: 'POST',
        body: { email: req.userRow.email, amount: CARD_CHECK, currency: 'NGN', reference, channels: ['card'], callback_url: baseUrl(req) + back, metadata: { purpose: 'card', userId: req.userId } },
      })
      res.json({ url: d.authorization_url })
    } catch (e) { err(res, 502, e.message) }
  })

  // The card stays from the hire until the job is paid: it can be replaced
  // with another card, but not removed.
  app.delete('/api/payments/card', requireAuth, async (req, res) => {
    // Only jobs this card would pay for keep it: naira on one side, Canadian
    // and US dollars on the other.
    const onStripe = req.query.provider === 'stripe'
    const mineToo = onStripe ? "IN ('CAD', 'USD')" : "NOT IN ('CAD', 'USD')"
    const busy = await q.get(`SELECT 1 FROM job_payments WHERE payer_id = ? AND currency ${mineToo} AND status IN ('awaiting', 'pending', 'charging', 'due') LIMIT 1`, req.userId)
      || await q.get(`SELECT 1 FROM jobs j JOIN job_agreements a ON a.job_id = j.id WHERE j.poster_id = ? AND a.amount IS NOT NULL AND COALESCE(a.currency, 'NGN') ${mineToo}
        AND j.status IN ('selected', 'in_progress', 'disputed') LIMIT 1`, req.userId)
    if (busy) return err(res, 400, 'You’ve hired someone with this card. It stays until that job is paid. You can replace it with another card.')
    if (onStripe) await S.removeStripeCard(req.userId)
    else await q.run('DELETE FROM payment_cards WHERE user_id = ?', req.userId)
    res.json(await mine(req.userId))
  })

  // The browser coming back from Paystack or Stripe with ?reference=…
  app.post('/api/payments/verify', requireAuth, either, async (req, res) => {
    const reference = String(req.body?.reference || '').slice(0, 80)
    const setup = await q.get('SELECT user_id, session_id FROM payment_setups WHERE reference = ?', reference)
    const pay = setup ? null : ((await paymentByRef(reference)) || (await q.get('SELECT payer_id FROM event_contributions WHERE reference = ?', reference)))
    let owner = setup?.user_id || pay?.payer_id
    for (const s of SETTLERS) owner ||= await s.owner(reference)
    if (owner !== req.userId) return err(res, 404, 'Payment not found.')
    if (setup?.session_id || (pay?.job_id && providerOf(pay.currency) === 'stripe')) {
      try { return res.json({ ...(await settleStripe(reference)), ...(await mine(req.userId)) }) } catch (e) { return err(res, 502, e.message) }
    }
    let data
    try { data = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`) } catch (e) { return err(res, 502, e.message) }
    const out = await settle(reference, data)
    res.json({ ...out, ...(await mine(req.userId)) })
  })

  // The poster's "Confirm and pay" after the worker marked the job done,
  // or "Try my card again" after a failure (of the job's charge, or of the
  // up-front part or a cancellation fee: body.paymentId).
  app.post('/api/jobs/:id/payment/charge', requireAuth, either, async (req, res) => {
    const jobId = String(req.params.id).slice(0, 80)
    const p = await payableRow(jobId, req.body?.paymentId)
    if (!p) return err(res, 404, 'There’s nothing to pay on this job.')
    if (p.payer_id !== req.userId) return err(res, 403, 'Only the person who hired can pay.')
    if (!['awaiting', 'due'].includes(p.status)) return err(res, 400, p.status === 'paid' ? 'This job is already paid.' : 'A payment is already going through.')
    if (await q.get("SELECT 1 FROM job_disputes WHERE job_id = ? AND status = 'open'", p.job_id)) return err(res, 400, 'There’s an open problem report on this job. The VOIDAJ team will sort it out first.')
    const confirming = p.status === 'awaiting'
    const { row, wait, until } = await tryCharge(p.id, confirming ? 'confirmed' : 'card', { started: () => confirming && logEvent(req, jobId, 'confirmed_done') })
    if (wait) return err(res, 400, waitWords({ wait, until }))
    res.json({ payment: paymentView(row) })
  })

  // "Pay another way", when the saved card didn't work.
  app.post('/api/jobs/:id/payment/checkout', requireAuth, either, async (req, res) => {
    const p = await payableRow(String(req.params.id).slice(0, 80), req.body?.paymentId)
    if (!p) return err(res, 404, 'There’s nothing to pay on this job.')
    if (p.payer_id !== req.userId) return err(res, 403, 'Only the person who hired can pay.')
    if (!['awaiting', 'due'].includes(p.status)) return err(res, 400, p.status === 'paid' ? 'This job is already paid.' : 'A payment is already going through.')
    try { res.json({ url: await checkoutFor(req, p) }) } catch (e) { err(res, e.status === 400 ? 400 : 502, e.message) }
  })

  // ── Funds for an event ─────────────────────────────────────────────
  // The host switches collecting on (with an optional goal and a note on what
  // it's for); anyone signed in can give. Needs payments switched on and the
  // host to have a payout bank account, since the money goes straight to it.
  const fundView = async (ev, viewerId) => {
    const [tot, host] = await Promise.all([
      q.get("SELECT COALESCE(SUM(amount), 0)::bigint AS raised, COUNT(*)::int AS n FROM event_contributions WHERE event_id = ? AND status = 'paid'", ev.id),
      ev.creator_id === viewerId ? payoutOf(ev.creator_id) : null,
    ])
    return {
      open: !!ev.fund_open, goal: ev.fund_goal == null ? null : Number(ev.fund_goal), note: ev.fund_note || '',
      raised: Number(tot.raised), count: tot.n, currency: 'NGN', paymentsOn: paymentsReady(),
      ...(ev.creator_id === viewerId ? { isHost: true, hasPayout: !!host } : {}),
    }
  }
  app.get('/api/events/:id/funds', async (req, res) => {
    const ev = await q.get('SELECT * FROM events WHERE id = ?', req.params.id)
    if (!ev) return err(res, 404, 'Event not found.')
    res.json(await fundView(ev, req.userId))
  })
  app.put('/api/events/:id/funds', requireAuth, on, async (req, res) => {
    const ev = await q.get('SELECT * FROM events WHERE id = ?', req.params.id)
    if (!ev) return err(res, 404, 'Event not found.')
    if (ev.creator_id !== req.userId) return err(res, 403, 'Only the person who made the event can collect funds for it.')
    const open = !!req.body?.open
    if (open && !(await payoutOf(req.userId))) return err(res, 400, 'Add the bank account you want paid into first (Settings → Payments).', { needsPayout: true })
    const goalText = String(req.body?.goal ?? '').trim()
    const goal = goalText ? parseAmount(goalText) : null
    if (goalText && goal === null) return err(res, 400, 'Enter the goal as an amount, like ₦200,000. It must be between ₦100 and ₦10,000,000.')
    await q.run('UPDATE events SET fund_open = ?, fund_goal = ?, fund_note = ? WHERE id = ?', open ? 1 : 0, goal, String(req.body?.note || '').trim().slice(0, 240), ev.id)
    res.json(await fundView(await q.get('SELECT * FROM events WHERE id = ?', ev.id), req.userId))
  })
  // Give: a hosted Paystack checkout, split straight to the host's bank. The
  // Paystack fee is added on top, so the host gets exactly what was given.
  app.post('/api/events/:id/funds/checkout', requireAuth, on, async (req, res) => {
    const ev = await q.get('SELECT * FROM events WHERE id = ?', req.params.id)
    if (!ev || !ev.fund_open) return err(res, 404, 'This event isn’t collecting funds.')
    if (ev.expires_at != null && Number(ev.expires_at) <= now()) return err(res, 400, 'This event has ended.')
    const amount = parseAmount(req.body?.amount)
    if (amount === null) return err(res, 400, 'Enter an amount like ₦5,000. The most is ₦10,000,000 and the least is ₦100.')
    if (!req.userRow.email) return err(res, 400, 'Add an email address to your account first.')
    if (await guard.over(`fund:${req.userId}`, { max: 20, windowMs: HOUR })) return err(res, 429, 'That’s a lot of attempts. Try again in a while.')
    await guard.record(`fund:${req.userId}`)
    const payout = await payoutOf(ev.creator_id)
    if (!payout) return err(res, 400, 'The host hasn’t finished setting up where the money goes yet.')
    const fee = feeFor(amount)
    const id = uid('evc')
    const reference = uid('vjf')
    await q.run(`INSERT INTO event_contributions (id, event_id, payer_id, payee_id, amount, fee, currency, reference, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'NGN', ?, 'pending', ?)`, id, ev.id, req.userId, ev.creator_id, amount, fee, reference, now())
    try {
      const d = await paystack('/transaction/initialize', {
        method: 'POST',
        body: {
          email: req.userRow.email, amount: amount + fee, currency: 'NGN', reference,
          subaccount: payout.subaccount_code, transaction_charge: fee, bearer: 'account',
          callback_url: `${baseUrl(req)}/event/${encodeURIComponent(ev.id)}?paystack=fund`,
          metadata: { purpose: 'event_fund', eventId: ev.id, contributionId: id },
        },
      })
      res.json({ url: d.authorization_url, total: amount + fee, fee })
    } catch (e) { err(res, 502, e.message) }
  })

  // Paystack's webhook. Signed with the secret key; the same event can
  // arrive more than once, which settle() shrugs off.
  app.post('/api/paystack/webhook', async (req, res) => {
    if (!signatureOk(req.rawBody, req.get('x-paystack-signature'))) return res.status(401).end()
    const { event, data } = req.body || {}
    try {
      if (event === 'charge.success' && data?.reference) await settle(String(data.reference), data)
      // A poster disputed a charge with their bank (a chargeback). Paystack
      // takes it back from VOIDAJ's balance, not the worker's, so the team
      // needs to answer it with the job's record, and the poster can't hire
      // again until it's settled.
      if (String(event || '').startsWith('charge.dispute.')) await chargeback(event, data)
    } catch (e) { console.error('[paystack] webhook', e.message) }
    res.status(200).json({ ok: true })
  })

  // Stripe's webhook. Every event is looked up again with Stripe before it
  // counts, and a failure answers 500 so that Stripe sends it again.
  app.post('/api/stripe/webhook', async (req, res) => {
    if (!S.stripeSignatureOk(req.rawBody, req.get('stripe-signature'))) return res.status(401).end()
    try { await stripeEvent(req.body || {}) } catch (e) { console.error('[stripe] webhook', e.message); return res.status(500).end() }
    res.json({ ok: true })
  })

  // Hourly (.github/workflows/payments-cron.yml, with a daily backup in
  // vercel.json):
  //   - charge jobs the worker marked done that the poster didn't confirm,
  //     send back or report within 48 hours;
  //   - remind the poster 24 hours and 4 hours before that happens;
  //   - try failed cards again when their retry time comes.
  app.get('/api/cron/payments', async (req, res) => {
    if (!env('CRON_SECRET') || req.get('authorization') !== `Bearer ${env('CRON_SECRET')}`) return res.status(401).end()
    // Uploads that were started but never finished (server/storage.js).
    await sweepUploads()
    // Accounts deleted before Dec 21 left their posts, businesses and ads up.
    const gone = 'SELECT id FROM users WHERE deleted_at IS NOT NULL'
    await q.run(`UPDATE posts SET hidden = 1 WHERE hidden = 0 AND author_id IN (${gone})`).catch(() => {})
    await q.run(`DELETE FROM ads WHERE owner_id IN (${gone})`).catch(() => {})
    // Disappearing messages whose time is up are deleted for good.
    await q.run('DELETE FROM dm_messages WHERE expires_at IS NOT NULL AND expires_at < ?', Date.now()).catch(() => {})
    await q.run("DELETE FROM message_reactions r WHERE r.kind = 'dm' AND NOT EXISTS (SELECT 1 FROM dm_messages m WHERE m.id = r.message_id)").catch(() => {})
    // Old photos still kept inside rows move out a few at a time (egress fix).
    const mediaMoved = await moveInlineMedia().catch((e) => { console.error('moveInlineMedia:', e.message); return 0 })
    // Keep Active: 7-day notices and moving old public posts to archives.
    await keepActiveTick().catch((e) => console.error('keepActiveTick:', e.message))
    for (const job of CRON_JOBS) await job().catch((e) => console.error('[payments] cron job', e.message))
    if (!anyPayments()) return res.json({ charged: 0, reminded: 0, retried: 0, mediaMoved })
    // The server stopped in the middle of a Stripe charge: find out how it went.
    const stuck = await q.all("SELECT p.* FROM job_payments p JOIN job_payment_refs r ON r.reference = p.reference WHERE p.status = 'charging' AND p.currency IN ('CAD', 'USD') AND r.created_at < ? LIMIT 50", now() - 5 * 60 * 1000)
    for (const p of stuck) if (!(await checkEarlier(p, 'card').catch(() => 'checking'))) await markDue(p, 'The payment didn’t go through.')
    const noDispute = "NOT EXISTS (SELECT 1 FROM job_disputes d WHERE d.job_id = p.job_id AND d.status = 'open')"
    const due = await q.all(`SELECT p.id FROM job_payments p WHERE p.status = 'awaiting' AND p.created_at < ? AND ${noDispute} LIMIT 50`, now() - CONFIRM_MS)
    for (const { id } of due) await chargeSavedCard(id, 'auto')

    let reminded = 0
    const waiting = await q.all(`SELECT p.* FROM job_payments p WHERE p.status = 'awaiting' AND p.created_at < ? AND ${noDispute} LIMIT 200`, now() - CONFIRM_MS + 24 * HOUR)
    for (const p of waiting) {
      const left = Number(p.created_at) + CONFIRM_MS - now()
      const bit = left <= 4 * HOUR ? 2 : 1
      const r = await q.run('UPDATE job_payments SET reminded = COALESCE(reminded, 0) | ? WHERE id = ? AND (COALESCE(reminded, 0) & ?) = 0', bit | 1, p.id, bit)
      if (!r.changes) continue
      reminded++
      const job = await q.get('SELECT title FROM jobs WHERE id = ?', p.job_id)
      const poster = await getUserById(p.payer_id)
      await sendTo(p.payer_id, noticeEmail({
        subject: `Reminder: “${job?.title || 'your job'}” will be paid ${bit === 2 ? 'in a few hours' : 'tomorrow'}`, name: poster?.name, heading: 'Check the job, then confirm',
        paragraphs: [
          `The worker marked “${job?.title || 'your job'}” as done. Your saved card is charged ${money(Number(p.amount) + Number(p.fee), p.currency)} on ${fmtWhen(Number(p.created_at) + CONFIRM_MS)}.`,
          'If something isn’t right, open the job on VOIDAJ before then and ask for changes or report a problem.',
        ],
      }))
    }

    const retry = await q.all(`SELECT p.id FROM job_payments p WHERE p.status = 'due' AND p.next_try_at IS NOT NULL AND p.next_try_at <= ?
      AND COALESCE(p.attempts, 0) < ? AND ${noDispute} LIMIT 50`, now(), MAX_ATTEMPTS)
    for (const { id } of retry) await chargeSavedCard(id, 'retry')
    // A job's record (who did what, from which internet address) is kept a
    // year, long enough to answer a bank chargeback, then deleted.
    await q.run('DELETE FROM job_events WHERE at < ?', now() - 365 * 24 * HOUR).catch(() => {})
    res.json({ charged: due.length, reminded, retried: retry.length, mediaMoved })
  })
}

async function chargeback(event, data) {
  const ref = data?.transaction?.reference || data?.transaction_reference || data?.reference
  const p = ref && await paymentByRef(String(ref))
  if (!p) {
    // A ticket, plan or advert: nothing to do by itself, so the team is told.
    const bought = ref && event === 'charge.dispute.create' && await q.get('SELECT label, reference, user_id FROM purchases WHERE reference = ?', String(ref))
    // Their bank is asking for the money back, so nothing more is charged.
    if (bought) await q.run("UPDATE plan_renewals SET status = CASE WHEN status = 'charging' THEN status ELSE 'off' END, stop_after = CASE WHEN status = 'charging' THEN 1 ELSE 0 END WHERE user_id = ?", bought.user_id)
    if (bought) guard.sendMail(teamEmail(), `Chargeback: ${bought.label}`, `A card payment on VOIDAJ was disputed with the bank (reference ${bought.reference}): ${bought.label}.\n\nAnswer it in the Paystack dashboard before its deadline.`).catch(() => {})
    return
  }
  await noteChargeback(p, { created: event === 'charge.dispute.create', open: event !== 'charge.dispute.resolve', detail: data?.resolution || data?.status, ref, company: 'Paystack' })
}
async function noteChargeback(p, { created, open, detail, ref, company }) {
  await q.run('UPDATE job_payments SET chargeback_at = COALESCE(chargeback_at, ?), chargeback_status = ? WHERE id = ?',
    now(), open ? 'open' : `resolved:${String(detail || '').slice(0, 40)}`, p.id)
  await logEvent(null, p.job_id, open ? 'chargeback' : 'chargeback_resolved', String(detail || '').slice(0, 60))
  if (!created) return
  await raiseFlag({ userId: p.payer_id, otherId: p.payee_id, jobId: p.job_id, kind: 'chargeback', detail: `The cardholder disputed ${money(Number(p.amount) + Number(p.fee), p.currency)} with their bank. Answer it in the ${company} dashboard with this job’s record.` })
  guard.sendMail(teamEmail(), `Chargeback on job ${p.job_id}`,
    `A card payment on VOIDAJ was disputed with the bank (reference ${ref}). ${company} will take it from the main balance unless it's answered.\n\nOpen Admin → Job disputes → Payment checks, then answer it in the ${company} dashboard with the job's record (Admin → the job → Record).`).catch(() => {})
}
