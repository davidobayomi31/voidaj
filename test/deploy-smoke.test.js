// Checks that guard a deploy (Dec 19). They cover what broke or nearly broke
// going live: the payments cron (blocked by the scraper filter, 403 every run),
// Paystack's webhook (signed, repeatable, never trusting the sender), the
// config the site shows to everyone, and that every new route is mounted.
import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'

const SECRET = 'sk_test_deploy_smoke_fake'
const CRON = 'cron-smoke-secret'
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'

beforeAll(() => { process.env.PAYSTACK_SECRET_KEY = SECRET; process.env.CRON_SECRET = CRON })
afterAll(() => { delete process.env.PAYSTACK_SECRET_KEY; delete process.env.CRON_SECRET })

const sign = (raw, key = SECRET) => crypto.createHmac('sha512', key).update(raw).digest('hex')
const hook = (body, sig) => {
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  const r = request(app).post('/api/paystack/webhook').set('Content-Type', 'application/json')
  return (sig === null ? r : r.set('x-paystack-signature', sig ?? sign(raw))).send(raw)
}

describe('health', () => {
  it('answers without signing in, and reports the database', async () => {
    const r = await request(app).get('/api/health')
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ok: true, db: { ok: true } })
  })
  it('never contains a key or secret', async () => {
    const text = JSON.stringify((await request(app).get('/api/health')).body)
    for (const s of [SECRET, CRON]) expect(text).not.toContain(s)
  })
})

describe('the payments cron', () => {
  it('refuses anyone without the secret, with a 401 (not a block page)', async () => {
    expect((await request(app).get('/api/cron/payments')).status).toBe(401)
    expect((await request(app).get('/api/cron/payments').set('Authorization', 'Bearer nope')).status).toBe(401)
    expect((await request(app).get('/api/cron/payments').set('Authorization', CRON)).status).toBe(401)
  })
  it('is reachable by GitHub’s curl, which the scraper filter must let through', async () => {
    const r = await request(app).get('/api/cron/payments').set('User-Agent', 'curl/8.5.0').set('Authorization', `Bearer ${CRON}`)
    expect(r.status).toBe(200)
  })
  it('returns the counts the workflow logs, and does nothing when nothing is due', async () => {
    const r = await request(app).get('/api/cron/payments').set('Authorization', `Bearer ${CRON}`)
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ charged: 0, reminded: 0, retried: 0 })
    expect(typeof r.body.mediaMoved).toBe('number')
  })
  it('stays shut when CRON_SECRET is not set at all', async () => {
    delete process.env.CRON_SECRET
    try {
      expect((await request(app).get('/api/cron/payments').set('Authorization', 'Bearer undefined')).status).toBe(401)
      expect((await request(app).get('/api/cron/payments').set('Authorization', 'Bearer ')).status).toBe(401)
    } finally { process.env.CRON_SECRET = CRON }
  })
})

describe('the Paystack webhook', () => {
  const ev = { event: 'charge.success', data: { reference: 'ref-that-does-not-exist', status: 'success', amount: 500000, currency: 'NGN' } }

  it('rejects a missing, wrong or other-key signature', async () => {
    expect((await hook(ev, null)).status).toBe(401)
    expect((await hook(ev, 'abc')).status).toBe(401)
    expect((await hook(ev, sign(JSON.stringify(ev), 'sk_live_someone_elses_key'))).status).toBe(401)
  })
  it('rejects a signature for a different body', async () => {
    expect((await hook(ev, sign(JSON.stringify({ ...ev, event: 'other' })))).status).toBe(401)
  })
  it('answers 200 for a signed event about something we do not know, and records nothing', async () => {
    const before = (await q.get('SELECT COUNT(*) AS n FROM job_payments')).n
    expect((await hook(ev)).status).toBe(200)
    expect((await q.get('SELECT COUNT(*) AS n FROM job_payments')).n).toBe(before)
  })
  it('answers 200 to event types we do not use, so Paystack stops retrying', async () => {
    for (const event of ['transfer.success', 'subscription.create', 'refund.processed', 'customeridentification.success']) {
      expect((await hook({ event, data: { reference: 'x' } })).status).toBe(200)
    }
  })
  it('survives an empty or malformed body without a 500', async () => {
    expect((await hook('{}')).status).toBe(200)
    expect((await hook('{"event":"charge.success"}')).status).toBe(200)
  })
  it('is switched off for payments without the key: no signature can pass', async () => {
    delete process.env.PAYSTACK_SECRET_KEY
    try {
      expect((await hook(ev, sign(JSON.stringify(ev), ''))).status).toBe(401)
      expect((await hook(ev, sign(JSON.stringify(ev), 'undefined'))).status).toBe(401)
    } finally { process.env.PAYSTACK_SECRET_KEY = SECRET }
  })
})

describe('what everyone can see about payments', () => {
  it('says payments are on, without any key', async () => {
    const r = await request(app).get('/api/payments/config')
    expect(r.body.enabled).toBe(true)
    expect(JSON.stringify(r.body)).not.toContain(SECRET)
  })
  it('says payments are off when there is no key', async () => {
    delete process.env.PAYSTACK_SECRET_KEY
    try { expect((await request(app).get('/api/payments/config')).body.enabled).toBe(false) } finally { process.env.PAYSTACK_SECRET_KEY = SECRET }
  })
  it('keeps money routes behind sign-in', async () => {
    for (const [m, p] of [['get', '/api/payments/me'], ['post', '/api/payments/card'], ['post', '/api/payments/payout'], ['post', '/api/payments/verify']]) {
      expect((await request(app)[m](p).send({})).status, p).toBe(401)
    }
  })
})

describe('every Dec 5–18 route is mounted', () => {
  // 401 / 403 means "there, but not for you"; 404 would mean the route was lost.
  const signedIn = [
    ['get', '/api/me/year'], ['get', '/api/notices'], ['post', '/api/notices/read'], ['get', '/api/support/mine'],
    ['get', '/api/verification/requests/mine'], ['get', '/api/posts/archive/mine'], ['get', '/api/admin/two-step'],
  ]
  it('answers signed-out visitors with 401, not 404', async () => {
    for (const [m, p] of signedIn) expect((await request(app)[m](p).send({})).status, p).toBe(401)
  })
  it('keeps the admin tools away from ordinary members', async () => {
    const me = await signUp('Plain Member')
    for (const p of ['/api/admin/tickets', '/api/admin/verification', '/api/admin/limits']) {
      expect((await me.agent.get(p)).status, p).toBe(403)
    }
    expect((await me.agent.put('/api/admin/policies/terms').send({ body: 'x' })).status).toBe(403)
  })
  it('serves the public pages to a browser', async () => {
    expect((await request(app).get('/api/globe').set('User-Agent', BROWSER)).status).toBe(200)
    expect((await request(app).get('/api/policies').set('User-Agent', BROWSER)).status).toBe(200)
  })
  it('lets a signed-in member read their year and notices', async () => {
    const me = await signUp('Year Reader')
    expect((await me.agent.get('/api/me/year')).status).toBe(200)
    expect((await me.agent.get('/api/notices')).status).toBe(200)
  })
})

describe('the two badges stay separate', () => {
  const profile = async (id) => (await request(app).get(`/api/users/${id}`)).body.user

  it('an ID check alone gives no blue check', async () => {
    const me = await signUp('ID Only')
    await q.run('UPDATE users SET id_verified = 1 WHERE id = ?', me.user.id)
    const p = await profile(me.user.id)
    expect(p.idVerified).toBe(true)
    expect(p.verifiedKinds || []).not.toContain('account')
  })
  it('an approved blue-check request alone does not mark someone as ID checked', async () => {
    const me = await signUp('Blue Only')
    const boss = await signUp('Badge Boss')
    await q.run('UPDATE users SET is_admin = 1, email_confirmed_at = ? WHERE id = ?', Date.now(), boss.user.id)
    const why = 'I run a well known account and people copy my name.'
    await q.run('UPDATE users SET id_verified = 1 WHERE id = ?', me.user.id) // asked for first
    const r = (await me.agent.post('/api/verification/requests').send({ type: 'account', why })).body.request
    expect(r?.id).toBeTruthy()
    await q.run('UPDATE users SET id_verified = 0 WHERE id = ?', me.user.id)
    const done = await boss.agent.post(`/api/admin/verification/${r.id}`).send({ decision: 'approve' })
    expect(done.status).toBe(200)
    const p = await profile(me.user.id)
    expect(p.verifiedKinds).toContain('account')
    expect(p.idVerified).toBeFalsy()
  })
})
