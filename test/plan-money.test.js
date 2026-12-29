// Discount codes, credit for unused time, automatic renewal and given plans
// (Nuel, Dec 24 and 27). Paystack is faked: no real card is ever charged.
import crypto from 'crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { forgetPlans } from '../server/plans.js'
import { takesOff } from '../src/codeMath.js'

const SECRET = 'sk_test_voidaj_fake'
const DAY = 86400000
const fake = { started: [], verified: {}, charges: [], charge: null }
const realFetch = globalThis.fetch
const reply = (data, status = 200) => ({ ok: status < 300, status, json: async () => (status < 300 ? { status: true, data } : { status: false, message: data }) })
const AUTH = { authorization_code: 'AUTH_x', reusable: true, card_type: 'visa', last4: '4081', signature: 'SIG_x', country_code: 'NG' }
beforeAll(async () => {
  process.env.PAYSTACK_SECRET_KEY = SECRET
  process.env.CRON_SECRET = 'cron-x'
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.paystack.co')) return realFetch(url, opts)
    const path = new URL(url).pathname
    const b = opts.body ? JSON.parse(opts.body) : null
    if (path === '/transaction/initialize') { fake.started.push(b); return reply({ authorization_url: `https://checkout.paystack.com/${b.reference}` }) }
    if (path === '/transaction/charge_authorization') { fake.charges.push(b); return fake.charge(b) }
    if (path.startsWith('/transaction/verify/')) { const d = fake.verified[decodeURIComponent(path.split('/').pop())]; return d ? (d.status === 'down' ? reply('try later', 502) : reply(d)) : reply('Transaction reference not found', 400) }
    return reply(`unexpected ${path}`, 400)
  })
  await signUp()
  for (const [id, n] of [['plan_pro_month', 2000], ['plan_pro_year', 20000], ['plan_business_month', 5000]]) await q.run('INSERT INTO prices (id, amount, updated_at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount', id, n * 100, Date.now())
})
beforeEach(() => { fake.charges = []; fake.charge = (b) => reply({ status: 'success', amount: b.amount, currency: b.currency, fees: 0, authorization: AUTH }) })
afterAll(async () => {
  delete process.env.PAYSTACK_SECRET_KEY; delete process.env.CRON_SECRET; vi.restoreAllMocks()
  for (const t of ['prices', 'finance_entries', 'purchases', 'discount_codes', 'code_uses', 'plan_renewals', 'plan_gifts']) await q.run(`DELETE FROM ${t}`)
  await q.run("DELETE FROM site_settings WHERE id IN ('pay', 'site', 'plans')"); forgetPlans()
})

const last = () => fake.started.at(-1)
const pay = async (who, over = {}, i = last()) => { fake.verified[i.reference] = { status: 'success', amount: i.amount, currency: 'NGN', authorization: AUTH, customer: { email: 'payer@example.test' }, ...over }; return who.agent.post('/api/payments/verify').send({ reference: i.reference }) }
const start = (who, body = {}) => who.agent.post('/api/plans/checkout').send({ plan: 'pro', period: 'month', ...body })
const buy = async (who, body) => { const r = await start(who, body); expect(r.status, JSON.stringify(r.body)).toBe(200); expect((await pay(who)).body.ok).toBe(true); return r.body }
const plan = (who) => who.agent.get('/api/me/plan').then((r) => r.body)
const row = (who) => q.get('SELECT * FROM plan_renewals WHERE user_id = ?', who.user.id)
const until = (who) => q.get('SELECT plan, plan_until, plan_queue FROM users WHERE id = ?', who.user.id).then((u) => ({ plan: u.plan, days: Math.round((Number(u.plan_until) - Date.now()) / DAY), queue: JSON.parse(u.plan_queue || '[]') }))
const setEnd = (who, days) => q.run('UPDATE users SET plan_until = ? WHERE id = ?', Date.now() + days * DAY, who.user.id)
const cron = () => request(app).get('/api/cron/payments').set('Authorization', 'Bearer cron-x')
const boss = async (founder = 1) => { const p = await signUp('Boss'); await q.run('UPDATE users SET is_admin = 1, is_founder = ? WHERE id = ?', founder, p.user.id); return p }
const addCode = async (body, who) => (who || await boss()).agent.post('/api/admin/codes').send({ covers: ['plan'], percent: 20, ...body })
// Someone on Pro who ticked the box, with the reminder already a day old.
const renewer = async (days = 0.5) => {
  const m = await signUp('Renewer')
  await buy(m, { renew: true })
  await setEnd(m, days)
  await q.run('UPDATE plan_renewals SET reminded_at = ? WHERE user_id = ?', Date.now() - 2 * DAY, m.user.id)
  await q.run("UPDATE purchases SET created_at = created_at - ? WHERE user_id = ?", 2 * DAY, m.user.id)
  return m
}

describe('discount codes', () => {
  it('always leave something to pay', () => {
    expect(takesOff({ percent: 20 }, 200000)).toBe(40000)
    expect(takesOff({ amount: 1e7 }, 200000)).toBe(190000)
    expect(takesOff({ percent: 50 }, 9000)).toBe(0)
  })
  it('are made by founders only, and checked', async () => {
    const f = await boss()
    expect((await addCode({ code: 'STAFF1' }, await boss(0))).status).toBe(403)
    expect((await addCode({ code: 'STAFF1' }, await signUp())).status).toBe(403)
    for (const bad of [{ code: 'A' }, { code: 'GOOD1', percent: 100 }, { code: 'GOOD1', percent: 10, amount: 500 }, { code: 'GOOD1', covers: [] }, { code: 'GOOD1', ends: 5 }]) expect((await addCode(bad, f)).status).toBe(400)
    expect((await addCode({ code: 'good1' }, f)).body.codes[0]).toMatchObject({ code: 'GOOD1', percent: 20, on: true, used: 0 })
    expect((await addCode({ code: 'GOOD1' }, f)).status).toBe(409)
  })
  it('lower the price once per account, and only when paid', async () => {
    const f = await boss()
    await addCode({ code: 'ONCE20' }, f)
    const m = await signUp('Saver')
    expect((await m.agent.post('/api/codes/check').send({ code: 'nope' })).status).toBe(404)
    expect((await m.agent.post('/api/codes/check').send({ code: ' once20 ' })).body.code).toMatchObject({ code: 'ONCE20', percent: 20 })
    // Leaving the checkout doesn't use it up.
    expect((await start(m, { code: 'ONCE20' })).body.total).toBe(160000)
    const left = last()
    expect((await start(m, { code: 'ONCE20' })).body.total).toBe(160000)
    expect((await pay(m)).body.ok).toBe(true)
    expect((await start(m, { code: 'ONCE20' })).status).toBe(409)
    expect((await f.agent.get('/api/admin/codes')).body.codes.find((c) => c.code === 'ONCE20')).toMatchObject({ used: 1, given: 40000 })
    // The first checkout, paid as well: they get the month, and the team is told.
    expect((await pay(m, {}, left)).body.ok).toBe(true)
    expect((await until(m)).days).toBe(60)
    expect(await q.get("SELECT 1 AS x FROM risk_flags WHERE user_id = ? AND kind = 'code_twice'", m.user.id)).toBeTruthy()
    // Paying the full amount with a discounted reference, or less, isn't a payment.
    const n = await signUp()
    await start(n, { code: 'ONCE20' })
    expect((await pay(n, { amount: 100 })).body.ok).toBe(false)
  })
  it('stop at their limit, their end, and what they’re for', async () => {
    const f = await boss()
    await addCode({ code: 'TWOONLY', most: 1 }, f)
    await addCode({ code: 'PRIMEONLY', plans: ['business'] }, f)
    await addCode({ code: 'FIRSTBUY', firstOnly: true }, f)
    const [a, b] = [await signUp(), await signUp()]
    // Two people at the same moment: one place.
    const both = await Promise.all([start(a, { code: 'TWOONLY' }), start(b, { code: 'TWOONLY' })])
    expect(both.map((r) => r.status).sort()).toEqual([200, 410])
    expect((await start(b, { code: 'PRIMEONLY' })).status).toBe(400)
    await buy(b)
    expect((await start(b, { code: 'FIRSTBUY' })).status).toBe(409)
    const id = (await f.agent.get('/api/admin/codes')).body.codes.find((c) => c.code === 'FIRSTBUY').id
    await f.agent.put(`/api/admin/codes/${id}`).send({ on: false })
    expect((await start(a, { code: 'FIRSTBUY' })).status).toBe(404)
    await q.run("UPDATE discount_codes SET ends_at = 5 WHERE code = 'PRIMEONLY'")
    expect((await start(a, { plan: 'business', code: 'PRIMEONLY' })).status).toBe(410)
  })
})

describe('moving up', () => {
  it('takes what’s left off the price only when asked, and ends the old time', async () => {
    const m = await signUp('Upgrader')
    await buy(m)
    await setEnd(m, 15)
    const c = (await plan(m)).credits.business_month
    expect(c).toBeGreaterThan(99000); expect(c).toBeLessThanOrEqual(100000)
    expect((await buy(m, { plan: 'business', credit: true })).total).toBe(500000 - c)
    expect(await until(m)).toEqual({ plan: 'business', days: 30, queue: [] })
    const n = await signUp('Keeper')
    await buy(n); await setEnd(n, 15)
    expect((await buy(n, { plan: 'business' })).total).toBe(500000)
    expect(await until(n)).toMatchObject({ plan: 'business', days: 30, queue: [{ plan: 'pro' }] })
  })
  it('can’t spend the same time twice', async () => {
    const m = await signUp('Doubler')
    await buy(m); await setEnd(m, 15)
    await start(m, { plan: 'business', credit: true }); const one = last()
    await start(m, { plan: 'business', credit: true }); const two = last()
    await pay(m, {}, one); await pay(m, {}, two)
    // ₦5,000 + ₦4,000 paid, ₦1,000 credit once: 54 days, not 60.
    expect((await until(m)).days).toBe(54)
  })
  it('gives nothing for a plan the team gave away', async () => {
    const f = await boss(); const m = await signUp('Lucky')
    const handle = (await q.get('SELECT handle FROM users WHERE id = ?', m.user.id)).handle
    const give = (body, who = f) => who.agent.post('/api/admin/plan-gifts').send({ who: handle, plan: 'pro', days: 30, reason: 'Early supporter', ...body })
    expect((await give({}, await boss(0))).status).toBe(403)
    expect((await give({ reason: '' })).status).toBe(400)
    expect((await give({})).body.gifts[0]).toMatchObject({ plan: 'pro', days: 30, reason: 'Early supporter' })
    expect(await until(m)).toMatchObject({ plan: 'pro', days: 30 })
    expect((await plan(m)).credits).toEqual({})
    // A month they paid for on top is still worth its price.
    await buy(m)
    expect((await plan(m)).credits.business_month).toBe(200000)
  })
})

describe('automatic renewal', () => {
  it('is off unless they ticked the box, and keeps what they agreed to', async () => {
    const m = await signUp('Oncer')
    await buy(m); await setEnd(m, 0.2)
    await cron()
    expect(fake.charges).toEqual([]); expect(await row(m)).toBeUndefined()
    const n = await signUp('Agreer')
    await buy(n, { renew: true })
    expect(await row(n)).toMatchObject({ status: 'on', amount: 200000, last4: '4081', words: expect.stringMatching(/every month for ₦2,000/) })
    const mine = await plan(n)
    expect(mine.renewal).toMatchObject({ plan: 'pro', period: 'month', card: 'visa ••4081' })
    expect(JSON.stringify(mine)).not.toContain('AUTH_x')
    expect(JSON.stringify((await n.agent.get('/api/me/export')).body)).not.toContain('AUTH_x')
  })
  it('reminds first, waits a day, then charges once however often it runs', async () => {
    const m = await signUp('Steady')
    await buy(m, { renew: true }); await setEnd(m, 0.5)
    await q.run('UPDATE purchases SET created_at = created_at - ? WHERE user_id = ?', DAY, m.user.id)
    await cron(); await cron()
    expect(fake.charges).toEqual([])
    expect((await row(m)).reminded_at).toBeTruthy()
    await q.run('UPDATE plan_renewals SET reminded_at = ? WHERE user_id = ?', Date.now() - DAY, m.user.id)
    await Promise.all([cron(), cron(), cron()]); await cron()
    expect(fake.charges).toHaveLength(1)
    expect(fake.charges[0]).toMatchObject({ amount: 200000, authorization_code: 'AUTH_x', currency: 'NGN' })
    expect(await until(m)).toMatchObject({ plan: 'pro' })
    expect((await row(m))).toMatchObject({ status: 'on', reminded_at: null })
    expect(Number((await q.get('SELECT plan_until AS u FROM users WHERE id = ?', m.user.id)).u)).toBeGreaterThan(Date.now() + 30 * DAY)
    expect((await q.get("SELECT COUNT(*)::int AS n FROM purchases WHERE user_id = ? AND status = 'paid'", m.user.id)).n).toBe(2)
  })
  it('never charges again while an answer is missing', async () => {
    const m = await renewer()
    fake.charge = () => { throw new Error('timeout') }
    await cron(); await cron()
    expect(fake.charges).toHaveLength(1)
    const { reference } = await row(m)
    await q.run('UPDATE plan_renewals SET charging_at = charging_at - ? WHERE user_id = ?', 2 * 3600000, m.user.id)
    fake.verified[reference] = { status: 'down' }
    await cron()
    expect((await row(m)).status).toBe('charging')
    // It had gone through after all.
    fake.verified[reference] = { status: 'success', amount: 200000, currency: 'NGN' }
    await cron()
    expect(fake.charges).toHaveLength(1)
    expect((await row(m)).status).toBe('on'); expect((await until(m)).days).toBeGreaterThan(29)
  })
  it('a refused card keeps the plan for the days of grace, then stops', async () => {
    const m = await renewer(0.9)
    fake.charge = () => reply({ status: 'failed', gateway_response: 'Insufficient funds' })
    await cron()
    expect((await plan(m)).renewal).toMatchObject({ error: 'Insufficient funds', paidUntil: expect.any(Number) })
    expect((await until(m)).days).toBe(4) // most of a day left, and three more
    await cron()
    expect(fake.charges).toHaveLength(1)
    // Extra days are never worth money off.
    expect((await plan(m)).credits.business_month || 0).toBeLessThanOrEqual(6000) // 0.9 of a day at ₦2,000 a month
    for (let i = 0; i < 6; i++) {
      await q.run('UPDATE plan_renewals SET next_at = next_at - ?, grace_from = grace_from - ? WHERE user_id = ?', DAY, DAY, m.user.id)
      await q.run('UPDATE users SET plan_until = plan_until - ? WHERE id = ?', DAY, m.user.id)
      await cron()
    }
    expect(fake.charges.length).toBeGreaterThan(2); expect(fake.charges.length).toBeLessThanOrEqual(5)
    expect((await row(m)).status).toBe('off')
    const n = fake.charges.length
    await cron(); expect(fake.charges).toHaveLength(n)
  })
  it('paying by hand during the extra days starts where the paid time ended', async () => {
    const m = await renewer(0.9)
    fake.charge = () => reply('Declined', 400)
    await cron()
    await buy(m)
    expect((await row(m))).toMatchObject({ status: 'on', grace_from: null, tries: 0 })
    expect((await until(m)).days).toBe(31)
  })
  it('turning it off, or cancelling, means no more charges', async () => {
    const [a, b] = [await renewer(), await renewer()]
    await a.agent.post('/api/plans/renewal').send({ on: false })
    await b.agent.post('/api/plans/cancel').send({ cancelled: true })
    await cron()
    expect(fake.charges).toEqual([])
    // Not even while one is with the bank: that one settles, then it's off.
    const c = await renewer()
    fake.charge = () => { throw new Error('timeout') }
    await cron()
    await c.agent.post('/api/plans/renewal').send({ on: false })
    expect((await plan(c)).renewal).toBe(null)
    const { reference } = await row(c)
    fake.verified[reference] = { status: 'failed', gateway_response: 'No' }
    await q.run('UPDATE plan_renewals SET charging_at = charging_at - ? WHERE user_id = ?', DAY, c.user.id)
    await cron()
    expect((await row(c)).status).toBe('off'); expect((await until(c)).days).toBeLessThanOrEqual(1)
  })
  it('never charges more than they agreed to, or while founders have it off', async () => {
    const m = await renewer()
    const f = await boss()
    const put = (on) => f.agent.put('/api/admin/site').send({ id: 'renewals', off: !on })
    expect((await put(false)).status).toBe(200)
    await cron(); expect(fake.charges).toEqual([])
    expect((await start(await signUp(), { renew: true })).status).toBe(503)
    await put(true)
    await q.run("UPDATE prices SET amount = 300000 WHERE id = 'plan_pro_month'")
    await cron()
    expect(fake.charges).toEqual([]); expect((await row(m)).status).toBe('off')
    await q.run("UPDATE prices SET amount = 200000 WHERE id = 'plan_pro_month'")
  })
  it('leaves alone people who are paused, suspended, or whose plan ended long ago', async () => {
    const [a, b, c] = [await renewer(), await renewer(), await renewer(-10)]
    await q.run('UPDATE users SET paused_at = 1 WHERE id = ?', a.user.id)
    await q.run('UPDATE users SET suspended_at = 1 WHERE id = ?', b.user.id)
    await cron()
    expect(fake.charges).toEqual([]); expect((await row(c)).status).toBe('off')
  })
  it('can be turned on later with a saved card, at the price they saw', async () => {
    const m = await signUp('Later')
    const on = (body) => m.agent.post('/api/plans/renewal').send({ on: true, period: 'month', amount: 200000, ...body })
    expect((await on()).status).toBe(400)
    await buy(m)
    expect((await on()).body.code).toBe('card_required')
    await q.run("INSERT INTO payment_cards (user_id, authorization_code, email, brand, last4, created_at) VALUES (?, 'AUTH_s', 'a@example.test', 'visa', '1111', 1)", m.user.id)
    expect((await on({ amount: 100 })).status).toBe(409)
    expect((await on()).body.renewal).toMatchObject({ amount: 200000, card: 'visa ••1111' })
  })
  it('a chargeback turns it off', async () => {
    const m = await renewer()
    const { reference } = await q.get("SELECT reference FROM purchases WHERE user_id = ? AND status = 'paid'", m.user.id)
    const raw = JSON.stringify({ event: 'charge.dispute.create', data: { transaction: { reference } } })
    await request(app).post('/api/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', crypto.createHmac('sha512', SECRET).update(raw).digest('hex')).send(raw)
    await vi.waitFor(async () => expect((await row(m)).status).toBe('off'))
  })
})

describe('unfinished payments and limits', () => {
  it('someone who paid and closed the page still gets their plan', async () => {
    const m = await signUp('Closer')
    await start(m)
    fake.verified[last().reference] = { status: 'success', amount: 200000, currency: 'NGN' }
    await cron(); expect((await until(m)).plan || '').toBe('')
    await q.run('UPDATE purchases SET created_at = created_at - ? WHERE user_id = ?', 3600000, m.user.id)
    await cron(); await cron()
    expect(await until(m)).toMatchObject({ plan: 'pro', days: 30 })
  })
  it('waits after too many tries, and allows two different payments open at once', async () => {
    const f = await boss()
    expect((await f.agent.put('/api/admin/pay-safety').send({ checks: true, first: 1000000, day: 1000000, buys: 1 })).body).toMatchObject({ cool: 30, open: 2, buys: 1, grace: 3, payout: 48 })
    const m = await signUp('Trier')
    for (const id of ['x1', 'x2']) await q.run("INSERT INTO purchases (id, reference, user_id, kind, item_id, amount, currency, status, created_at) VALUES (?, ?, ?, 'addon', ?, 100, 'NGN', 'pending', ?)", `t-${id}-${m.user.id}`, `t-${id}-${m.user.id}`, m.user.id, id, Date.now())
    expect((await start(m)).body.error).toMatch(/other payments open/)
    await q.run("UPDATE purchases SET status = 'paid', paid_at = ? WHERE user_id = ?", Date.now(), m.user.id)
    expect((await start(m)).body.error).toMatch(/check larger purchases/)
    const n = await signUp('Hasty')
    for (let i = 0; i < 5; i++) expect((await start(n)).status).toBe(200)
    expect((await start(n)).status).toBe(429)
    // The tries are long gone, the wait isn't.
    await q.run('UPDATE purchases SET created_at = created_at - ? WHERE user_id = ?', 20 * 60000, n.user.id)
    expect((await start(n)).status).toBe(429)
    await q.run('UPDATE rate_hits SET at = at - ? WHERE key = ?', 31 * 60000, `pay-cool:${n.user.id}`)
    expect((await start(n)).status).toBe(200)
    await f.agent.put('/api/admin/pay-safety').send({ checks: false })
  })
})
