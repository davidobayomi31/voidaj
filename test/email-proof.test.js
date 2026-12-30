// What an email address proves, and what the emailed codes guarantee.
import crypto from 'crypto'
import jwt from 'jsonwebtoken'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const BOSS = vi.hoisted(() => {
  process.env.ADMIN_EMAILS = 'boss-one@example.com,boss-two@example.com'
  return ['boss-one@example.com', 'boss-two@example.com']
})
const { allAtOnce, app, request, signUp } = await import('./helpers.js')
const { default: q, pool } = await import('../server/db.js')
const guard = await import('../server/guard.js')

const hash = (code) => crypto.createHash('sha256').update(code).digest('hex')
const CODE = '246810'
const address = () => `new-${crypto.randomUUID().slice(0, 8)}@example.com`
const meOf = async (agent) => (await agent.get('/api/auth/me')).body.user
const confirmFirst = (who) => q.run('UPDATE users SET email_confirmed_at = ? WHERE id = ?', Date.now(), who.user.id)
const login = (email, password) => request(app).post('/api/auth/login').send({ email, password })
// The code itself only goes to the inbox, so the test swaps in one it knows.
const knowCode = (who) => q.run('UPDATE email_changes SET code_hash = ? WHERE user_id = ?', hash(CODE), who.user.id)

const CLIENT_ID = 'test-client.apps.googleusercontent.com'
async function google(email, sub = crypto.randomUUID()) {
  const token = jwt.sign({ iss: 'https://accounts.google.com', aud: CLIENT_ID, email_verified: true, sub, email, name: 'Google Person' }, 'not-checked')
  const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ id_token: token }), { status: 200 }))
  const agent = request.agent(app)
  const start = await agent.get('/api/auth/google/start')
  const back = await agent.get(`/api/auth/google/callback?code=x&state=${encodeURIComponent(new URL(start.headers.location).searchParams.get('state'))}`)
  spy.mockRestore()
  return { agent, sub, back: back.headers.location, user: await meOf(agent) }
}
beforeEach(() => { process.env.GOOGLE_CLIENT_ID = CLIENT_ID; process.env.GOOGLE_CLIENT_SECRET = 'test-secret' })
afterEach(() => { delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET })

describe('each code allows five tries', () => {
  // Thirty wrong tries at once, then the right one: it's no longer accepted.
  const together = (send) => Promise.all(Array.from({ length: 30 }, (_, i) => send(String(100000 + i))))
  const looked = (rs) => rs.filter((r) => /isn’t right/.test(r.body?.error || r.error)).length

  it('for a new password', async () => {
    const p = await signUp('Reset Tries')
    await request(app).post('/api/auth/forgot').send({ email: p.email })
    await q.run('UPDATE users SET reset_code = ? WHERE id = ?', hash(CODE), p.user.id)
    const send = (code) => request(app).post('/api/auth/reset').send({ email: p.email, code, password: 'another-password' })
    expect(looked(await together(send))).toBe(5)
    expect((await send(CODE)).status).toBe(400)
    expect((await login(p.email, p.password)).status).toBe(200)
  })

  it('for a sign-up', async () => {
    const email = address()
    await guard.stageSignup({ email, name: 'Sign Up', passwordHash: 'x', birthDate: '2000-01-01', country: 'NG' })
    await q.run('UPDATE pending_signups SET code_hash = ? WHERE email = ?', hash(CODE), email)
    expect(looked(await together((code) => guard.checkSignupCode(email, code)))).toBe(5)
    expect((await guard.checkSignupCode(email, CODE)).ok).toBeUndefined()
  })

  it('for a first email, and for a new one', async () => {
    const p = await signUp('Confirm Tries')
    const send = (code) => p.agent.post('/api/auth/confirm-email').send({ code })
    await q.run('UPDATE users SET email_code = ? WHERE id = ?', hash(CODE), p.user.id)
    expect(looked(await together(send))).toBe(5)
    expect((await send(CODE)).status).toBe(400)
    await p.agent.post('/api/auth/email').send({ email: address(), password: p.password })
    await knowCode(p)
    expect(looked(await together(send))).toBe(5)
    expect((await send(CODE)).status).toBe(400)
    expect((await meOf(p.agent)).email).toBe(p.email)
  })

  it('for the admin pages', async () => {
    const p = await signUp('Admin Tries')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', p.user.id)
    const { code } = (await p.agent.post('/api/admin/two-step/send')).body
    const send = (c) => p.agent.post('/api/admin/two-step/verify').send({ code: c })
    await q.run('UPDATE admin_codes SET tries = 4 WHERE user_id = ?', p.user.id)
    expect(looked(await allAtOnce(3, 'SELECT 1 FROM admin_codes WHERE user_id = ? FOR UPDATE', p.user.id, () => send('x')))).toBe(1)
    expect((await send(code)).status).toBe(429)
  })

  it('and the fifth can be the right one', async () => {
    const p = await signUp('Fifth Time')
    const { devCode } = (await request(app).post('/api/auth/forgot').send({ email: p.email })).body
    const send = (code) => request(app).post('/api/auth/reset').send({ email: p.email, code, password: 'another-password' })
    for (let i = 0; i < 4; i++) expect((await send('x')).status).toBe(400)
    expect((await send(devCode)).status).toBe(200)
  })
})

describe('a new email address', () => {
  it('takes over once its code is typed in; the old one works until then', async () => {
    const p = await signUp('Mover')
    await confirmFirst(p)
    const next = address()
    const asked = await p.agent.post('/api/auth/email').send({ email: next.toUpperCase(), password: p.password })
    expect(asked.body.user).toMatchObject({ email: p.email, emailConfirmed: true, emailPending: next })
    expect((await login(p.email, p.password)).status).toBe(200)
    expect((await login(next, p.password)).status).toBe(401)
    await knowCode(p)
    const moved = await p.agent.post('/api/auth/confirm-email').send({ code: CODE })
    expect(moved.body.user).toMatchObject({ email: next, emailConfirmed: true, emailPending: '' })
    expect((await login(next, p.password)).status).toBe(200)
    expect((await login(p.email, p.password)).status).toBe(401)
  })

  it('can be asked for again, or dropped by keeping the old one', async () => {
    const p = await signUp('Changed Mind')
    await confirmFirst(p)
    const next = address()
    await p.agent.post('/api/auth/email').send({ email: next, password: p.password })
    const first = await q.get('SELECT code_hash FROM email_changes WHERE user_id = ?', p.user.id)
    expect((await p.agent.post('/api/auth/email-code')).body.confirmed).toBeUndefined()
    expect((await q.get('SELECT code_hash FROM email_changes WHERE user_id = ?', p.user.id)).code_hash).not.toBe(first.code_hash)
    expect((await p.agent.post('/api/auth/email').send({ email: p.email, password: p.password })).body.user.emailPending).toBe('')
  })

  it('is dropped by a password reset', async () => {
    const p = await signUp('Reset Mover')
    await confirmFirst(p)
    await p.agent.post('/api/auth/email').send({ email: address(), password: p.password })
    await knowCode(p)
    const { devCode } = (await request(app).post('/api/auth/forgot').send({ email: p.email })).body
    const agent = request.agent(app)
    expect((await agent.post('/api/auth/reset').send({ email: p.email, code: devCode, password: 'another-password' })).body.user.emailPending).toBe('')
    await agent.post('/api/auth/confirm-email').send({ code: CODE })
    expect((await meOf(agent)).email).toBe(p.email)
  })

  it('isn’t taken from someone who confirmed it first', async () => {
    const p = await signUp('Too Late')
    await confirmFirst(p)
    const next = address()
    await p.agent.post('/api/auth/email').send({ email: next, password: p.password })
    await knowCode(p)
    const owner = await google(next)
    expect(owner.user.email).toBe(next)
    expect(owner.user.id).not.toBe(p.user.id)
    const late = await p.agent.post('/api/auth/confirm-email').send({ code: CODE })
    expect(late.status).toBe(400)
    expect((await meOf(p.agent)).email).toBe(p.email)
    expect((await login(next, p.password)).status).toBe(401)
  })
})

describe('an email that was never confirmed', () => {
  // How accounts that changed their email before codes came first look.
  const unproven = (who, email) => q.run("UPDATE users SET email = ?, email_confirmed_at = NULL, email_code = 'x' WHERE id = ?", email, who.user.id)

  it('doesn’t join a Google sign-in to a password account until it’s confirmed', async () => {
    const p = await signUp('Not Yet')
    const email = address()
    await unproven(p, email)
    const refused = await google(email)
    expect(refused.user).toBeNull()
    expect(decodeURIComponent(refused.back)).toMatch(/isn’t confirmed yet/)
    // They can still sign in, confirm it, and then use Google.
    expect((await login(email, p.password)).status).toBe(200)
    await q.run('UPDATE users SET email_code = ?, email_code_expires = ? WHERE id = ?', hash(CODE), Date.now() + 60000, p.user.id)
    expect((await p.agent.post('/api/auth/confirm-email').send({ code: CODE })).status).toBe(200)
    expect((await google(email)).user.id).toBe(p.user.id)
  })

  it('stays with the person whose Google account it is; the other keeps their own sign-in', async () => {
    const first = await google(address())
    const email = address()
    await unproven(first, email)
    // No password code goes to an inbox that may not be theirs.
    expect((await request(app).post('/api/auth/forgot').send({ email })).body.devCode).toBeUndefined()
    const owner = await google(email)
    expect(owner.user.email).toBe(email)
    expect(owner.user.id).not.toBe(first.user.id)
    expect((await google(address(), first.sub)).user.id).toBe(first.user.id)
  })
})

describe('admins named by email', () => {
  it('become admins once that address is confirmed, however they sign in', async () => {
    const member = await google(address())
    await member.agent.post('/api/auth/email').send({ email: BOSS[0] })
    expect((await meOf(member.agent)).isAdmin).toBe(false)
    await q.run("UPDATE users SET email = ?, email_confirmed_at = NULL, email_code = 'x' WHERE id = ?", BOSS[0], member.user.id)
    expect((await meOf(member.agent)).isAdmin).toBe(false)
    const boss = await google(BOSS[1])
    expect((await meOf(boss.agent)).isAdmin).toBe(true)
  })
})

describe('a new version of the database', () => {
  it('only counts an email as confirmed by itself if the account is older than email codes', async () => {
    const add = async (at) => {
      const p = await signUp('Upgrade')
      await q.run('UPDATE users SET email_confirmed_at = NULL, email_code = NULL, created_at = ? WHERE id = ?', at, p.user.id)
      return async () => !!(await q.get('SELECT email_confirmed_at FROM users WHERE id = ?', p.user.id)).email_confirmed_at
    }
    const before = await add(Date.UTC(2026, 9, 1))
    const after = await add(Date.now())
    await pool.query("UPDATE schema_meta SET version = 'older'")
    vi.resetModules()
    const again = await import('../server/db.js')
    await again.init()
    await again.pool.end()
    expect(await before()).toBe(true)
    expect(await after()).toBe(false)
  })
})
