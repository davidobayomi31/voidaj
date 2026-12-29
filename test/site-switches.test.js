// Site switches, read-only and maintenance mode, announcements (Nuel, Dec 24).
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { SWITCHES } from '../server/site-switches.js'

let founder, admin, member
beforeAll(async () => {
  founder = await signUp('Founder'); admin = await signUp('Admin'); member = await signUp('Member')
  await q.run('UPDATE users SET is_admin = 1, is_founder = 1 WHERE id = ?', founder.user.id)
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
})
const save = (body, who = founder) => who.agent.put('/api/admin/site').send(body)
const reset = async () => { await save({ mode: 'open', note: '', say: null }); for (const s of SWITCHES) await save({ id: s.id, off: false }) }
afterEach(reset)
const post = (m) => m.agent.post('/api/posts').send({ body: 'Hello', audience: 'public' })

describe('site switches', () => {
  it('starts with everything on, and only founders change it', async () => {
    expect((await request(app).get('/api/site')).body).toEqual({ mode: 'open', note: '', off: [], say: null })
    expect((await member.agent.get('/api/admin/site')).status).toBe(403)
    expect((await admin.agent.get('/api/admin/site')).body.founder).toBe(false)
    expect((await save({ id: 'posting', off: true }, admin)).status).toBe(403)
    expect((await save({ id: '__proto__', off: true })).status).toBe(400)
    expect((await save({ mode: 'closed' })).status).toBe(400)
  })
  it('every route a switch names is a real one', async () => {
    const count = (r) => app.router.stack.filter((l) => l.route?.path === r.split(' ')[1] && l.route.methods[r.split(' ')[0]]).length
    // The gate itself is one; the route it guards is another.
    for (const s of SWITCHES) for (const r of s.routes) expect([r, count(r) >= 2]).toEqual([r, true])
  })
  it('switches one part off for members, in the founder’s words, and back on', async () => {
    const view = (await save({ id: 'posting', off: true, words: 'Back at 6.' })).body
    expect(view.switches.find((s) => s.id === 'posting').off).toMatchObject({ words: 'Back at 6.', by: 'Founder' })
    expect(view.log[0]).toMatchObject({ what: 'Posts, takes and statuses: off', by: 'Founder' })
    const no = await post(member)
    expect([no.status, no.body.code, no.body.error]).toEqual([503, 'switched_off', 'Back at 6.'])
    expect((await post(admin)).status).toBe(200)
    expect((await member.agent.get('/api/posts')).status).toBe(200)
    expect((await member.agent.post('/api/jobs').send({})).body.code).not.toBe('switched_off')
    await save({ id: 'posting', off: false })
    expect((await post(member)).status).toBe(200)
  })
  it('sign-ups off: nobody new, but members still sign in', async () => {
    await save({ id: 'signups', off: true })
    const r = await request(app).post('/api/auth/register').send({ name: 'New', email: 'new-one@example.com', password: 'correct-horse', birthDate: '2000-01-01' })
    expect([r.status, r.body.error]).toEqual([503, 'New accounts are paused for a short while. Please try again later.'])
    expect((await request(app).post('/api/auth/login').send({ email: member.email, password: member.password })).status).toBe(200)
  })
  it('read-only: people look, nothing is saved', async () => {
    await save({ mode: 'readonly' })
    expect((await request(app).get('/api/posts')).status).toBe(200)
    expect((await post(member)).body.code).toBe('read_only')
    expect((await member.agent.patch('/api/auth/me').send({ name: 'X' })).body.code).toBe('read_only')
    expect((await member.agent.delete('/api/auth/me').send({})).body.code).toBe('read_only')
    expect((await request(app).post('/api/auth/login').send({ email: member.email, password: member.password })).status).toBe(200)
    expect((await post(admin)).status).toBe(200)
  })
  it('maintenance: only admins get in, and a founder can always open it again', async () => {
    await save({ mode: 'maintenance', note: 'Moving house.' })
    const r = await member.agent.get('/api/posts')
    expect([r.status, r.body.code, r.body.error]).toEqual([503, 'maintenance', 'Moving house.'])
    expect((await request(app).get('/api/site')).body.mode).toBe('maintenance')
    expect((await member.agent.get('/api/auth/me')).body.user.id).toBe(member.user.id)
    expect((await admin.agent.get('/api/posts')).status).toBe(200)
    // Signed out completely, a founder signs in and opens it.
    const agent = request.agent(app)
    expect((await agent.post('/api/auth/login').send({ email: founder.email, password: founder.password })).status).toBe(200)
    expect((await agent.put('/api/admin/site').send({ mode: 'open' })).body.mode).toBe('open')
    expect((await member.agent.get('/api/posts')).status).toBe(200)
  })
  it('money already on its way still arrives', async () => {
    await save({ mode: 'maintenance' })
    expect((await request(app).post('/api/paystack/webhook').send({})).status).toBe(401) // reached: the signature is wrong
    expect((await member.agent.post('/api/payments/verify').send({ reference: 'x' })).body.code).not.toBe('maintenance')
  })
  it('an announcement shows, and comes down by itself', async () => {
    expect((await save({ say: { text: ' ' } })).status).toBe(400)
    await save({ say: { text: 'Storm tonight', urgent: true, hours: 1 } })
    expect((await request(app).get('/api/site')).body.say).toMatchObject({ text: 'Storm tonight', urgent: true })
    const row = await q.get("SELECT value FROM site_settings WHERE id = 'site'"); const v = JSON.parse(row.value); v.say.until = 1
    await q.run("UPDATE site_settings SET value = ? WHERE id = 'site'", JSON.stringify(v)); await founder.agent.get('/api/admin/site')
    expect((await request(app).get('/api/site')).body.say).toBeNull()
  })
})
