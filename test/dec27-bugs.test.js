// The bugs Nuel reported Dec 24 to 27.
import { beforeAll, describe, expect, it, afterEach } from 'vitest'
import { app, request, signUp, createCommunity, createPost } from './helpers.js'
import q from '../server/db.js'

let admin
beforeAll(async () => {
  admin = await signUp('Team Admin')
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
})
afterEach(() => { process.env.SHOW_SAMPLES = 'on' })

describe('followers', () => {
  it('hidden sample accounts are not counted, so the number matches the list', async () => {
    const me = await signUp('Counted'); const real = await signUp('Real Fan')
    const sample = await q.get('SELECT id FROM users WHERE is_seed = 1 LIMIT 1')
    await real.agent.post(`/api/users/${me.user.id}/follow`)
    await me.agent.post(`/api/users/${real.user.id}/follow`)
    for (const [a, b] of [[sample.id, me.user.id], [me.user.id, sample.id]]) await q.run('INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)', a, b, Date.now())
    process.env.SHOW_SAMPLES = 'off'
    const { stats } = (await request(app).get(`/api/users/${me.user.id}`)).body.user
    expect([stats.followers, stats.following]).toEqual([1, 1])
    for (const list of ['followers', 'following']) expect((await request(app).get(`/api/users/${me.user.id}/people?list=${list}`)).body.people.map((p) => p.id)).toEqual([real.user.id])
    const self = (await me.agent.get('/api/auth/me')).body.user
    expect(self.followerCount).toBe(1); expect(self.following).toEqual([real.user.id])
  })
})

describe('admins managing communities and events', () => {
  it('a member cannot use the tools', async () => {
    const { agent } = await signUp('Nosy')
    const c = await createCommunity(agent)
    expect((await agent.get('/api/admin/manage/communities')).status).toBe(403)
    expect((await agent.post(`/api/admin/communities/${c.id}/suspend`).send({ reason: 'x' })).status).toBe(403)
  })
  it('suspends a community for everyone but admins, then puts back only what it hid', async () => {
    const owner = await signUp('Owner'); const c = await createCommunity(owner.agent)
    const post = await createPost(owner.agent, c.id); const gone = await createPost(owner.agent, c.id, 'Removed before')
    await q.run('UPDATE posts SET hidden = 1 WHERE id = ?', gone.id)
    expect((await admin.agent.post(`/api/admin/communities/${c.id}/suspend`).send({})).status).toBe(400)
    expect((await admin.agent.post(`/api/admin/communities/${c.id}/suspend`).send({ reason: 'Spam' })).status).toBe(200)
    const seen = await owner.agent.get(`/api/communities/${c.id}`)
    expect(seen.status).toBe(403); expect(seen.body.error).toContain('Spam')
    expect((await request(app).get('/api/communities')).body.communities.some((x) => x.id === c.id)).toBe(false)
    expect((await owner.agent.post('/api/posts').send({ communityId: c.id, title: 'Still here' })).status).toBe(404)
    expect((await admin.agent.get(`/api/communities/${c.id}`)).body.community.suspended).toBe(true)
    await admin.agent.post(`/api/admin/communities/${c.id}/suspend`).send({ on: false })
    expect((await owner.agent.get(`/api/communities/${c.id}`)).status).toBe(200)
    expect((await q.get('SELECT hidden FROM posts WHERE id = ?', post.id)).hidden).toBe(0)
    expect((await q.get('SELECT hidden FROM posts WHERE id = ?', gone.id)).hidden).toBe(1)
  })
  it('suspends an event: off the list, closed page, no joining, and back again', async () => {
    const host = await signUp('Host')
    const made = await host.agent.post('/api/events').send({ title: 'Paused party', date: '2030-01-01', category: 'music', coverFit: 'contain' })
    const id = made.body.event.id
    expect(made.body.event.coverFit).toBe('contain')
    const guest = await signUp('Guest')
    await admin.agent.post(`/api/admin/events/${id}/suspend`).send({ reason: 'Checking' })
    expect((await request(app).get('/api/events')).body.events.some((e) => e.id === id)).toBe(false)
    expect((await guest.agent.get(`/api/events/${id}/people`)).body.event).toBe(null)
    expect((await guest.agent.post(`/api/events/${id}/rsvp`).send({ status: 'going' })).status).toBe(403)
    await admin.agent.post(`/api/admin/events/${id}/suspend`).send({ on: false })
    expect((await guest.agent.post(`/api/events/${id}/rsvp`).send({ status: 'going' })).status).toBe(200)
  })
  it('deletes someone else’s community, with the reason in the audit log', async () => {
    const owner = await signUp('Other Owner'); const c = await createCommunity(owner.agent, 'Picnic people')
    const list = (await admin.agent.get('/api/admin/manage/communities?q=picnic')).body.items
    expect(list.find((x) => x.id === c.id)).toMatchObject({ owner: 'Other Owner', people: 1 })
    expect((await admin.agent.delete(`/api/communities/${c.id}`).send({ reason: 'Asked to' })).status).toBe(200)
    expect((await q.get("SELECT detail FROM admin_audit WHERE action = 'community.deleted' AND detail LIKE ?", `%${c.id}%`)).detail).toContain('Asked to')
  })
})
