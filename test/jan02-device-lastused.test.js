// Jan 2 (David): the admin code is asked once on each device, the sign-in
// button used last is remembered, and open problem reports are counted on
// Admin's first screen.
import { describe, it, expect } from 'vitest'
import { app, request, signUp } from './helpers.js'
import { q } from '../server/db.js'

async function admin(name) {
  const a = await signUp(name)
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', a.user.id)
  return a
}
async function withTwoStep(run) {
  const was = process.env.ADMIN_TWO_STEP
  process.env.ADMIN_TWO_STEP = 'on'
  try { await run() } finally { if (was === undefined) delete process.env.ADMIN_TWO_STEP; else process.env.ADMIN_TWO_STEP = was }
}
const confirm = async (agent) => {
  const { code } = (await agent.post('/api/admin/two-step/send')).body
  return agent.post('/api/admin/two-step/verify').send({ code })
}
const passed = async (agent) => (await agent.get('/api/admin/two-step')).body.passed
const signIn = (agent, who, password = who.password) => agent.post('/api/auth/login').send({ email: who.email, password })
const cookie = (res, name) => (res.headers['set-cookie'] || []).find((c) => c.startsWith(`${name}=`))

describe('the admin’s device is remembered', () => {
  it('asks once, and not again after signing out and back in', () => withTwoStep(async () => {
    const boss = await admin('Once Admin')
    const done = await confirm(boss.agent)
    expect(done.status).toBe(200)
    // 400 days, the longest a browser keeps a cookie, and hidden from scripts.
    expect(cookie(done, 'voidaj_admin2')).toMatch(/Max-Age=34560000/)
    expect(cookie(done, 'voidaj_admin2')).toMatch(/HttpOnly/)
    await boss.agent.post('/api/auth/logout')
    expect((await signIn(boss.agent, boss)).status).toBe(200)
    expect(await passed(boss.agent)).toBe(true)
    expect((await boss.agent.get('/api/admin/tickets')).status).toBe(200)
  }))

  it('still asks on another device, and for another admin on the same one', () => withTwoStep(async () => {
    const boss = await admin('Two Devices')
    expect((await confirm(boss.agent)).status).toBe(200)
    const other = request.agent(app)
    await signIn(other, boss)
    expect(await passed(other)).toBe(false)
    const second = await admin('Second Admin')
    await signIn(boss.agent, second)
    expect(await passed(boss.agent)).toBe(false)
  }))

  it('forgets every device when the password changes or other devices are signed out', () => withTwoStep(async () => {
    const boss = await admin('Forgetful Admin')
    expect((await confirm(boss.agent)).status).toBe(200)
    expect((await boss.agent.post('/api/auth/password').send({ current: boss.password, next: 'another-long-password' })).status).toBe(200)
    expect(await passed(boss.agent)).toBe(false)
    expect((await confirm(boss.agent)).status).toBe(200)
    expect((await boss.agent.post('/api/auth/logout-others')).status).toBe(200)
    expect(await passed(boss.agent)).toBe(false)
  }))

  it('does not take a cookie that was altered', () => withTwoStep(async () => {
    const boss = await admin('Forged Admin')
    const done = await confirm(boss.agent)
    const [userId, , sig] = cookie(done, 'voidaj_admin2').split(';')[0].split('=')[1].split('.')
    const session = cookie(await signIn(request.agent(app), boss), 'is_token').split(';')[0]
    const res = await request(app).get('/api/admin/two-step').set('Cookie', `${session}; voidaj_admin2=${userId}.${Date.now() + 9e11}.${sig}`)
    expect(res.body).toEqual({ on: true, passed: false })
  }))
})

describe('the sign-in button used last', () => {
  it('is kept in a cookie the page can read, and survives signing out', async () => {
    const me = await signUp('Comes Back')
    const res = await signIn(me.agent, me)
    const kept = cookie(res, 'voidaj_last_signin')
    expect(kept).toContain('voidaj_last_signin=email')
    expect(kept).not.toMatch(/HttpOnly/)
    const out = await me.agent.post('/api/auth/logout')
    expect(cookie(out, 'voidaj_last_signin')).toBeUndefined()
  })
  it('isn’t set by a wrong password', async () => {
    const me = await signUp('Typo Maker')
    const res = await signIn(request.agent(app), me, 'wrong-password')
    expect(res.status).toBe(401)
    expect(cookie(res, 'voidaj_last_signin')).toBeUndefined()
  })
})

describe('problem reports on Admin’s first screen', () => {
  it('counts the open ones', async () => {
    const boss = await admin('Counting Admin')
    const before = (await boss.agent.get('/api/admin/overview')).body.waiting.tickets
    const id = (await request(app).post('/api/support').send({ kind: 'problem', body: 'Signed out and the button does nothing' })).body.id
    expect((await boss.agent.get('/api/admin/overview')).body.waiting.tickets).toBe(before + 1)
    await boss.agent.post(`/api/admin/tickets/${id}`).send({ status: 'fixed' })
    expect((await boss.agent.get('/api/admin/overview')).body.waiting.tickets).toBe(before)
  })
})
