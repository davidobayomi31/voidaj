// Nobody may be locked out of their own account (David, Dec 24: "under no
// circumstance should someone not be able to sign in"). Each test is a way
// it did happen, or nearly could.
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q, { init } from '../server/db.js'

const DAY = 24 * 3600 * 1000
const unique = () => Math.random().toString(36).slice(2, 10)
const awayFor = (id, days) => q.run('UPDATE users SET last_seen_at = ?, created_at = ? WHERE id = ?', Date.now() - days * DAY, Date.now() - (days + 1) * DAY, id)
const post = (path, body, agent = request(app)) => agent.post(`/api/auth/${path}`).send(body)

describe('everyone can always sign in', () => {
  beforeAll(() => init())
  afterEach(async () => {
    process.env.RATE_LIMITS = 'off'
    delete process.env.SIGNUP_CODE_FIRST
    await q.run("DELETE FROM rate_hits WHERE key LIKE 'login:%' OR key LIKE 'forgot:%' OR key LIKE 'register:%' OR key LIKE 'signupcode:%'")
  })

  // The bug: the sign-in worked, then the next request threw them out.
  it.each([8, 60, 400, 2000])('after %i days away, signing in works and lasts', async (days) => {
    const p = await signUp('Long Away')
    await awayFor(p.user.id, days)
    const agent = request.agent(app)
    expect((await post('login', { email: p.email, password: p.password }, agent)).status).toBe(200)
    expect((await agent.get('/api/auth/me')).body.user?.id).toBe(p.user.id)
    expect((await agent.get('/api/chats')).status).toBe(200)
    expect((await agent.get('/api/auth/me')).body.user?.id).toBe(p.user.id)
  })

  it('after a long time away, a new password by email works and lasts', async () => {
    const p = await signUp('Away Forgot')
    await awayFor(p.user.id, 90)
    const agent = request.agent(app)
    const { devCode } = (await post('forgot', { email: p.email })).body
    expect((await post('reset', { email: p.email, code: devCode, password: 'another-password' }, agent)).status).toBe(200)
    expect((await agent.get('/api/auth/me')).body.user?.id).toBe(p.user.id)
  })

  it('a brand-new account can sign out and straight back in, by email or username', async () => {
    const p = await signUp('Brand New')
    await p.agent.post('/api/auth/logout')
    for (const typed of [p.email, ` ${p.email.toUpperCase()} `, p.user.handle, p.user.handle.replace('@', '')]) {
      const agent = request.agent(app)
      expect((await post('login', { email: typed, password: p.password }, agent)).status, typed).toBe(200)
      expect((await agent.get('/api/auth/me')).body.user?.id).toBe(p.user.id)
    }
  })

  it('someone else guessing the password does not lock the owner out', async () => {
    const p = await signUp('Guessed At')
    process.env.RATE_LIMITS = 'on'
    for (let i = 0; i < 12; i++) await post('login', { email: p.email, password: 'wrong' }).set('X-Forwarded-For', '203.0.113.9')
    expect((await post('login', { email: p.email, password: p.password }).set('X-Forwarded-For', '203.0.113.9')).status).toBe(429)
    expect((await post('login', { email: p.email, password: p.password }).set('X-Forwarded-For', '198.51.100.7')).status).toBe(200)
  })

  it('after too many wrong tries, "Forgot password?" gets them in at once', async () => {
    const p = await signUp('Locked Out')
    process.env.RATE_LIMITS = 'on'
    for (let i = 0; i < 10; i++) await post('login', { email: p.email, password: 'wrong' })
    const stopped = await post('login', { email: p.email, password: p.password })
    expect(stopped.status).toBe(429)
    expect(stopped.body.error).toMatch(/Forgot password/)
    const { devCode } = (await post('forgot', { email: p.user.handle })).body // a username works too
    expect((await post('reset', { email: p.user.handle, code: devCode, password: 'fresh-password' })).status).toBe(200)
    expect((await post('login', { email: p.email, password: 'fresh-password' })).status).toBe(200)
  })

  it('twenty people on one Wi-Fi can each get a reset code', async () => {
    process.env.RATE_LIMITS = 'on'
    for (let i = 0; i < 20; i++) expect((await post('forgot', { email: `wifi-${unique()}@example.com` })).status).toBe(200)
  })

  it('an account made with Google is told so, and can set a password', async () => {
    const p = await signUp('Google Person')
    await q.run('UPDATE users SET password_hash = NULL, google_sub = ?, email_confirmed_at = ? WHERE id = ?', `g-${unique()}`, Date.now(), p.user.id)
    const r = await post('login', { email: p.email, password: 'whatever-it-is' })
    expect(r.status).toBe(401)
    expect(r.body.code).toBe('use_social')
    expect(r.body.error).toMatch(/Continue with Google/)
    const { devCode } = (await post('forgot', { email: p.email })).body
    expect((await post('reset', { email: p.email, code: devCode, password: 'now-has-one' })).status).toBe(200)
    expect((await post('login', { email: p.email, password: 'now-has-one' })).status).toBe(200)
  })

  it('an unfinished sign-up can be finished with only the email, a password and a new code', async () => {
    process.env.SIGNUP_CODE_FIRST = '1'
    const email = `later-${unique()}@example.com`
    await post('register', { name: 'Came Back', email, password: 'first-password', birthDate: '2000-01-01', country: 'GH' })
    expect((await post('login', { email, password: 'typed-now' })).body.code).toBe('unfinished_signup')
    const { devCode } = (await post('register/resend', { email })).body
    const agent = request.agent(app)
    const done = await post('register', { email, password: 'typed-now', code: devCode }, agent)
    expect(done.status, JSON.stringify(done.body)).toBe(200)
    expect(done.body.user).toMatchObject({ name: 'Came Back', country: 'GH' })
    expect((await agent.get('/api/auth/me')).body.user?.id).toBe(done.body.user.id)
    // The password is the one typed with the code, so whoever started the
    // sign-up can't keep a way in.
    expect((await post('login', { email, password: 'typed-now' })).status).toBe(200)
    expect((await post('login', { email, password: 'first-password' })).status).toBe(401)
  })

  it('signing up twice with one email points to signing in', async () => {
    const p = await signUp('Already Here')
    const r = await post('register', { name: 'Already Here', email: p.email, password: 'password1', birthDate: '2000-01-01' })
    expect(r.status).toBe(409)
    expect(r.body.code).toBe('have_account')
  })
})
