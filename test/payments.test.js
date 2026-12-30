// Quick Job payments through Paystack (server/payments.js). Paystack itself
// is faked: every call to api.paystack.co is answered here, and the test
// checks what VOIDAJ asked it to do (who gets paid, how much, and the fee).
import crypto from 'crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { allAtOnce, app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { parseAmount, feeFor, paystackFee, CONFIRM_MS } from '../server/payments.js'
import { bankNameMatches } from '../server/job-safety.js'

const SECRET = 'sk_test_voidaj_fake'
const fake = { initialized: [], charges: [], refunds: [], subaccounts: [], deactivated: [], verified: {}, chargeFails: false }
const realFetch = globalThis.fetch

const reply = (data, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => (ok ? { status: true, data } : { status: false, message: data }) })

async function paystack(url, opts = {}) {
  const u = new URL(url)
  const body = opts.body ? JSON.parse(opts.body) : null
  const path = u.pathname
  if (path === '/bank') return reply([{ code: '058', name: 'GTBank', active: true }, { code: '999', name: 'Gone Bank', active: false }])
  if (path === '/bank/resolve') {
    const n = u.searchParams.get('account_number')
    return n.startsWith('012345678') ? reply({ account_name: fake.names?.[n] || 'WORKER ONE' }) : reply('Could not resolve account name', false)
  }
  if (path === '/subaccount' && opts.method === 'POST') { fake.subaccounts.push(body); return reply({ subaccount_code: `ACCT_${fake.subaccounts.length}` }) }
  if (path.startsWith('/subaccount/') && opts.method === 'PUT') { if (body.active === false) fake.deactivated.push(path.split('/')[2]); return reply({ subaccount_code: path.split('/')[2] }) }
  if (path === '/transaction/initialize') { fake.initialized.push(body); return reply({ authorization_url: `https://checkout.paystack.com/${body.reference}`, reference: body.reference }) }
  if (path.startsWith('/transaction/verify/')) {
    if (fake.bankDown) throw new TypeError('fetch failed')
    const ref = decodeURIComponent(path.split('/').pop())
    return fake.verified[ref] ? reply(fake.verified[ref]) : reply('Transaction reference not found', false)
  }
  if (path === '/refund') { fake.refunds.push(body); return reply({}) }
  if (path === '/transaction/charge_authorization') {
    fake.charges.push(body)
    if (fake.slow) await new Promise((r) => setTimeout(r, fake.slow))
    if (fake.noAnswer) throw new TypeError('fetch failed')
    return reply(fake.chargeFails ? { status: 'failed', gateway_response: 'Declined' } : { status: 'success', reference: body.reference })
  }
  return reply(`unexpected ${path}`, false)
}

beforeAll(() => {
  process.env.PAYSTACK_SECRET_KEY = SECRET
  process.env.CRON_SECRET = 'cron-test-secret'
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => (String(url).startsWith('https://api.paystack.co') ? paystack(String(url), opts) : realFetch(url, opts)))
})
afterAll(() => {
  delete process.env.PAYSTACK_SECRET_KEY
  delete process.env.CRON_SECRET
  vi.restoreAllMocks()
})
beforeEach(() => { Object.assign(fake, { chargeFails: false, noAnswer: false, bankDown: false, slow: 0 }) })

const CARD_AUTH = { authorization_code: 'AUTH_test', reusable: true, card_type: 'visa ', last4: '4081', exp_month: '12', exp_year: '2030', bank: 'TEST BANK' }

async function saveCard(agent, email) {
  const start = await agent.post('/api/payments/card').send({})
  expect(start.status).toBe(200)
  const init = fake.initialized.at(-1)
  expect(init).toMatchObject({ amount: 5000, currency: 'NGN', channels: ['card'] })
  fake.verified[init.reference] = { status: 'success', amount: 5000, currency: 'NGN', authorization: CARD_AUTH, customer: { email } }
  const done = await agent.post('/api/payments/verify').send({ reference: init.reference })
  expect(done.body).toMatchObject({ ok: true, kind: 'card' })
  return init.reference
}
// Adding a bank account takes a code from the member's email. The test
// swaps in a code it knows.
const KNOWN_CODE = '123456'
async function addPayout(who, accountNumber = '0123456789', legalName = 'Worker One') {
  const first = await who.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber, legalName })
  if (first.status !== 200) return first
  await q.run('UPDATE payout_changes SET code_hash = ? WHERE user_id = ? AND confirmed_at IS NULL AND cancelled_at IS NULL',
    crypto.createHash('sha256').update(KNOWN_CODE).digest('hex'), who.user.id)
  return who.agent.post('/api/payments/payout/confirm').send({ code: KNOWN_CODE })
}

// A paid NGN job, hired and started: poster with a card, worker with a bank account.
async function startedJob({ price = '20,000' } = {}) {
  const poster = await signUp('Poster Paying')
  const worker = await signUp('Worker Paid')
  await saveCard(poster.agent, poster.email)
  expect((await addPayout(worker)).status).toBe(200)
  const job = (await poster.agent.post('/api/jobs').send({ title: 'Fix a tap', category: 'plumbing', budget: price, currency: 'NGN' })).body.job
  await worker.agent.post(`/api/jobs/${job.id}/interest`)
  const hired = await poster.agent.post(`/api/jobs/${job.id}/applicants/${worker.user.id}`).send({ action: 'hire', price })
  expect(hired.status).toBe(200)
  expect((await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })).body.job.status).toBe('in_progress')
  return { poster, worker, job }
}

describe('money maths', () => {
  it('reads only exact prices', () => {
    expect(parseAmount('₦35,000')).toBe(3500000)
    expect(parseAmount('NGN 35,000.50')).toBe(3500050)
    expect(parseAmount('35000')).toBe(3500000)
    for (const bad of ['35k', 'about 30', '', '1,000,0', '₦50', '99999999999']) expect(parseAmount(bad)).toBeNull()
  })

  it('adds a fee on top so the worker gets exactly the price', () => {
    for (const amount of [10000, 100000, 240000, 249000, 250000, 3500000, 20000000, 500000000]) {
      const fee = feeFor(amount)
      expect(amount + fee - paystackFee(amount + fee)).toBeGreaterThanOrEqual(amount)
      expect(fee - paystackFee(amount + fee)).toBeLessThanOrEqual(1) // VOIDAJ keeps nothing (at most a rounding kobo)
    }
    expect(feeFor(20000000)).toBe(200000) // capped at ₦2,000
  })
})

describe('payments setup', () => {
  it('says whether payments are on, and quotes the total', async () => {
    expect((await request(app).get('/api/payments/config')).body).toEqual({ enabled: true, currencies: ['NGN'] })
    const quote = (await request(app).get('/api/payments/quote?price=35,000')).body
    expect(quote).toMatchObject({ amount: 3500000, fee: feeFor(3500000), total: 3500000 + feeFor(3500000) })
    expect((await request(app).get('/api/payments/quote?price=35k')).status).toBe(400)
  })

  it('gives each bank account code five tries, even when they arrive together', async () => {
    const w = await signUp('Bank Tries')
    await w.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber: '0123456789', legalName: 'Worker One' })
    await q.run('UPDATE payout_changes SET tries = 4 WHERE user_id = ?', w.user.id)
    const rs = await allAtOnce(3, 'SELECT 1 FROM payout_changes WHERE user_id = ? FOR UPDATE', w.user.id,
      () => w.agent.post('/api/payments/payout/confirm').send({ code: 'x' }))
    expect(rs.filter((r) => /isn’t right/.test(r.body.error)).length).toBe(1)
  })

  it('saves a worker’s bank account as a 0% subaccount', async () => {
    const w = await signUp('Bank Owner')
    expect((await w.agent.get('/api/payments/banks')).body.banks).toEqual([{ code: '058', name: 'GTBank' }])
    expect((await w.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber: '123', legalName: 'Worker One' })).status).toBe(400)
    expect((await w.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber: '9999999999', legalName: 'Worker One' })).status).toBe(400)
    // Step one checks the account and emails a code; nothing is saved yet.
    const started = await w.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber: '0123456789', legalName: 'Worker One' })
    expect(started.body.payout).toBeNull()
    expect(started.body.pendingPayout).toMatchObject({ accountName: 'WORKER ONE', last4: '6789', confirmed: false })
    expect((await w.agent.post('/api/payments/payout/confirm').send({ code: '000000' })).status).toBe(400)
    const ok = await addPayout(w)
    expect(ok.body.payout).toEqual({ bankName: 'GTBank', accountName: 'WORKER ONE', last4: '6789', legalName: 'Worker One' })
    expect(ok.body.pendingPayout).toBeNull()
    expect(fake.subaccounts.at(-1)).toMatchObject({ settlement_bank: '058', bank_code: '058', account_number: '0123456789', percentage_charge: 0 })
    // A change waits 24 hours: payments keep going to the old account.
    const changed = await addPayout(w, '0123456780')
    expect(changed.body.payout.last4).toBe('6789')
    expect(changed.body.pendingPayout).toMatchObject({ last4: '6780', confirmed: true })
    expect(changed.body.pendingPayout.effectiveAt).toBeGreaterThan(Date.now() + 23 * 3600e3)
    // It can be cancelled in that time...
    expect((await w.agent.post('/api/payments/payout/cancel')).body.pendingPayout).toBeNull()
    // ...or, once the 24 hours are up, it takes over and the old subaccount is switched off.
    await addPayout(w, '0123456780')
    await q.run('UPDATE payout_changes SET effective_at = ? WHERE user_id = ? AND applied_at IS NULL AND cancelled_at IS NULL', Date.now() - 1, w.user.id)
    const now = (await w.agent.get('/api/payments/me')).body
    expect(now.payout.last4).toBe('6780')
    expect(now.pendingPayout).toBeNull()
    expect(fake.deactivated.length).toBeGreaterThan(0)
  })

  it('saves a card from a refunded ₦50 check, only for the person who started it', async () => {
    const a = await signUp('Card Owner')
    const stranger = await signUp('Stranger')
    const ref = await saveCard(a.agent, a.email)
    expect((await a.agent.get('/api/payments/me')).body.card).toEqual({ brand: 'visa', last4: '4081', exp: '12/30', bank: 'TEST BANK' })
    expect(fake.refunds.at(-1)).toEqual({ transaction: ref })
    const refunds = fake.refunds.length
    expect((await a.agent.post('/api/payments/verify').send({ reference: ref })).body.ok).toBe(true) // again: no second refund
    expect(fake.refunds.length).toBe(refunds)
    expect((await stranger.agent.post('/api/payments/verify').send({ reference: ref })).status).toBe(404)
    expect((await a.agent.delete('/api/payments/card')).body.card).toBeNull()
  })
})

describe('paying for a Quick Job', () => {
  it('needs a numeric price and a card to hire, and a bank account to accept', async () => {
    const poster = await signUp('No Card Yet')
    const worker = await signUp('No Bank Yet')
    const job = (await poster.agent.post('/api/jobs').send({ title: 'Paint a wall', category: 'painting', budget: '15,000', currency: 'NGN' })).body.job
    await worker.agent.post(`/api/jobs/${job.id}/interest`)
    const hire = (price) => poster.agent.post(`/api/jobs/${job.id}/applicants/${worker.user.id}`).send({ action: 'hire', price })
    expect((await hire('about 15k')).status).toBe(400)
    const noCard = await hire('15,000')
    expect(noCard.status).toBe(400)
    expect(noCard.body.code).toBe('card_required')
    await saveCard(poster.agent, poster.email)
    const hired = await hire('15,000')
    expect(hired.body.payable).toBe(true)
    expect(hired.body.payment).toMatchObject({ status: 'not_started', amount: 1500000, fee: feeFor(1500000) })
    const accept = await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    expect(accept.body.code).toBe('payout_required')
    await addPayout(worker)
    expect((await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })).body.job.status).toBe('in_progress')
  })

  it('charges the saved card straight to the worker when the poster marks it done', async () => {
    const { poster, worker, job } = await startedJob({ price: '20,000' })
    const done = await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    expect(done.body.payment.status).toBe('paid')
    const fee = feeFor(2000000)
    expect(fake.charges.at(-1)).toMatchObject({ authorization_code: 'AUTH_test', amount: 2000000 + fee, transaction_charge: fee, bearer: 'account', currency: 'NGN' })
    expect(fake.charges.at(-1).subaccount).toMatch(/^ACCT_/)
    expect((await worker.agent.get(`/api/jobs/${job.id}`)).body.payment).toMatchObject({ status: 'paid', amount: 2000000 })
    // Nobody else sees the money.
    expect((await request(app).get(`/api/jobs/${job.id}`)).body.payment).toBeNull()
    expect((await poster.agent.post(`/api/jobs/${job.id}/payment/charge`)).status).toBe(400)
  })

  it('waits for the poster when the worker marks it done', async () => {
    const { poster, worker, job } = await startedJob()
    const charges = fake.charges.length
    const done = await worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    expect(done.body.payment.status).toBe('awaiting')
    expect(done.body.payment.confirmBy).toBeGreaterThan(Date.now())
    expect(fake.charges.length).toBe(charges)
    expect((await worker.agent.post(`/api/jobs/${job.id}/payment/charge`)).status).toBe(403)
    const paid = await poster.agent.post(`/api/jobs/${job.id}/payment/charge`)
    expect(paid.body.payment.status).toBe('paid')
  })

  it('does not charge while a problem is reported, and cancels if the team decides so', async () => {
    const { poster, worker, job } = await startedJob()
    await worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    await poster.agent.post(`/api/jobs/${job.id}/dispute`).send({ reason: 'The tap still leaks.' })
    expect((await poster.agent.post(`/api/jobs/${job.id}/payment/charge`)).status).toBe(400)
    const admin = await signUp('Payments Admin')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
    const d = (await admin.agent.get('/api/admin/disputes')).body.disputes.find((x) => x.jobId === job.id)
    await admin.agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'cancelled' })
    expect((await poster.agent.get(`/api/jobs/${job.id}`)).body.payment.status).toBe('cancelled')
  })

  it('falls back to Pay now when the card is declined, settled by a signed webhook', async () => {
    const { poster, job } = await startedJob({ price: '5,000' })
    fake.chargeFails = true
    const done = await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    expect(done.body.payment).toMatchObject({ status: 'due', failure: 'Declined' })

    const url = (await poster.agent.post(`/api/jobs/${job.id}/payment/checkout`)).body.url
    expect(url).toMatch(/^https:\/\/checkout\.paystack\.com\//)
    const init = fake.initialized.at(-1)
    expect(init).toMatchObject({ amount: 500000 + feeFor(500000), transaction_charge: feeFor(500000), bearer: 'account' })
    expect(init.callback_url).toContain(`/jobs?job=${job.id}&paystack=pay`)

    const event = (amount) => JSON.stringify({ event: 'charge.success', data: { reference: init.reference, status: 'success', amount, currency: 'NGN' } })
    const sign = (raw) => crypto.createHmac('sha512', SECRET).update(raw).digest('hex')
    const send = (raw, sig) => request(app).post('/api/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sig).send(raw)

    expect((await send(event(init.amount), 'not-a-signature')).status).toBe(401)
    expect((await poster.agent.get(`/api/jobs/${job.id}`)).body.payment.status).toBe('due')
    // The wrong amount doesn't count as paid.
    const wrong = event(100)
    expect((await send(wrong, sign(wrong))).status).toBe(200)
    expect((await poster.agent.get(`/api/jobs/${job.id}`)).body.payment.status).toBe('due')
    const right = event(init.amount)
    expect((await send(right, sign(right))).status).toBe(200)
    expect((await send(right, sign(right))).status).toBe(200) // delivered twice: fine
    const p = (await poster.agent.get(`/api/jobs/${job.id}`)).body.payment
    expect(p.status).toBe('paid')
    expect((await q.all('SELECT * FROM job_payments WHERE job_id = ?', job.id)).length).toBe(1)
  })

  it('the daily job charges jobs the poster left unconfirmed for 48 hours', async () => {
    const { worker, job } = await startedJob()
    await worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    expect((await request(app).get('/api/cron/payments')).status).toBe(401)
    const cron = () => request(app).get('/api/cron/payments').set('Authorization', 'Bearer cron-test-secret')
    await cron()
    expect((await worker.agent.get(`/api/jobs/${job.id}`)).body.payment.status).toBe('awaiting')
    await q.run('UPDATE job_payments SET created_at = ? WHERE job_id = ?', Date.now() - CONFIRM_MS - 1000, job.id)
    expect((await cron()).body.charged).toBeGreaterThanOrEqual(1)
    expect((await worker.agent.get(`/api/jobs/${job.id}`)).body.payment.status).toBe('paid')
  })

  it('leaves jobs as they were when payments are off or the job isn’t payable', async () => {
    const poster = await signUp('Dollar Poster')
    const worker = await signUp('Dollar Worker')
    // A currency Paystack isn't set up for: arranged between the two, as before.
    const job = (await poster.agent.post('/api/jobs').send({ title: 'Design a logo', category: 'design', budget: '200', currency: 'USD' })).body.job
    await worker.agent.post(`/api/jobs/${job.id}/interest`)
    const hired = await poster.agent.post(`/api/jobs/${job.id}/applicants/${worker.user.id}`).send({ action: 'hire', price: 'about $200' })
    expect(hired.status).toBe(200)
    expect(hired.body.payable).toBe(false)
    expect(hired.body.payment).toBeNull()

    delete process.env.PAYSTACK_SECRET_KEY
    try {
      expect((await request(app).get('/api/payments/config')).body.enabled).toBe(false)
      expect((await poster.agent.post('/api/payments/card').send({})).status).toBe(503)
    } finally { process.env.PAYSTACK_SECRET_KEY = SECRET }
  })
})

// ── Keeping both sides honest (server/job-safety.js) ─────────────────
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const cron = () => request(app).get('/api/cron/payments').set('Authorization', 'Bearer cron-test-secret')
async function makeAdmin() {
  const a = await signUp('Safety Admin')
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', a.user.id)
  return a
}
// A paid job up to the hire: poster with a card, worker with a bank account.
async function readyToHire({ price = '20,000', posterName = 'Poster Paying', verified = false } = {}) {
  const poster = await signUp(posterName)
  const worker = await signUp('Worker Paid')
  await saveCard(poster.agent, poster.email)
  await addPayout(worker)
  if (verified) await q.run('UPDATE users SET id_verified = 1 WHERE id IN (?, ?)', poster.user.id, worker.user.id)
  const job = (await poster.agent.post('/api/jobs').send({ title: 'Tile a floor', category: 'building', budget: price, currency: 'NGN' })).body.job
  await worker.agent.post(`/api/jobs/${job.id}/interest`)
  const hire = (body) => poster.agent.post(`/api/jobs/${job.id}/applicants/${worker.user.id}`).send({ action: 'hire', price, ...body })
  return { poster, worker, job, hire }
}
const flowOf = async (who, job) => (await who.agent.get(`/api/jobs/${job.id}`)).body

describe('hiring safely', () => {
  it('limits new accounts, and asks twice about large amounts', async () => {
    const big = await readyToHire({ price: '80,000' })
    const capped = await big.hire()
    expect(capped.status).toBe(400)
    expect(capped.body.code).toBe('new_account_limit')
    // Both ID verified: no cap, but ₦100,000 or more needs a second yes.
    const verified = await readyToHire({ price: '150,000', verified: true })
    expect((await verified.hire()).body.code).toBe('confirm_amount')
    expect((await verified.hire({ confirmLarge: true })).status).toBe(200)
  })

  it('refuses a hire where the worker’s bank account is in the poster’s name', async () => {
    fake.names = { '0123456781': 'OKAFOR ADA CHIOMA' }
    const poster = await signUp('Ada Okafor')
    const worker = await signUp('Second Account')
    await saveCard(poster.agent, poster.email)
    await addPayout(worker, '0123456781')
    const job = (await poster.agent.post('/api/jobs').send({ title: 'Fake job', category: 'other', budget: '30,000', currency: 'NGN' })).body.job
    await worker.agent.post(`/api/jobs/${job.id}/interest`)
    const r = await poster.agent.post(`/api/jobs/${job.id}/applicants/${worker.user.id}`).send({ action: 'hire', price: '30,000' })
    expect(r.body.code).toBe('same_person')
    const admin = await makeAdmin()
    const flags = (await admin.agent.get('/api/admin/flags')).body.flags
    const flag = flags.find((f) => f.kind === 'same_person' && f.jobId === job.id)
    expect(flag).toBeTruthy()
    expect((await poster.agent.get('/api/admin/flags')).status).toBe(403)
    await admin.agent.post(`/api/admin/flags/${flag.id}/clear`)
    expect((await admin.agent.get('/api/admin/flags')).body.flags.find((f) => f.id === flag.id)).toBeUndefined()
    fake.names = {}
  })

  it('keeps the card on file from the hire until it’s paid', async () => {
    const { poster, worker, job, hire } = await readyToHire()
    await hire()
    expect((await poster.agent.delete('/api/payments/card')).status).toBe(400)
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    expect((await poster.agent.delete('/api/payments/card')).status).toBe(400)
    await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    expect((await poster.agent.delete('/api/payments/card')).status).toBe(200)
  })

  it('a poster who owes a payment can’t hire again; the card is retried by itself', async () => {
    const { poster, worker, job, hire } = await readyToHire({ price: '10,000' })
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    fake.chargeFails = true
    const due = (await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })).body.payment
    expect(due.status).toBe('due')
    expect(due.retryAt).toBeGreaterThan(Date.now())
    // A new job can't be hired for until it's paid.
    const other = await signUp('Next Worker')
    await addPayout(other)
    const job2 = (await poster.agent.post('/api/jobs').send({ title: 'Another', category: 'other', budget: '5,000', currency: 'NGN' })).body.job
    await other.agent.post(`/api/jobs/${job2.id}/interest`)
    const blocked = await poster.agent.post(`/api/jobs/${job2.id}/applicants/${other.user.id}`).send({ action: 'hire', price: '5,000' })
    expect(blocked.body.code).toBe('payment_owed')
    // The retry comes round, the card works this time.
    fake.chargeFails = false
    await q.run("UPDATE job_payments SET next_try_at = ? WHERE job_id = ? AND kind = 'job'", Date.now() - 1, job.id)
    expect((await cron()).body.retried).toBeGreaterThanOrEqual(1)
    expect((await flowOf(poster, job)).payment.status).toBe('paid')
    expect((await poster.agent.post(`/api/jobs/${job2.id}/applicants/${other.user.id}`).send({ action: 'hire', price: '5,000' })).status).toBe(200)
    // It went through, but late: it doesn't count as paid on time.
    expect((await request(app).get(`/api/users/${poster.user.id}/reviews`)).body.record.asPoster).toMatchObject({ paid: 1, onTime: 0, owed: 0 })
  })
})

describe('the money between hire and done', () => {
  it('charges an up-front part when the work starts, and the rest at the end', async () => {
    const { worker, job, hire, poster } = await readyToHire({ price: '20,000' })
    expect((await hire({ upfront: '15,000' })).status).toBe(400) // more than half
    const hired = await hire({ upfront: '5,000' })
    expect(hired.body.agreement.upfront.amount).toBe(500000)
    expect(hired.body.payment).toMatchObject({ amount: 1500000 })
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    expect(fake.charges.at(-1)).toMatchObject({ amount: 500000 + feeFor(500000), metadata: expect.objectContaining({ kind: 'upfront' }) })
    const f = await flowOf(worker, job)
    expect(f.extras[0]).toMatchObject({ kind: 'upfront', status: 'paid' })
    await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    expect(fake.charges.at(-1)).toMatchObject({ amount: 1500000 + feeFor(1500000) })
  })

  it('takes a price change only when the other side accepts it', async () => {
    const { worker, job, hire, poster } = await readyToHire({ price: '10,000' })
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    expect((await worker.agent.post(`/api/jobs/${job.id}/price`).send({ price: 'more' })).status).toBe(400)
    const proposed = (await worker.agent.post(`/api/jobs/${job.id}/price`).send({ price: '12,500', note: 'Two extra taps' })).body.priceChange
    expect(proposed).toMatchObject({ byMe: true, price: '12,500' })
    expect((await worker.agent.post(`/api/jobs/${job.id}/price/${proposed.id}`).send({ accept: true })).status).toBe(400)
    const accepted = await poster.agent.post(`/api/jobs/${job.id}/price/${proposed.id}`).send({ accept: true })
    expect(accepted.body.payment.amount).toBe(1250000)
    expect(accepted.body.priceChange).toBeNull()
    // Declining a second one changes nothing.
    const again = (await poster.agent.post(`/api/jobs/${job.id}/price`).send({ price: '9,000' })).body.priceChange
    await worker.agent.post(`/api/jobs/${job.id}/price/${again.id}`).send({ accept: false })
    expect((await flowOf(poster, job)).payment.amount).toBe(1250000)
    const third = (await poster.agent.post(`/api/jobs/${job.id}/price`).send({ price: '9,500' })).body.priceChange
    expect((await poster.agent.post(`/api/jobs/${job.id}/price/${third.id}`).send({ cancel: true })).body.priceChange).toBeNull()
  })

  it('charges a cancellation fee once the worker has been on it for an hour', async () => {
    const { worker, job, hire, poster } = await readyToHire({ price: '20,000' })
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    expect((await flowOf(poster, job)).cancelFee).toBeNull() // still within the hour
    await q.run('UPDATE job_agreements SET accepted_at = ? WHERE job_id = ?', Date.now() - 2 * 3600e3, job.id)
    expect((await flowOf(poster, job)).cancelFee).toMatchObject({ amount: 200000 })
    const asked = await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'cancelled' })
    expect(asked.body.code).toBe('cancel_fee')
    const done = await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'cancelled', acceptFee: true })
    expect(done.body.job.status).toBe('cancelled')
    expect(fake.charges.at(-1)).toMatchObject({ amount: 200000 + feeFor(200000), metadata: expect.objectContaining({ kind: 'cancel_fee' }) })
    expect((await request(app).get(`/api/users/${poster.user.id}/reviews`)).body.record.asPoster.lateCancels).toBe(1)
  })

  it('lets the poster send the work back twice before confirming, with proof photos', async () => {
    const { worker, job, hire, poster } = await readyToHire()
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    expect((await worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed', photos: ['data:text/plain;base64,aGk='] })).status).toBe(400)
    const done = await worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed', photos: [PNG] })
    expect(done.body.payment.status).toBe('awaiting')
    const photo = done.body.photos[0]
    expect(photo.purpose).toBe('proof')
    expect((await poster.agent.get(photo.url)).headers['content-type']).toMatch(/image\/png/)
    expect((await (await signUp('Nosy')).agent.get(photo.url)).status).toBe(404)
    // Only the poster can send the work back (and once there are photos of
    // the work, they can't claim a no-show: checked in the loop).
    expect((await worker.agent.post(`/api/jobs/${job.id}/changes`).send({ note: 'Please redo the corners' })).status).toBe(403)
    for (let round = 1; round <= 2; round++) {
      const back = await poster.agent.post(`/api/jobs/${job.id}/changes`).send({ note: 'The corner tiles are loose.' })
      expect(back.body.job.status).toBe('in_progress')
      expect(back.body.agreement.changesLeft).toBe(2 - round)
      expect((await poster.agent.post(`/api/jobs/${job.id}/no-show`)).status).toBe(400)
      expect((await worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })).body.payment.status).toBe('awaiting')
    }
    expect((await poster.agent.post(`/api/jobs/${job.id}/changes`).send({ note: 'Still not right at all.' })).status).toBe(400)
    expect((await poster.agent.post(`/api/jobs/${job.id}/payment/charge`)).body.payment.status).toBe('paid')
    expect((await q.all("SELECT status FROM job_payments WHERE job_id = ? AND kind = 'job'", job.id)).map((r) => r.status).sort()).toEqual(['paid', 'reopened', 'reopened'])
  })

  it('reminds the poster before the automatic charge, once each time', async () => {
    const { worker, job, hire } = await readyToHire()
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    await worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    await q.run("UPDATE job_payments SET created_at = ? WHERE job_id = ? AND kind = 'job'", Date.now() - CONFIRM_MS + 20 * 3600e3, job.id)
    expect((await cron()).body.reminded).toBeGreaterThanOrEqual(1)
    const after = (await q.get("SELECT reminded FROM job_payments WHERE job_id = ? AND kind = 'job'", job.id)).reminded
    expect(after).toBe(1)
    await cron()
    expect((await q.get("SELECT reminded FROM job_payments WHERE job_id = ? AND kind = 'job'", job.id)).reminded).toBe(1)
    await q.run("UPDATE job_payments SET created_at = ? WHERE job_id = ? AND kind = 'job'", Date.now() - CONFIRM_MS + 2 * 3600e3, job.id)
    await cron()
    expect((await q.get("SELECT reminded FROM job_payments WHERE job_id = ? AND kind = 'job'", job.id)).reminded).toBe(3)
  })
})

describe('no-shows, reports and reviews', () => {
  it('a no-show cancels for free, counts on the worker, and can be contested', async () => {
    const { worker, job, hire, poster } = await readyToHire()
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    expect((await worker.agent.post(`/api/jobs/${job.id}/no-show`)).status).toBe(403)
    const gone = await poster.agent.post(`/api/jobs/${job.id}/no-show`)
    expect(gone.body.job.status).toBe('cancelled')
    expect(gone.body.canReview).toBe(true)
    expect((await request(app).get(`/api/users/${worker.user.id}/reviews`)).body.record.asWorker.noShows).toBe(1)
    await poster.agent.post(`/api/jobs/${job.id}/review`).send({ rating: 1, body: 'Never came.' })
    // The worker says they did come.
    const contest = await worker.agent.post(`/api/jobs/${job.id}/dispute`).send({ reason: 'I came at 9am and nobody opened the gate.', photos: [PNG] })
    expect(contest.body.dispute).toMatchObject({ category: 'no_show', byMe: true })
    const admin = await makeAdmin()
    const d = (await admin.agent.get('/api/admin/disputes')).body.disputes.find((x) => x.jobId === job.id)
    const detail = (await admin.agent.get(`/api/admin/disputes/${d.id}`)).body
    expect(detail.events.map((e) => e.action)).toEqual(expect.arrayContaining(['hired', 'accepted', 'no_show', 'reported']))
    expect(detail.photos.length).toBe(1)
    expect((await admin.agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'pay_full', note: 'The gate camera shows the worker arriving.' })).body.ok).toBe(true)
    expect((await request(app).get(`/api/users/${worker.user.id}/reviews`)).body.record.asWorker.noShows).toBe(0)
    expect((await flowOf(worker, job)).payment.status).toBe('paid')
    expect((await admin.agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'cancel' })).status).toBe(400)
  })

  it('reports need a reason, get the other side’s answer, and can end in part payment', async () => {
    const { worker, job, hire, poster } = await readyToHire({ price: '20,000' })
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    await worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    expect((await poster.agent.post(`/api/jobs/${job.id}/dispute`).send({ reason: 'bad' })).status).toBe(400)
    const r = await poster.agent.post(`/api/jobs/${job.id}/dispute`).send({ category: 'poor_quality', reason: 'Half the floor is uneven.', photos: [PNG] })
    expect(r.body.dispute).toMatchObject({ category: 'poor_quality', canRespond: false })
    expect((await poster.agent.post(`/api/jobs/${job.id}/dispute`).send({ reason: 'And another thing here.' })).status).toBe(400)
    expect((await poster.agent.post(`/api/jobs/${job.id}/dispute/respond`).send({ response: 'Answering myself' })).status).toBe(403)
    expect((await flowOf(worker, job)).dispute.canRespond).toBe(true)
    const answered = await worker.agent.post(`/api/jobs/${job.id}/dispute/respond`).send({ response: 'Only one corner, I offered to fix it.' })
    expect(answered.body.dispute.response).toMatch(/one corner/)
    expect((await worker.agent.post(`/api/jobs/${job.id}/dispute/respond`).send({ response: 'Saying it twice now.' })).status).toBe(400)
    // Nothing is charged while it's open, even after 48 hours.
    await q.run("UPDATE job_payments SET created_at = ? WHERE job_id = ? AND kind = 'job'", Date.now() - CONFIRM_MS - 1000, job.id)
    await cron()
    expect((await flowOf(poster, job)).payment.status).toBe('awaiting')
    const admin = await makeAdmin()
    const d = (await admin.agent.get('/api/admin/disputes')).body.disputes.find((x) => x.jobId === job.id)
    expect(d).toMatchObject({ category: 'poor_quality', answered: true })
    expect((await admin.agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'pay_part', amount: '25,000' })).status).toBe(400)
    await admin.agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'pay_part', amount: '15,000' })
    expect(fake.charges.at(-1)).toMatchObject({ amount: 1500000 + feeFor(1500000) })
    expect((await flowOf(poster, job)).dispute).toMatchObject({ outcome: 'pay_part' })
    const record = (await admin.agent.get(`/api/admin/disputes/${d.id}`)).body
    expect(record.payments.find((p) => p.kind === 'job' && p.status === 'paid').how).toBe('team')
  })

  it('stops someone filing reports for a while after two baseless ones', async () => {
    const admin = await makeAdmin()
    const poster = await signUp('Serial Reporter')
    for (let i = 0; i < 3; i++) {
      const worker = await signUp(`Reported Worker ${i}`)
      const job = (await poster.agent.post('/api/jobs').send({ title: `Unpaid help ${i}`, category: 'other', budget: '', currency: 'USD' })).body.job
      await worker.agent.post(`/api/jobs/${job.id}/interest`)
      await poster.agent.post(`/api/jobs/${job.id}/applicants/${worker.user.id}`).send({ action: 'hire', price: 'free' })
      const r = await poster.agent.post(`/api/jobs/${job.id}/dispute`).send({ reason: 'They did nothing at all.' })
      if (i === 2) { expect(r.body.code).toBe('reports_paused'); break }
      const d = (await admin.agent.get('/api/admin/disputes')).body.disputes.find((x) => x.jobId === job.id)
      await admin.agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'pay_full', unfounded: true })
    }
  })

  it('keeps reviews hidden until both are in', async () => {
    const { worker, job, hire, poster } = await readyToHire()
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    await poster.agent.post(`/api/jobs/${job.id}/review`).send({ rating: 2, body: 'Slow.' })
    const w = await flowOf(worker, job)
    expect(w.theirReview).toBeNull()
    expect(w.reviewWaiting).toBe(true)
    expect((await request(app).get(`/api/users/${worker.user.id}/reviews`)).body.count).toBe(0)
    // The poster can still change theirs while it's hidden.
    await poster.agent.post(`/api/jobs/${job.id}/review`).send({ rating: 3, body: 'Slow, but tidy.' })
    await worker.agent.post(`/api/jobs/${job.id}/review`).send({ rating: 5 })
    expect((await flowOf(worker, job)).theirReview.rating).toBe(3)
    expect((await request(app).get(`/api/users/${worker.user.id}/reviews`)).body.count).toBe(1)
    expect((await poster.agent.post(`/api/jobs/${job.id}/review`).send({ rating: 5 })).status).toBe(400)
  })
})

describe('card and bank safety', () => {
  it('flags one card on two accounts, and limits card checks', async () => {
    const a = await signUp('Card One')
    const b = await signUp('Card Two')
    CARD_AUTH.signature = 'SIG_same_card'
    try {
      await saveCard(a.agent, a.email)
      await saveCard(b.agent, b.email)
    } finally { delete CARD_AUTH.signature }
    expect(await q.get("SELECT 1 FROM risk_flags WHERE user_id = ? AND kind = 'shared_card'", b.user.id)).toBeTruthy()
    process.env.RATE_LIMITS = 'on'
    try {
      const c = await signUp('Card Tester')
      const tries = []
      for (let i = 0; i < 6; i++) tries.push((await c.agent.post('/api/payments/card').send({})).status)
      expect(tries.at(-1)).toBe(429)
    } finally { process.env.RATE_LIMITS = 'off' }
  })

  it('records chargebacks: the poster can’t hire until it’s settled', async () => {
    const { worker, job, hire, poster } = await readyToHire({ price: '6,000' })
    await hire()
    await worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })
    await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
    const ref = fake.charges.at(-1).reference
    const sign = (raw) => crypto.createHmac('sha512', SECRET).update(raw).digest('hex')
    const send = (event) => {
      const raw = JSON.stringify({ event, data: { transaction: { reference: ref }, resolution: 'merchant-accepted' } })
      return request(app).post('/api/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sign(raw)).send(raw)
    }
    await send('charge.dispute.create')
    expect(await q.get("SELECT 1 FROM risk_flags WHERE user_id = ? AND kind = 'chargeback'", poster.user.id)).toBeTruthy()
    const other = await signUp('After Chargeback')
    await addPayout(other)
    const job2 = (await poster.agent.post('/api/jobs').send({ title: 'Next', category: 'other', budget: '5,000', currency: 'NGN' })).body.job
    await other.agent.post(`/api/jobs/${job2.id}/interest`)
    const hire2 = () => poster.agent.post(`/api/jobs/${job2.id}/applicants/${other.user.id}`).send({ action: 'hire', price: '5,000' })
    expect((await hire2()).body.code).toBe('payment_owed')
    await send('charge.dispute.resolve')
    expect((await hire2()).status).toBe(200)
    expect((await request(app).get(`/api/users/${poster.user.id}/reviews`)).body.record.asPoster.chargebacks).toBe(1)
  })
})

// Funds for an event (Nuel, Nov 21): people give through Paystack, straight
// to the host's bank account, with the processing fee added on top.
describe('event funds', () => {
  async function eventWithPayout() {
    const host = await signUp('Fund Host')
    const ev = (await host.agent.post('/api/events').send({ title: 'Fundraiser Night', date: '2099-02-02', category: 'music', audience: 'public' })).body.event
    return { host, ev }
  }

  it('needs a bank account before collecting', async () => {
    const { host, ev } = await eventWithPayout()
    const res = await host.agent.put(`/api/events/${ev.id}/funds`).send({ open: true })
    expect(res.status).toBe(400)
    expect(res.body.needsPayout).toBe(true)
  })

  it('splits a gift to the host’s subaccount and counts it once Paystack confirms', async () => {
    const { host, ev } = await eventWithPayout()
    expect((await addPayout(host, '0123456781')).status).toBe(200)
    const on = await host.agent.put(`/api/events/${ev.id}/funds`).send({ open: true, goal: '₦100,000', note: 'Sound and venue' })
    expect(on.status).toBe(200)
    expect(on.body).toMatchObject({ open: true, goal: 10000000, note: 'Sound and venue', raised: 0, isHost: true, hasPayout: true })

    const guest = await signUp('Kind Guest')
    expect((await guest.agent.post(`/api/events/${ev.id}/funds/checkout`).send({ amount: '35k' })).status).toBe(400)
    const give = await guest.agent.post(`/api/events/${ev.id}/funds/checkout`).send({ amount: '₦5,000' })
    expect(give.status).toBe(200)
    const init = fake.initialized.at(-1)
    const fee = feeFor(500000)
    expect(init).toMatchObject({ amount: 500000 + fee, currency: 'NGN', transaction_charge: fee, bearer: 'account', metadata: { purpose: 'event_fund', eventId: ev.id } })
    expect(init.subaccount).toMatch(/^ACCT_/)

    // Paystack saying a different amount is not trusted.
    fake.verified[init.reference] = { status: 'success', amount: 100, currency: 'NGN' }
    expect((await guest.agent.post('/api/payments/verify').send({ reference: init.reference })).body.ok).toBe(false)
    expect((await guest.agent.get(`/api/events/${ev.id}/funds`)).body.raised).toBe(0)

    fake.verified[init.reference] = { status: 'success', amount: 500000 + fee, currency: 'NGN' }
    const done = await guest.agent.post('/api/payments/verify').send({ reference: init.reference })
    expect(done.body).toMatchObject({ ok: true, kind: 'event', eventId: ev.id })
    // Verifying twice doesn't count the gift twice.
    await guest.agent.post('/api/payments/verify').send({ reference: init.reference })
    expect((await guest.agent.get(`/api/events/${ev.id}/funds`)).body).toMatchObject({ raised: 500000, count: 1, open: true })

    // Someone else can't verify a gift that isn't theirs.
    const other = await signUp('Nosy One')
    expect((await other.agent.post('/api/payments/verify').send({ reference: init.reference })).status).toBe(404)

    // Stopping closes it to new gifts.
    await host.agent.put(`/api/events/${ev.id}/funds`).send({ open: false })
    expect((await guest.agent.post(`/api/events/${ev.id}/funds/checkout`).send({ amount: '₦1,000' })).status).toBe(404)
  })

  it('only lets the person who made the event collect funds', async () => {
    const { ev } = await eventWithPayout()
    const stranger = await signUp('Not The Host')
    expect((await stranger.agent.put(`/api/events/${ev.id}/funds`).send({ open: true })).status).toBe(403)
  })
})

// Nuel, Dec 24: profiles use display names and nicknames, so the check that a
// payout account is the member's own compares the bank's name with a legal
// name they give for it.
describe('legal name for payouts', () => {
  const flagsOf = (userId, kind = 'name_mismatch') => q.all('SELECT detail FROM risk_flags WHERE user_id = ? AND kind = ?', userId, kind)

  it('matches names whatever the case, spacing, order or a middle name', () => {
    const m = (bank, legalName, displayName) => bankNameMatches(bank, { legalName, displayName })
    expect(m('SAMPLETON ADAEZE GRACE', 'Adaeze Sampleton')).toBe(true)
    expect(m('SAMPLETON  ADAEZE', '  adaeze   grace sampleton ')).toBe(true)
    expect(m('Okafor Ada Chioma', 'Ada Okafor', 'Nuel')).toBe(true)
    // Accents and dots inside a name, which banks leave out.
    expect(m('OLAYINKA ADEBAYO', 'Ọláyinká Adébáyọ̀')).toBe(true)
    // One shared surname isn't enough against a legal name...
    expect(m('SAMPLETON TUNDE', 'Adaeze Sampleton')).toBe(false)
    // ...and a legal name always wins over the display name.
    expect(m('SAMPLETON TUNDE', 'Adaeze Sampleton', 'Tunde')).toBe(false)
    // Without one, the display name (often a nickname) only needs one name in common.
    expect(m('SAMPLETON ADAEZE GRACE', '', 'Nuel')).toBe(false)
    expect(m('SAMPLETON ADAEZE GRACE', '', 'Ada Sampleton')).toBe(true)
    expect(m('', 'Anyone At All')).toBe(true)
  })

  it('asks for a legal name when a bank account is added, and keeps it private', async () => {
    const w = await signUp('Nuel')
    const noName = await w.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber: '0123456789' })
    expect(noName.status).toBe(400)
    expect(noName.body.error).toMatch(/legal name/)
    expect((await w.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber: '0123456789', legalName: 'Nuel' })).status).toBe(400)
    fake.names = { '0123456782': 'SAMPLETON ADAEZE GRACE' }
    try {
      const started = await w.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber: '0123456782', legalName: '  Adaeze   Sampleton ' })
      expect(started.body.pendingPayout).toMatchObject({ legalName: 'Adaeze Sampleton', nameMatches: true })
      const ok = await addPayout(w, '0123456782', 'Adaeze Grace Sampleton')
      expect(ok.body.payout).toMatchObject({ accountName: 'SAMPLETON ADAEZE GRACE', legalName: 'Adaeze Grace Sampleton' })
      // The bank's name matches the legal name, so there's nothing for the
      // team to look at, even though the profile name is a nickname.
      expect(await flagsOf(w.user.id)).toEqual([])
      // Not on the profile, and the profile name is unchanged.
      const profile = (await request(app).get(`/api/users/${w.user.id}`)).body
      expect(JSON.stringify(profile)).not.toMatch(/Adaeze/)
      expect((await w.agent.get('/api/auth/me')).body.user.name).toBe('Nuel')
    } finally { fake.names = {} }
  })

  it('flags a bank account whose name doesn’t match the legal name given', async () => {
    const w = await signUp('Kemi Adeyemi')
    fake.names = { '0123456783': 'OKONKWO CHIDI' }
    try {
      const started = await w.agent.post('/api/payments/payout').send({ bankCode: '058', accountNumber: '0123456783', legalName: 'Kemi Adeyemi' })
      expect(started.body.pendingPayout.nameMatches).toBe(false)
      await addPayout(w, '0123456783', 'Kemi Adeyemi')
    } finally { fake.names = {} }
    const [flag] = await flagsOf(w.user.id)
    expect(flag.detail).toMatch(/OKONKWO CHIDI/)
    expect(flag.detail).toMatch(/legal name they gave \(“Kemi Adeyemi”\)/)
    // The note doesn't keep their name once the account is deleted.
    const gone = await w.agent.delete('/api/auth/me').send({ password: w.password, confirm: 'DELETE' })
    expect(gone.status, JSON.stringify(gone.body)).toBe(200)
    expect((await flagsOf(w.user.id))[0].detail).toBe('')
  })

  it('lets members with an older bank account add a legal name, and checks it again', async () => {
    const w = await signUp('Nuel')
    fake.names = { '0123456784': 'SAMPLETON ADAEZE GRACE' }
    try { await addPayout(w, '0123456784', 'Adaeze Sampleton') } finally { fake.names = {} }
    // As if it had been added before legal names were asked for.
    await q.run('UPDATE payout_accounts SET legal_name = NULL WHERE user_id = ?', w.user.id)
    await q.run('DELETE FROM risk_flags WHERE user_id = ?', w.user.id)
    expect((await w.agent.get('/api/payments/me')).body.payout.legalName).toBe('')
    expect((await w.agent.post('/api/payments/payout/legal-name').send({ legalName: 'Ada' })).status).toBe(400)
    const saved = await w.agent.post('/api/payments/payout/legal-name').send({ legalName: 'adaeze sampleton' })
    expect(saved.status).toBe(200)
    expect(saved.body.payout).toMatchObject({ legalName: 'adaeze sampleton', last4: '6784' })
    expect(await flagsOf(w.user.id)).toEqual([])
    // A correction is checked too.
    await w.agent.post('/api/payments/payout/legal-name').send({ legalName: 'Somebody Else' })
    expect((await flagsOf(w.user.id))[0].detail).toMatch(/Somebody Else/)
    // No bank account, nothing to name.
    const none = await signUp('No Bank Yet')
    expect((await none.agent.post('/api/payments/payout/legal-name').send({ legalName: 'No Bank' })).status).toBe(400)
  })

  it('keeps a legal name through a change of bank account made without one', async () => {
    const w = await signUp('Keeps Name')
    await addPayout(w, '0123456789', 'Worker One')
    await addPayout(w, '0123456780', 'Worker One')
    await q.run('UPDATE payout_changes SET legal_name = NULL, effective_at = ? WHERE user_id = ? AND applied_at IS NULL AND confirmed_at IS NOT NULL', Date.now() - 1, w.user.id)
    const me = (await w.agent.get('/api/payments/me')).body
    expect(me.payout).toMatchObject({ last4: '6780', legalName: 'Worker One' })
  })

  it('reminds a worker on a paid job to add a legal name, without stopping anything', async () => {
    const { worker, job } = await startedJob()
    expect((await worker.agent.get(`/api/jobs/${job.id}`)).body.addLegalName).toBe(false)
    await q.run('UPDATE payout_accounts SET legal_name = NULL WHERE user_id = ?', worker.user.id)
    expect((await worker.agent.get(`/api/jobs/${job.id}`)).body.addLegalName).toBe(true)
    await worker.agent.post('/api/payments/payout/legal-name').send({ legalName: 'Worker One' })
    expect((await worker.agent.get(`/api/jobs/${job.id}`)).body.addLegalName).toBe(false)
  })

  it('refuses a hire where the worker’s bank account is in the poster’s legal name', async () => {
    fake.names = { '0123456785': 'SAMPLETON ADAEZE', '0123456786': 'SAMPLETON ADAEZE GRACE' }
    try {
      const poster = await signUp('Nuel')
      const worker = await signUp('Other Account')
      await saveCard(poster.agent, poster.email)
      await addPayout(poster, '0123456785', 'Adaeze Sampleton')
      await addPayout(worker, '0123456786', 'Tunde Bello')
      const job = (await poster.agent.post('/api/jobs').send({ title: 'Self hire', category: 'other', budget: '30,000', currency: 'NGN' })).body.job
      await worker.agent.post(`/api/jobs/${job.id}/interest`)
      const r = await poster.agent.post(`/api/jobs/${job.id}/applicants/${worker.user.id}`).send({ action: 'hire', price: '30,000' })
      expect(r.body.code).toBe('same_person')
    } finally { fake.names = {} }
  })
})

describe('one charge per job', () => {
  const chargesFor = (job) => fake.charges.filter((c) => c.metadata.jobId === job.id)
  const pagesFor = (job) => fake.initialized.filter((c) => c.metadata.jobId === job.id)
  const paidRows = (job) => q.all("SELECT * FROM job_payments WHERE job_id = ? AND status = 'paid'", job.id)
  const notice = (init) => {
    const raw = JSON.stringify({ event: 'charge.success', data: { reference: init.reference, status: 'success', amount: init.amount, currency: 'NGN' } })
    return request(app).post('/api/paystack/webhook').set('Content-Type', 'application/json')
      .set('x-paystack-signature', crypto.createHmac('sha512', SECRET).update(raw).digest('hex')).send(raw)
  }
  const done = (who, job) => who.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed' })
  const checkout = (who, job) => who.agent.post(`/api/jobs/${job.id}/payment/checkout`)
  const charge = (who, job) => who.agent.post(`/api/jobs/${job.id}/payment/charge`)
  // A finished job whose card was declined.
  async function owedJob() {
    const out = await startedJob()
    fake.chargeFails = true
    expect((await done(out.poster, out.job)).body.payment.status).toBe('due')
    fake.chargeFails = false
    return out
  }

  it('makes one payment when both sides mark it done together', async () => {
    for (let i = 0; i < 3; i++) {
      const { poster, worker, job } = await startedJob()
      fake.slow = 30
      const both = await Promise.all([done(poster, job), done(worker, job), done(poster, job), done(worker, job)])
      // One that arrives after the job is done is told so; none of them fail.
      for (const r of both) expect([200, 400]).toContain(r.status)
      const rows = await q.all('SELECT * FROM job_payments WHERE job_id = ?', job.id)
      expect(rows.length).toBe(1)
      if (rows[0].status === 'awaiting') await charge(poster, job)
      expect(chargesFor(job).length).toBe(1)
      expect((await paidRows(job)).length).toBe(1)
    }
  })

  it('asks for the up-front part once, however many times the worker accepts', async () => {
    const { worker, job, hire } = await readyToHire()
    await hire({ upfront: '5,000' })
    fake.slow = 30
    await Promise.all([1, 2, 3].map(() => worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true })))
    expect(chargesFor(job).length).toBe(1)
  })

  it('leaves an up-front part that is still going through out of the final charge', async () => {
    const { poster, worker, job, hire } = await readyToHire({ price: '20,000' })
    await hire({ upfront: '5,000' })
    fake.slow = 300
    const accepting = worker.agent.post(`/api/jobs/${job.id}/agreement`).send({ accept: true }).then((r) => r)
    await vi.waitFor(() => expect(chargesFor(job).length).toBe(1), { timeout: 5000, interval: 5 })
    await done(poster, job)
    await accepting
    expect((await paidRows(job)).reduce((s, r) => s + Number(r.amount), 0)).toBe(2000000)
  })

  it('opens one payment page, and holds the saved card back while it can be paid', async () => {
    const { poster, job } = await owedJob()
    const first = (await checkout(poster, job)).body.url
    expect((await checkout(poster, job)).body.url).toBe(first)
    expect(pagesFor(job).length).toBe(1)
    const before = chargesFor(job).length
    expect((await charge(poster, job)).status).toBe(400)
    await q.run('UPDATE job_payments SET next_try_at = ? WHERE job_id = ?', Date.now() - 1, job.id)
    await cron()
    expect(chargesFor(job).length).toBe(before)
    // Paid there, and told about it more than once.
    const page = pagesFor(job)[0]
    await Promise.all([notice(page), notice(page), notice(page)])
    expect((await flowOf(poster, job)).payment.status).toBe('paid')
    expect((await charge(poster, job)).status).toBe(400)
    expect((await checkout(poster, job)).status).toBe(400)
    expect(chargesFor(job).length).toBe(before)
    expect(await q.get("SELECT 1 FROM risk_flags WHERE job_id = ? AND kind = 'paid_twice'", job.id)).toBeFalsy()
  })

  it('only starts one of the card and a payment page when both are asked for together', async () => {
    const { poster, job } = await owedJob()
    const before = chargesFor(job).length
    fake.slow = 30
    await Promise.all([charge(poster, job), checkout(poster, job), charge(poster, job), checkout(poster, job)])
    expect(chargesFor(job).length - before + pagesFor(job).length).toBe(1)
  })

  it('counts a payment made on the page even if nobody told us before the card is due', async () => {
    const { poster, job } = await owedJob()
    await checkout(poster, job)
    const page = pagesFor(job)[0]
    const before = chargesFor(job).length
    fake.verified[page.reference] = { status: 'success', amount: page.amount, currency: 'NGN' }
    // Even after the page's day is up, Paystack is asked before the card is used.
    await q.run('UPDATE job_payment_refs SET created_at = created_at - ? WHERE reference = ?', 48 * 3600e3, page.reference)
    await q.run('UPDATE job_payments SET next_try_at = ? WHERE job_id = ?', Date.now() - 1, job.id)
    await cron()
    expect(chargesFor(job).length).toBe(before)
    expect((await flowOf(poster, job)).payment.status).toBe('paid')
  })

  it('goes back to the card once a page has been left for a day', async () => {
    const { poster, job } = await owedJob()
    await checkout(poster, job)
    const page = pagesFor(job)[0]
    fake.verified[page.reference] = { status: 'abandoned', amount: page.amount, currency: 'NGN' }
    await q.run('UPDATE job_payment_refs SET created_at = created_at - ? WHERE reference = ?', 25 * 3600e3, page.reference)
    expect((await charge(poster, job)).body.payment.status).toBe('paid')
    // Money that still arrives on it is flagged for the team, never lost.
    await notice(page)
    await notice(page)
    expect((await paidRows(job)).length).toBe(1)
    expect((await q.all("SELECT * FROM risk_flags WHERE job_id = ? AND kind = 'paid_twice'", job.id)).length).toBe(1)
  })

  it('keeps a card payment whose answer never came back, and starts no other', async () => {
    const { poster, job } = await startedJob()
    fake.noAnswer = true
    fake.bankDown = true
    expect((await done(poster, job)).body.payment.status).toBe('due')
    const [sent] = chargesFor(job)
    fake.noAnswer = false
    expect((await charge(poster, job)).status).toBe(400)
    expect((await checkout(poster, job)).status).toBe(400)
    fake.bankDown = false
    fake.verified[sent.reference] = { status: 'success', amount: sent.amount, currency: 'NGN' }
    expect((await charge(poster, job)).body.payment.status).toBe('paid')
    expect(chargesFor(job).length).toBe(1)
    expect(pagesFor(job).length).toBe(0)
    expect((await paidRows(job))[0].reference).toBe(sent.reference)
  })

  it('matches a payment to its job when a later attempt has been made', async () => {
    const { poster, job } = await owedJob()
    await checkout(poster, job)
    const page = pagesFor(job)[0]
    await q.run('UPDATE job_payments SET reference = ? WHERE job_id = ?', `later_${job.id}`, job.id)
    expect((await notice(page)).status).toBe(200)
    expect((await flowOf(poster, job)).payment.status).toBe('paid')
  })

  it('counts a page paid after the work was sent back towards the finished job', async () => {
    const { poster, worker, job } = await startedJob()
    await done(worker, job)
    await checkout(poster, job)
    await poster.agent.post(`/api/jobs/${job.id}/changes`).send({ note: 'The tap still drips a little.' })
    await done(worker, job)
    await notice(pagesFor(job)[0])
    expect((await flowOf(poster, job)).payment.status).toBe('paid')
    expect((await paidRows(job)).length).toBe(1)
    expect(chargesFor(job).length).toBe(0)
  })

  // The worker finishes, the poster opens a page, sends the work back, and
  // the price changes before it's finished again.
  async function repriced(price, { early = false } = {}) {
    const x = await startedJob({ price: '20,000' })
    await done(x.worker, x.job)
    await checkout(x.poster, x.job)
    const [page] = pagesFor(x.job)
    await x.poster.agent.post(`/api/jobs/${x.job.id}/changes`).send({ note: 'Please also do the second tap.' })
    if (early) await notice(page)
    const { priceChange } = (await x.worker.agent.post(`/api/jobs/${x.job.id}/price`).send({ price })).body
    expect((await x.poster.agent.post(`/api/jobs/${x.job.id}/price/${priceChange.id}`).send({ accept: true })).status).toBe(200)
    return { ...x, page }
  }
  const flagsOn = (job) => q.all("SELECT * FROM risk_flags WHERE job_id = ? AND kind IN ('overpaid', 'paid_twice')", job.id)
  const paidIn = async (job) => (await paidRows(job)).reduce((s, r) => s + Number(r.amount), 0)

  it('keeps the rest owing when an earlier page is paid after the price went up', async () => {
    const { poster, worker, job, page } = await repriced('30,000')
    await done(worker, job)
    // The page they have still works; the card waits for it.
    expect((await charge(poster, job)).body.error).toMatch(/Tap Pay another way/)
    expect((await flowOf(poster, job)).payPageOpen).toBe(true)
    expect((await checkout(poster, job)).body.url).toMatch(page.reference)
    await notice(page)
    await notice(page)
    const f = await flowOf(poster, job)
    expect(f.payment).toMatchObject({ status: 'awaiting', amount: 1000000 })
    expect(f.extras).toMatchObject([{ kind: 'part', status: 'paid', amount: 2000000 }])
    expect((await charge(poster, job)).body.payment).toMatchObject({ status: 'paid', amount: 1000000 })
    expect(await paidIn(job)).toBe(3000000)
    expect(await flagsOn(job)).toEqual([])
  })

  it('takes money paid while the work goes on off the final charge', async () => {
    const { poster, worker, job } = await repriced('30,000', { early: true })
    expect((await flowOf(worker, job)).payment).toMatchObject({ status: 'not_started', amount: 1000000 })
    await done(poster, job)
    expect((await flowOf(worker, job)).payment).toMatchObject({ status: 'paid', amount: 1000000 })
    expect(await paidIn(job)).toBe(3000000)
    expect(await flagsOn(job)).toEqual([])
  })

  it('asks the team for a refund when more was paid than the job ended up costing', async () => {
    const early = await repriced('15,000', { early: true })
    await done(early.poster, early.job)
    expect((await flowOf(early.poster, early.job)).payment.status).toBe('paid')
    expect(chargesFor(early.job).length).toBe(0)
    expect((await flagsOn(early.job)).map((f) => f.detail)).toEqual([expect.stringContaining('Refund ₦5,000')])

    const late = await repriced('15,000')
    await done(late.worker, late.job)
    // They're told not to use the old page, and when they can pay.
    for (const r of [await charge(late.poster, late.job), await checkout(late.poster, late.job)]) {
      expect(r.status).toBe(400)
      expect(r.body.error).toMatch(/old, higher price.*from \w+/)
    }
    await notice(late.page)
    expect((await flagsOn(late.job)).map((f) => f.detail)).toEqual([expect.stringContaining('Refund ₦5,000')])
  })

  it('lets the new price be paid once the old page’s day is up', async () => {
    const { poster, worker, job, page } = await repriced('15,000')
    await done(worker, job)
    await q.run('UPDATE job_payment_refs SET created_at = created_at - ? WHERE reference = ?', 25 * 3600e3, page.reference)
    expect((await charge(poster, job)).body.payment).toMatchObject({ status: 'paid', amount: 1500000 })
  })

  it('asks for the money back when a job is cancelled after some was paid', async () => {
    const { poster, job } = await repriced('30,000', { early: true })
    await poster.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'cancelled', acceptFee: true })
    expect((await flagsOn(job)).map((f) => f.detail)).toEqual([expect.stringContaining('₦20,000')])
  })

  it('holds to the team’s decision when an earlier page is paid after it', async () => {
    const { poster, worker, job } = await startedJob({ price: '20,000' })
    await done(worker, job)
    await checkout(poster, job)
    await poster.agent.post(`/api/jobs/${job.id}/dispute`).send({ reason: 'Half of it was not done.' })
    const d = await q.get('SELECT * FROM job_disputes WHERE job_id = ?', job.id)
    const r = await (await makeAdmin()).agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'pay_part', amount: '8,000' })
    expect(r.body.warning).toMatch(/card is tried by itself from/)
    expect((await flowOf(poster, job)).payment).toMatchObject({ status: 'due', amount: 800000 })
    expect((await checkout(poster, job)).body.error).toMatch(/don’t pay on it/)
    await notice(pagesFor(job)[0])
    await notice(pagesFor(job)[0])
    expect((await flagsOn(job)).map((f) => f.detail)).toEqual([expect.stringContaining('Refund ₦12,000')])
    expect(chargesFor(job).length).toBe(0)
  })

  it('counts what was already paid when the team decides', async () => {
    const { poster, job } = await repriced('30,000', { early: true })
    await poster.agent.post(`/api/jobs/${job.id}/dispute`).send({ reason: 'We can’t agree on the rest.' })
    const d = await q.get('SELECT * FROM job_disputes WHERE job_id = ?', job.id)
    await (await makeAdmin()).agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'pay_part', amount: '25,000' })
    expect(chargesFor(job).map((c) => c.amount)).toEqual([500000 + feeFor(500000)])
    expect(await paidIn(job)).toBe(2500000)
  })

  it('keeps the worker’s photos when both sides mark it done together', async () => {
    for (const together of [true, false]) {
      const { poster, worker, job } = await startedJob()
      const withPhoto = () => worker.agent.post(`/api/jobs/${job.id}/stage`).send({ to: 'completed', photos: [PNG] })
      if (together) await Promise.all([done(poster, job), withPhoto()])
      else { await done(poster, job); expect((await withPhoto()).status).toBe(200) }
      expect((await flowOf(poster, job)).photos.map((p) => p.purpose)).toEqual(['proof'])
      expect(chargesFor(job).length).toBeLessThanOrEqual(1)
    }
  })
})

describe('job disputes, for the team', () => {
  it('open only after the emailed code, like the other admin pages', async () => {
    const { poster, job } = await startedJob()
    await poster.agent.post(`/api/jobs/${job.id}/dispute`).send({ reason: 'The tap still leaks.', photos: [PNG] })
    const photo = (await flowOf(poster, job)).photos[0].url
    const d = await q.get('SELECT * FROM job_disputes WHERE job_id = ?', job.id)
    const admin = await makeAdmin()
    process.env.ADMIN_TWO_STEP = 'on'
    try {
      const resolve = () => admin.agent.post(`/api/admin/disputes/${d.id}/resolve`).send({ outcome: 'cancel' })
      for (const r of [await admin.agent.get('/api/admin/disputes'), await admin.agent.get(`/api/admin/disputes/${d.id}`), await admin.agent.get('/api/admin/flags'), await admin.agent.get(photo), await resolve()]) {
        expect(r.status).toBe(403)
        expect(r.body.code).toBe('two_step')
      }
      expect((await q.get('SELECT status FROM job_disputes WHERE id = ?', d.id)).status).toBe('open')
      const { code } = (await admin.agent.post('/api/admin/two-step/send')).body
      expect((await admin.agent.post('/api/admin/two-step/verify').send({ code })).status).toBe(200)
      expect((await admin.agent.get('/api/admin/disputes')).status).toBe(200)
      expect((await admin.agent.get(photo)).status).toBe(200)
      expect((await poster.agent.get(photo)).status).toBe(200)
      expect((await resolve()).status).toBe(200)
    } finally { delete process.env.ADMIN_TWO_STEP }
  })
})
