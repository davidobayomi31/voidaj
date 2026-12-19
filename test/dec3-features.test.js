// Nuel's Dec 3 notes: an admin can take a business down; nobody else but
// its owner can, and an admin still can't edit someone else's business.
// Events: when each was made, and which people you follow are going.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'
import { q } from '../server/db.js'

describe('Dec 3', () => {
  it('lets an admin take down a business someone else runs', async () => {
    const owner = await signUp('Owner')
    const stranger = await signUp('Stranger')
    const boss = await signUp('Boss')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', boss.user.id)
    const biz = (await owner.agent.post('/api/businesses').send({ name: 'Sample Estates', category: 'real-estate', city: 'Lagos' })).body.business
    expect((await stranger.agent.delete(`/api/businesses/${biz.id}`)).status).toBe(403)
    expect((await boss.agent.delete(`/api/businesses/${biz.id}`)).status).toBe(200)
    expect((await owner.agent.get(`/api/businesses/${biz.id}`)).status).toBe(404)
  })

  it('an admin still cannot edit a business that isn’t theirs', async () => {
    const owner = await signUp('Owner2')
    const boss = await signUp('Boss2')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', boss.user.id)
    const biz = (await owner.agent.post('/api/businesses').send({ name: 'Shop', category: 'food', city: 'Lagos' })).body.business
    expect((await boss.agent.patch(`/api/businesses/${biz.id}`).send({ name: 'Mine now' })).status).toBe(403)
  })

  it('events carry when they were made, for the New events row', async () => {
    const host = await signUp('Host')
    const ev = (await host.agent.post('/api/events').send({ title: 'Fresh meetup', date: '2099-02-01', category: 'music', audience: 'public' })).body.event
    expect(typeof ev.createdAt).toBe('number')
  })

  it('Friends are going lists people you follow who chose to show it', async () => {
    const host = await signUp('Host2')
    const shown = await signUp('Shown')
    const hidden = await signUp('Hidden')
    const me = await signUp('Me')
    const ev = (await host.agent.post('/api/events').send({ title: 'Block Party 2', date: '2099-01-01', category: 'music', audience: 'public' })).body.event
    await shown.agent.post(`/api/events/${ev.id}/rsvp`).send({ status: 'going', visible: true })
    await hidden.agent.post(`/api/events/${ev.id}/rsvp`).send({ status: 'going', visible: false })
    await me.agent.post(`/api/users/${shown.user.id}/follow`).send({})
    await me.agent.post(`/api/users/${hidden.user.id}/follow`).send({})
    const r = (await me.agent.get('/api/rsvps')).body
    expect(r.friends[ev.id].map((u) => u.id)).toEqual([shown.user.id])
  })

  it('gives badges for many people in one request', async () => {
    const a = await signUp('Badge A')
    const b = await signUp('Badge B')
    const r = await a.agent.get(`/api/badges?ids=${a.user.id},${b.user.id},nobody`)
    expect(r.status).toBe(200)
    expect(Object.keys(r.body.badges).sort()).toEqual([a.user.id, b.user.id, 'nobody'].sort())
    expect(Array.isArray(r.body.badges[b.user.id])).toBe(true)
    expect(r.body.badges.nobody).toEqual([])
  })

  it('keeps your recently viewed and sparked posts, newest first', async () => {
    const author = await signUp('Writer')
    const me = await signUp('Reader')
    const a = (await author.agent.post('/api/posts').send({ audience: 'public', body: 'first post' })).body.post
    const b = (await author.agent.post('/api/posts').send({ audience: 'public', body: 'second post' })).body.post
    await me.agent.get(`/api/posts/${a.id}`)
    await new Promise((r) => setTimeout(r, 5))
    await me.agent.get(`/api/posts/${b.id}`)
    const viewed = (await me.agent.get('/api/me/posts?kind=viewed')).body.posts
    expect(viewed.map((p) => p.id).slice(0, 2)).toEqual([b.id, a.id])
    await me.agent.post(`/api/posts/${a.id}/spark`).send({ kind: 'spark' })
    const sparked = (await me.agent.get('/api/me/posts?kind=sparked')).body.posts
    expect(sparked.map((p) => p.id)).toEqual([a.id])
    expect((await author.agent.get('/api/me/posts?kind=viewed')).body.posts.length).toBe(0)
  })

  it('tells you about new takes on posts you took on', async () => {
    const author = await signUp('OP')
    const me = await signUp('Taker')
    const other = await signUp('Other taker')
    const post = (await author.agent.post('/api/posts').send({ audience: 'public', body: 'what do you think?' })).body.post
    await other.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'before you' })
    await me.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'my take' })
    await new Promise((r) => setTimeout(r, 5))
    await other.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'replying after you' })
    const n = (await me.agent.get('/api/notifications')).body
    expect(n.threads.map((t) => t.text)).toEqual(['replying after you'])
    expect(n.threads[0].postId).toBe(post.id)
  })
})
