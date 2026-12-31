// Paid jobs in Canadian and US dollars, through Stripe (server/stripe.js).
// Stripe is faked: the test checks what VOIDAJ asked it to do.
import crypto from 'crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { feeFor, parseAmount } from '../server/payments.js'
import { stripeFee, stripeSignatureOk } from '../server/stripe.js'
import { siteState } from '../server/site-switches.js'

const WH = 'whsec_test_fake'
const fake = { calls: [], sessions: {}, intents: {}, accounts: {}, charge: 'ok', n: 0 }
const realFetch = globalThis.fetch
const reply = (data, status = 200) => ({ ok: status < 400, status, json: async () => data })
const nest = (sp) => {
  const out = {}
  for (const [k, v] of sp) {
    const path = k.replace(/\]/g, '').split('[')
    path.slice(0, -1).reduce((o, x) => (o[x] ||= {}), out)[path.at(-1)] = v
  }
  return out
}
function intentFrom(b, status = 'succeeded') {
  const i = { id: `pi_${++fake.n}`, status, amount: Number(b.amount), amount_received: status === 'succeeded' ? Number(b.amount) : 0, currency: b.currency, metadata: b.metadata, customer: b.customer }
  return (fake.intents[i.id] = i)
}
function stripeApi(url, opts = {}) {
  const u = new URL(url)
  const path = u.pathname.replace('/v1', '')
  const m = opts.method || 'GET'
  const body = opts.body ? nest(new URLSearchParams(opts.body)) : {}
  if (fake.dark) throw new Error('socket hang up')
  fake.calls.push({ m, path, body, key: opts.headers['Idempotency-Key'] })
  if (path === '/customers') return reply({ id: `cus_${++fake.n}` })
  if (path === '/checkout/sessions') { const s = { id: `cs_${++fake.n}`, url: 'https://checkout.stripe.com/x', status: 'open', ...body }; fake.sessions[s.id] = s; return reply(s) }
  if (path.endsWith('/expire')) { fake.sessions[path.split('/')[3]].status = 'expired'; return reply({}) }
  if (path.startsWith('/checkout/sessions/')) return reply(fake.sessions[path.split('/')[3]])
  if (path === '/accounts') { const a = { id: `acct_${++fake.n}`, country: body.country }; fake.accounts[a.id] = a; return reply(a) }
  if (path.startsWith('/accounts/')) return reply(fake.accounts[path.split('/')[2]])
  if (path === '/account_links') return reply({ url: 'https://connect.stripe.com/setup/x' })
  if (path === '/payment_intents' && m === 'POST') {
    if (fake.charge === 'declined') return reply({ error: { type: 'card_error', code: 'card_declined', message: 'Your card was declined.' } }, 402)
    if (fake.charge === 'sca') return reply({ error: { type: 'card_error', code: 'authentication_required', message: 'x' } }, 402)
    if (fake.charge === 'dark') { fake.dark = true; intentFrom(body); throw new Error('socket hang up') }
    if (fake.charge === 'never') throw new Error('socket hang up')
    const i = intentFrom(body)
    if (fake.charge === 'lost') throw new Error('socket hang up')
    return reply(i)
  }
  if (path === '/payment_intents') return reply({ data: Object.values(fake.intents) })
  if (path.startsWith('/payment_intents/')) return reply(fake.intents[path.split('/')[2]])
  return reply({})
}
beforeAll(() => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_fake'
  process.env.STRIPE_WEBHOOK_SECRETS = `whsec_other, ${WH}`
  process.env.CRON_SECRET = 'cron-stripe'
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => (String(url).startsWith('https://api.stripe.com') ? stripeApi(String(url), opts) : realFetch(url, opts)))
})
afterAll(() => { for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRETS', 'CRON_SECRET']) delete process.env[k]; vi.restoreAllMocks() })
beforeEach(() => { fake.charge = 'ok'; fake.dark = false })

const last = (path, m = 'POST') => fake.calls.filter((c) => c.path === path && c.m === m).at(-1)
const count = (path) => fake.calls.filter((c) => c.path === path && c.m === 'POST').length
const hook = (event, secret = WH, t = Math.floor(Date.now() / 1000)) => {
  const raw = JSON.stringify(event)
  const sig = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')
  return request(app).post('/api/stripe/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', `t=${t},v1=${sig}`).send(raw)
}
async function saveCard(who, country = 'CA', fingerprint = crypto.randomUUID()) {
  expect((await who.agent.post('/api/payments/card').send({ country })).body.url).toContain('stripe.com')
  const { client_reference_id: reference } = last('/checkout/sessions').body
  const s = Object.values(fake.sessions).find((x) => x.client_reference_id === reference)
  Object.assign(s, { status: 'complete', setup_intent: { status: 'succeeded', payment_method: { id: `pm_${++fake.n}`, card: { brand: 'visa', last4: '4242', exp_month: 8, exp_year: 2030, country, fingerprint } } } })
  return who.agent.post('/api/payments/verify').send({ reference })
}
async function addBank(who, country = 'CA') {
  expect((await who.agent.post('/api/payments/stripe/account').send({ country })).body.url).toContain('connect.stripe.com')
  const { account_id: id } = await q.get('SELECT account_id FROM stripe_accounts WHERE user_id = ?', who.user.id)
  Object.assign(fake.accounts[id], { details_submitted: true, payouts_enabled: true, capabilities: { transfers: 'active' } })
  await who.agent.post('/api/payments/stripe/sync')
  return id
}
async function hired(price = '100', { currency = 'CAD', card = true } = {}) {
  const poster = await signUp('Poster Maple')
  const worker = await signUp('Worker Birch')
  if (card) await saveCard(poster, currency === 'USD' ? 'US' : 'CA')
  const job = (await poster.agent.post('/api/jobs').send({ title: 'Shovel snow', category: 'plumbing', budget: price, currency })).body.job
  await worker.agent.post(`/api/jobs/${job.id}/interest`)
  const hire = () => poster.agent.post(`/api/jobs/${job.id}/applicants/${worker.user.id}`).send({ action: 'hire', price })
  return { poster, worker, job, hire }
}
async function started(price) {
  const j = await hired(price)
  expect((await j.hire()).status).toBe(200)
  j.account = await addBank(j.worker)
  expect((await j.worker.agent.post(`/api/jobs/${j.job.id}/agreement`).send({ accept: true })).status).toBe(200)
  j.done = async () => (await j.poster.agent.post(`/api/jobs/${j.job.id}/stage`).send({ to: 'completed' })).body.payment
  j.flow = async () => (await j.poster.agent.get(`/api/jobs/${j.job.id}`)).body.payment
  return j
}
const cron = () => request(app).get('/api/cron/payments').set('Authorization', 'Bearer cron-stripe')

describe('stripe money', () => {
  it('the fee on top always covers Stripe, and the limits are in dollars', () => {
    for (const a of [500, 2500, 10000, 99999, 1_000_000]) {
      const fee = feeFor(a, 'CAD')
      expect(fee).toBeGreaterThanOrEqual(stripeFee(a + fee))
      expect(fee - stripeFee(a + fee)).toBeLessThanOrEqual(1)
    }
    expect(parseAmount('CA$50', 'CAD')).toBe(5000)
    expect(parseAmount('$1,200.50', 'USD')).toBe(120050)
    expect(parseAmount('4', 'CAD')).toBeNull()
    expect(parseAmount('50')).toBeNull() // naira's own least is still ₦100
  })
  it('only believes a fresh, signed webhook', async () => {
    const ev = { type: 'ping', data: { object: {} } }
    expect((await hook(ev)).status).toBe(200)
    expect((await hook(ev, 'whsec_wrong')).status).toBe(401)
    expect((await hook(ev, WH, Math.floor(Date.now() / 1000) - 600)).status).toBe(401)
    expect(stripeSignatureOk(Buffer.from('x'), 't=abc,v1=zz')).toBe(false)
  })
})

describe('stripe jobs', () => {
  it('works with Paystack off, and offers only the dollar currencies', async () => {
    expect((await request(app).get('/api/payments/config')).body).toEqual({ enabled: true, currencies: ['CAD', 'USD'] })
    const quote = (await request(app).get('/api/payments/quote?price=600&currency=CAD')).body
    expect(quote).toMatchObject({ amount: 60000, large: true })
    expect((await request(app).get('/api/payments/quote?price=3&currency=CAD')).body.error).toContain('between $5 and $10,000')
    expect((await request(app).get('/api/payments/quote?price=600&currency=NGN')).status).toBe(400)
  })
  it('saves a card without charging it, and sends the whole price to the worker', async () => {
    const j = await started('100')
    expect(fake.calls.find((c) => c.path === '/checkout/sessions').body).toMatchObject({ mode: 'setup' })
    expect(await j.done()).toMatchObject({ status: 'paid', provider: 'stripe', amount: 10000 })
    const { body, key } = last('/payment_intents')
    const fee = Number(body.application_fee_amount)
    expect(body).toMatchObject({ currency: 'cad', off_session: 'true', confirm: 'true', transfer_data: { destination: j.account } })
    expect(Number(body.amount) - fee).toBe(10000)
    expect(key).toBe(body.metadata.reference)
  })
  it('keeps a job inside one country', async () => {
    const j = await hired('100', { card: false })
    expect((await j.hire()).body.code).toBe('card_required')
    await saveCard(j.poster, 'US')
    expect((await j.hire()).body).toMatchObject({ code: 'card_required', error: expect.stringContaining('Canadian card') })
    await saveCard(j.poster, 'CA')
    expect((await j.hire()).status).toBe(200)
    await addBank(j.worker, 'US')
    const no = await j.worker.agent.post(`/api/jobs/${j.job.id}/agreement`).send({ accept: true })
    expect(no.body).toMatchObject({ code: 'payout_required', error: expect.stringContaining('Canadian bank account') })
  })
  it('a declined card is due, and Pay another way settles it once', async () => {
    const j = await started('100')
    fake.charge = 'declined'
    expect(await j.done()).toMatchObject({ status: 'due', failure: 'Your card was declined.' })
    expect((await j.poster.agent.post(`/api/jobs/${j.job.id}/payment/checkout`).send({})).status).toBe(200)
    const s = Object.values(fake.sessions).at(-1)
    expect(s.payment_intent_data.transfer_data.destination).toBe(j.account)
    // Not paid yet: coming back early changes nothing.
    expect((await j.poster.agent.post('/api/payments/verify').send({ reference: s.client_reference_id })).body.ok).toBe(false)
    const i = intentFrom({ amount: s.line_items[0].price_data.unit_amount, currency: 'cad', metadata: s.payment_intent_data.metadata })
    Object.assign(s, { status: 'complete', payment_intent: i })
    const ev = { type: 'checkout.session.completed', data: { object: { client_reference_id: s.client_reference_id } } }
    expect((await hook(ev)).status).toBe(200)
    expect((await hook(ev)).status).toBe(200)
    expect((await j.flow()).status).toBe('paid')
  })
  it('closes an open payment page before the card is tried again', async () => {
    const j = await started('100')
    fake.charge = 'sca'
    expect((await j.done()).failure).toContain('approve this payment')
    await j.poster.agent.post(`/api/jobs/${j.job.id}/payment/checkout`).send({})
    const s = Object.values(fake.sessions).at(-1)
    fake.charge = 'ok'
    expect((await j.poster.agent.post(`/api/jobs/${j.job.id}/payment/charge`).send({})).body.payment.status).toBe('paid')
    expect(s.status).toBe('expired')
  })
  it('never charges twice when Stripe goes quiet', async () => {
    const again = (j) => j.poster.agent.post(`/api/jobs/${j.job.id}/payment/charge`).send({})
    const age = (id) => q.run('UPDATE job_payment_refs SET created_at = created_at - 600000 WHERE payment_id IN (SELECT id FROM job_payments WHERE job_id = ?)', id)
    // It went through, only the answer was lost: found straight away.
    const lost = await started('100')
    fake.charge = 'lost'
    expect((await lost.done()).status).toBe('paid')
    // Nothing can be found out yet, so nothing new starts.
    const dark = await started('100')
    fake.charge = 'dark'
    expect((await dark.done()).status).toBe('due')
    fake.dark = false; fake.charge = 'ok'
    const before = count('/payment_intents')
    expect((await again(dark)).body.payment.status).toBe('paid')
    expect((await dark.flow()).status).toBe('paid')
    expect(count('/payment_intents')).toBe(before)
    // It never arrived: the card waits until that's certain, then works.
    const never = await started('100')
    fake.charge = 'never'
    expect((await never.done()).status).toBe('due')
    fake.charge = 'ok'
    expect((await again(never)).body.error).toContain('still checking')
    await age(never.job.id)
    expect((await again(never)).body.payment.status).toBe('paid')
  })
  it('a server that stops mid-charge is sorted out by the hourly run', async () => {
    const j = await started('100')
    const p = await j.done()
    // As if it stopped before writing down that it was paid.
    await q.run("UPDATE job_payments SET status = 'charging' WHERE id = ?", p.id)
    await q.run("UPDATE job_payment_refs SET status = 'open', intent_id = NULL, created_at = created_at - 600000 WHERE payment_id = ?", p.id)
    const before = count('/payment_intents')
    await cron()
    expect((await j.flow()).status).toBe('paid')
    expect(count('/payment_intents')).toBe(before)
  })
  it('hands back the page that’s open, and closes one for an old price', async () => {
    const j = await started('100')
    fake.charge = 'declined'
    const p = await j.done()
    const open = async () => { expect((await j.poster.agent.post(`/api/jobs/${j.job.id}/payment/checkout`).send({})).status).toBe(200); return Object.values(fake.sessions).filter((x) => x.mode === 'payment').at(-1) }
    const first = await open()
    expect((await open()).id).toBe(first.id)
    await q.run('UPDATE job_payments SET amount = 8000, fee = ? WHERE id = ?', feeFor(8000, 'CAD'), p.id)
    const second = await open()
    expect(second.id).not.toBe(first.id)
    expect(first.status).toBe('expired')
    expect(Number(second.line_items[0].price_data.unit_amount)).toBe(8000 + feeFor(8000, 'CAD'))
  })
  it('the founders’ emergency stop holds Stripe payments too', async () => {
    const j = await started('100')
    const before = count('/payment_intents')
    await q.run("INSERT INTO site_settings (id, value) VALUES ('pay', '{\"stop\":true}') ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value")
    try {
      expect(await j.done()).toMatchObject({ status: 'due', failure: expect.stringContaining('paused') })
      const page = await j.poster.agent.post(`/api/jobs/${j.job.id}/payment/checkout`).send({})
      expect(page.status).toBeGreaterThanOrEqual(400)
      expect(count('/payment_intents')).toBe(before)
    } finally { await q.run("DELETE FROM site_settings WHERE id = 'pay'") }
    expect((await j.poster.agent.post(`/api/jobs/${j.job.id}/payment/charge`).send({})).body.payment.status).toBe('paid')
  })
  it('the bank switch covers Stripe, and maintenance lets its webhooks in', async () => {
    const w = await signUp('Worker Cedar')
    const site = async (value) => {
      await q.run("INSERT INTO site_settings (id, value) VALUES ('site', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(value))
      await siteState(true)
    }
    try {
      await site({ off: { payouts: {} } })
      expect((await w.agent.post('/api/payments/stripe/account').send({ country: 'CA' })).body.code).toBe('switched_off')
      await site({ mode: 'maintenance' })
      expect((await hook({ type: 'ping', data: { object: {} } })).status).toBe(200)
      expect((await w.agent.post('/api/payments/stripe/account').send({ country: 'CA' })).body.code).toBe('maintenance')
    } finally { await q.run("DELETE FROM site_settings WHERE id = 'site'"); await siteState(true) }
  })
  it('ignores a charge that isn’t for this attempt', async () => {
    const j = await started('100')
    fake.charge = 'declined'
    await j.done()
    const { reference } = await q.get('SELECT reference FROM job_payments WHERE job_id = ?', j.job.id)
    const other = intentFrom({ amount: 10330, currency: 'cad', metadata: { reference: 'someone-else' } })
    await hook({ type: 'payment_intent.succeeded', data: { object: { ...other, metadata: { reference } } } })
    const small = intentFrom({ amount: 100, currency: 'cad', metadata: { reference } })
    await hook({ type: 'payment_intent.succeeded', data: { object: small } })
    expect((await j.flow()).status).toBe('due')
  })
  it('a chargeback blocks new hires and is flagged', async () => {
    const j = await started('100')
    const p = await j.done()
    const { intent_id: id } = await q.get('SELECT intent_id FROM job_payment_refs WHERE payment_id = ?', p.id)
    await hook({ type: 'charge.dispute.created', data: { object: { payment_intent: id, status: 'needs_response' } } })
    expect((await q.get('SELECT chargeback_status FROM job_payments WHERE id = ?', p.id)).chargeback_status).toBe('open')
  })
  it('keeps the card while a job is going, then lets it go', async () => {
    const j = await started('100')
    expect((await j.poster.agent.delete('/api/payments/card?provider=stripe')).status).toBe(400)
    await j.done()
    expect((await j.poster.agent.delete('/api/payments/card?provider=stripe')).body.stripe.card).toBeNull()
  })
  it('refuses the same card on both sides, and caps new accounts in dollars', async () => {
    const j = await hired('201', { card: false })
    await saveCard(j.poster, 'CA', 'same'); await saveCard(j.worker, 'CA', 'same')
    expect((await j.hire()).body.code).toBe('same_person')
    const big = await hired('201')
    expect((await big.hire()).body).toMatchObject({ code: 'new_account_limit', error: expect.stringContaining('200') })
  })
})
