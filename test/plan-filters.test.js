// The paid search and notification filters (Nuel's plan tools, Dec 27).
import { describe, expect, it } from 'vitest'
import crypto from 'crypto'
import q from '../server/db.js'
import { signUp, createCommunity, createPost } from './helpers.js'

const onPlan = (m) => q.run("UPDATE users SET plan = 'pro', plan_until = ? WHERE id = ?", Date.now() + 86400000, m.user.id)
const set = (m, noticeFilter) => m.agent.patch('/api/auth/me').send({ settings: { noticeFilter } })
const notes = async (m) => (await m.agent.get('/api/notifications')).body
const bell = async (m) => (await m.agent.get('/api/notifications/count')).body.count

describe('finding people by city and checked ID', () => {
  it('needs a plan, combines with words, and never finds someone by a hidden city', async () => {
    const me = await signUp(); const tag = `Zed${crypto.randomUUID().slice(0, 6)}`
    const [a, b, c] = await Promise.all(['Near', 'Far', 'Hidden'].map((n) => signUp(`${tag} ${n}`)))
    await a.agent.patch('/api/auth/me').send({ city: 'Lagos' })
    await b.agent.patch('/api/auth/me').send({ city: 'Abuja' })
    await c.agent.patch('/api/auth/me').send({ city: 'Lagos', privacy: 'hidden' })
    await q.run('UPDATE users SET id_verified = 1 WHERE id = ?', b.user.id)
    const find = (query) => me.agent.get(`/api/people/search?${query}`)
    expect((await find('city=Lagos')).body.code).toBe('plan_limit')
    expect((await find(`q=${tag}`)).body.people).toHaveLength(3)
    await onPlan(me)
    const names = async (query) => (await find(query)).body.people.map((p) => p.name.split(' ')[1])
    expect(await names(`q=${tag}&city=lagos`)).toEqual(['Near'])
    expect(await names(`q=${tag}&checked=1`)).toEqual(['Far'])
    expect(await names(`q=${tag}&checked=1&city=Lagos`)).toEqual([])
    expect(await names('city=Lagos')).toContain('Near')
  })
})

describe('notification filters', () => {
  it('leave out kinds, strangers and quiet communities, on the page and the bell', async () => {
    const [me, friend, stranger] = await Promise.all([signUp('Me'), signUp('Friend'), signUp('Stranger')])
    await onPlan(me)
    const c = await createCommunity(me.agent)
    for (const p of [friend, stranger]) { await p.agent.post(`/api/communities/${c.id}/join`); await p.agent.post(`/api/users/${me.user.id}/follow`) }
    await me.agent.post(`/api/users/${friend.user.id}/follow`)
    const mine = await createPost(me.agent, c.id)
    await friend.agent.post(`/api/posts/${mine.id}/comments`).send({ body: 'Lovely' })
    await stranger.agent.post(`/api/posts/${mine.id}/comments`).send({ body: 'Hello' })
    await createPost(friend.agent, c.id, 'From a friend')
    const before = await notes(me)
    expect([before.comments, before.followers, before.communityPosts].map((x) => x.length)).toEqual([2, 2, 1])
    const all = await bell(me)

    await set(me, { off: ['followers', 'made-up'], from: 'following', communities: [] })
    const after = await notes(me)
    expect(after.followers).toEqual([])
    expect(after.comments.map((x) => x.user.name)).toEqual(['Friend'])
    expect(after.communityPosts).toHaveLength(1)
    expect(await bell(me)).toBe(all - 3)

    await set(me, { off: [], from: 'everyone', communities: [c.id] })
    expect((await notes(me)).communityPosts).toEqual([])
    expect((await notes(me)).followers).toHaveLength(2)

    await set(me, { off: [], from: 'checked', communities: [] })
    expect((await notes(me)).comments).toEqual([])

    // Back to everything when the plan ends; the choices are kept.
    await q.run('UPDATE users SET plan_until = 1 WHERE id = ?', me.user.id)
    expect((await notes(me)).comments).toHaveLength(2)
    expect((await me.agent.get('/api/auth/me')).body.user.settings.noticeFilter.from).toBe('checked')
  })

  it('never leave out people asking to join your community, and bad choices are dropped', async () => {
    const [me, asker] = await Promise.all([signUp(), signUp()])
    await onPlan(me)
    const c = await createCommunity(me.agent)
    await q.run('INSERT INTO join_requests (community_id, user_id, created_at) VALUES (?, ?, ?)', c.id, asker.user.id, Date.now())
    const saved = (await set(me, { off: ['joinRequests', 'sparks', 5], from: 'nobody', communities: 'all' })).body.user.settings.noticeFilter
    expect(saved).toEqual({ off: ['sparks'], from: 'everyone', communities: [] })
    await set(me, { off: ['sparks', 'comments', 'looms', 'threads', 'followers', 'connections', 'communityPosts'], from: 'checked', communities: [] })
    expect((await notes(me)).joinRequests).toHaveLength(1)
  })

  it('switching communities off in Settings quiets the bell for everyone', async () => {
    const [me, other] = await Promise.all([signUp(), signUp()])
    const c = await createCommunity(me.agent)
    await other.agent.post(`/api/communities/${c.id}/join`)
    await createPost(other.agent, c.id)
    expect((await notes(me)).communityPosts).toHaveLength(1)
    await me.agent.patch('/api/auth/me').send({ settings: { notify: { community: false } } })
    expect((await notes(me)).communityPosts).toEqual([])
  })
})
