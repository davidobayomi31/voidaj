// Ways a real person hit an error on sign-up and sign-in that the older
// tests didn't try (Dec 23 audit). Each one is the server half; the
// browser half is in e2e/.
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q, { init } from '../server/db.js'

const unique = () => Math.random().toString(36).slice(2, 10)
const body = (email) => ({ name: 'Code Person', email, password: 'correct-horse-battery', birthDate: '2000-01-01' })

describe('sign-up and sign-in errors (Dec 23)', () => {
  // The first test clears a table before any request has created it.
  beforeAll(() => init())
  afterEach(async () => {
    process.env.RATE_LIMITS = 'off'
    delete process.env.SIGNUP_CODE_FIRST
    await q.run("DELETE FROM rate_hits WHERE key LIKE 'register:%' OR key LIKE 'login:%' OR key LIKE 'signupcode:%'")
  })

  it('does not count typing the emailed code as another sign-up', async () => {
    process.env.SIGNUP_CODE_FIRST = '1'
    process.env.RATE_LIMITS = 'on'
    await q.run("DELETE FROM rate_hits WHERE key LIKE 'register:%'")
    // Four people on one Wi-Fi start signing up…
    const people = []
    for (let i = 0; i < 4; i++) {
      const email = `wifi-${unique()}@example.com`
      const first = await request(app).post('/api/auth/register').send(body(email))
      expect(first.status).toBe(200)
      people.push({ email, code: first.body.devCode })
    }
    // …and each one's code still goes through, one wrong try included.
    for (const p of people) {
      expect((await request(app).post('/api/auth/register').send({ ...body(p.email), code: '000000' })).status).toBe(400)
      const done = await request(app).post('/api/auth/register').send({ ...body(p.email), code: p.code })
      expect(done.status).toBe(200)
      expect(done.body.user).toBeTruthy()
    }
  })

  it('limits "Send a new code"', async () => {
    process.env.SIGNUP_CODE_FIRST = '1'
    process.env.RATE_LIMITS = 'on'
    const email = `resend-limit-${unique()}@example.com`
    await request(app).post('/api/auth/register').send(body(email))
    const statuses = []
    for (let i = 0; i < 7; i++) statuses.push((await request(app).post('/api/auth/register/resend').send({ email })).status)
    expect(statuses).toContain(429)
  })

  it('tells someone who never typed their sign-up code to finish, not "wrong password"', async () => {
    process.env.SIGNUP_CODE_FIRST = '1'
    const email = `unfinished-${unique()}@example.com`
    await request(app).post('/api/auth/register').send(body(email))
    const res = await request(app).post('/api/auth/login').send({ email, password: 'correct-horse-battery' })
    expect(res.status).toBe(401)
    expect(res.body.code).toBe('unfinished_signup')
    expect(res.body.error).toMatch(/finished creating/)
    // Someone with no sign-up at all still gets the plain answer.
    const nobody = await request(app).post('/api/auth/login').send({ email: `nobody-${unique()}@example.com`, password: 'x' })
    expect(nobody.body.error).toBe('Wrong email, username or password.')
  })

  it('does not lock everyone on one network out after 10 wrong tries on other accounts', async () => {
    const { email, password } = await signUp('Shared Network')
    process.env.RATE_LIMITS = 'on'
    await q.run("DELETE FROM rate_hits WHERE key LIKE 'login:%'")
    // Ten different people on the same mobile network mistype once each.
    for (let i = 0; i < 10; i++) {
      await request(app).post('/api/auth/login').send({ email: `typo-${unique()}@example.com`, password: 'wrong' })
    }
    const ok = await request(app).post('/api/auth/login').send({ email, password })
    expect(ok.status).toBe(200)
  })

  it('tells the picker how big a video can be', async () => {
    const { agent } = await signUp('Video Limit')
    const res = await agent.get('/api/media/limits')
    expect(res.status).toBe(200)
    expect(res.body.videoMaxBytes).toBe(25 * 1024 * 1024)
    expect((await request(app).get('/api/media/limits')).status).toBe(401)
  })
})
