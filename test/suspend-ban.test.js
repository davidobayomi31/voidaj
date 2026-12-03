// Suspend, ban and take down (Nuel, Dec 3: "Suspending accounts ... take
// down something ... the email or username should be blacklisted").
import { describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import { q } from '../server/db.js'

async function admin(name = 'Boss') {
  const a = await signUp(name)
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', a.user.id)
  return a
}

describe('suspending an account', () => {
  it('signs them out, blocks sign-in, hides their things, and undoes it all', async () => {
    const boss = await admin()
    const p = await signUp('Spammer')
    const post = (await p.agent.post('/api/posts').send({ audience: 'public', body: 'buy my stuff' })).body.post
    const job = (await p.agent.post('/api/jobs').send({ title: 'Easy cash', category: 'Moving' })).body.job
    const viewer = await signUp('Viewer')

    expect((await p.agent.post(`/api/admin/users/${boss.user.id}/suspend`).send({})).status).toBe(403)
    expect((await boss.agent.post(`/api/admin/users/${p.user.id}/suspend`).send({ reason: 'spam' })).status).toBe(200)

    // Their open session ends, and they can't sign in again.
    expect((await p.agent.get('/api/auth/me')).body.user).toBeNull()
    const login = await request(app).post('/api/auth/login').send({ email: p.email, password: p.password })
    expect(login.status).toBe(403)
    expect(login.body.error).toMatch(/suspended/)
    // Hidden from everyone but admins.
    expect((await viewer.agent.get(`/api/users/${p.user.id}`)).status).toBe(404)
    expect((await boss.agent.get(`/api/users/${p.user.id}`)).status).toBe(200)
    expect((await q.get('SELECT hidden FROM posts WHERE id = ?', post.id)).hidden).toBe(2)
    expect((await q.get('SELECT status FROM jobs WHERE id = ?', job.id)).status).toBe('suspended')
    const people = (await viewer.agent.get('/api/people/search?q=Spammer')).body.people
    expect(people.some((x) => x.id === p.user.id)).toBe(false)

    expect((await boss.agent.post(`/api/admin/users/${p.user.id}/unsuspend`)).status).toBe(200)
    expect((await request(app).post('/api/auth/login').send({ email: p.email, password: p.password })).status).toBe(200)
    expect((await q.get('SELECT hidden FROM posts WHERE id = ?', post.id)).hidden).toBe(0)
    expect((await q.get('SELECT status FROM jobs WHERE id = ?', job.id)).status).toBe('open')
  })

  it('lifting a suspension leaves posts a moderator removed still removed', async () => {
    const boss = await admin('Boss2')
    const p = await signUp('Poster')
    const post = (await p.agent.post('/api/posts').send({ audience: 'public', body: 'removed already' })).body.post
    await q.run('UPDATE posts SET hidden = 1 WHERE id = ?', post.id)
    await boss.agent.post(`/api/admin/users/${p.user.id}/suspend`).send({})
    await boss.agent.post(`/api/admin/users/${p.user.id}/unsuspend`)
    expect((await q.get('SELECT hidden FROM posts WHERE id = ?', post.id)).hidden).toBe(1)
  })
})

describe('banning an account', () => {
  it('removes it and stops the email and username coming back, until lifted', async () => {
    const boss = await admin('Boss3')
    const p = await signUp('Scammer')
    const handle = p.user.handle.replace(/^@/, '')
    expect((await boss.agent.post(`/api/admin/users/${p.user.id}/ban`).send({ reason: 'scam' })).status).toBe(200)
    expect((await boss.agent.get(`/api/users/${p.user.id}`)).status).toBe(404)

    const again = await request(app).post('/api/auth/register').send({ name: 'Scammer Again', email: p.email, password: 'another-pass-123', birthDate: '2000-01-01' })
    expect(again.status).toBe(403)
    const bans = (await boss.agent.get('/api/admin/bans')).body
    expect(bans.emails.map((b) => b.email)).toContain(p.email.toLowerCase())
    expect(bans.handles.map((h) => h.handle)).toContain(handle)
    // Nobody else can take the username.
    const other = await signUp('Someone')
    const taken = await other.agent.patch('/api/auth/me').send({ handle })
    expect(taken.status).toBe(409)
    expect(taken.body.error).toMatch(/reserved/)

    expect((await boss.agent.delete(`/api/admin/bans/email/${encodeURIComponent(p.email)}`)).status).toBe(200)
    const back = await request(app).post('/api/auth/register').send({ name: 'Back', email: p.email, password: 'another-pass-123', birthDate: '2000-01-01' })
    expect(back.status).toBe(200)
  })
})

describe('taking things down', () => {
  it('lets admins take down any post or event, and nobody else', async () => {
    const boss = await admin('Boss4')
    const author = await signUp('Author')
    const post = (await author.agent.post('/api/posts').send({ audience: 'public', body: 'bad post' })).body.post
    const ev = (await author.agent.post('/api/events').send({ title: 'Fake event', date: '2099-03-01', category: 'music', audience: 'public' })).body.event
    expect((await author.agent.post(`/api/admin/posts/${post.id}/remove`)).status).toBe(403)
    expect((await boss.agent.post(`/api/admin/posts/${post.id}/remove`)).status).toBe(200)
    expect((await q.get('SELECT hidden FROM posts WHERE id = ?', post.id)).hidden).toBe(1)
    expect((await boss.agent.post(`/api/admin/events/${ev.id}/remove`)).status).toBe(200)
    const list = (await author.agent.get('/api/events')).body.events
    expect(list.some((e) => e.id === ev.id)).toBe(false)
    expect((await author.agent.get(`/api/events/${ev.id}/people`)).body.removed).toBe(true)
  })
})
