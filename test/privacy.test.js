// Who can see and reach someone (Nuel, Dec 25; server/privacy.js).
import { beforeEach, describe, expect, it } from 'vitest'
import { app, request, signUp, createCommunity, createPost } from './helpers.js'
import q from '../server/db.js'

let owner, friend, other
const anon = () => request(app)
const set = (settings, who = owner) => who.agent.patch('/api/auth/me').send({ settings })
const post = async (who, body, audience = 'public') => (await who.agent.post('/api/posts').send({ body, audience })).body.post
const get = async (who, path) => (await (who?.agent || anon()).get(path))
const view = async (who) => (await get(who, `/api/users/${owner.user.id}`)).body.user
beforeEach(async () => {
  owner = await signUp('Olu Owner'); friend = await signUp('Fola Friend'); other = await signUp('Ola Other')
  await owner.agent.patch('/api/auth/me').send({ bio: 'My private bio', city: 'Lagos', title: 'Baker' })
  await owner.agent.post(`/api/users/${friend.user.id}/connect`) // Olu picked Fola
  await other.agent.post(`/api/users/${owner.user.id}/connect`)  // Ola only picked Olu
})

describe('profile visibility', () => {
  it('is open until someone changes it, and only takes known choices', async () => {
    expect(owner.user.settings.who.profile).toBe('everyone')
    expect((await view(null)).bio).toBe('My private bio')
    const s = (await set({ who: { profile: 'nobody', tags: 'x', evil: 'everyone' }, show: { online: 'no', evil: true } })).body.user.settings
    expect([s.who.profile, s.who.tags, s.who.evil, s.show.online, s.show.evil]).toEqual(['everyone', 'everyone', undefined, true, undefined])
  })
  it('connections only: connecting to someone does not let you in', async () => {
    const p = await post(owner, 'A quiet post')
    const c = await createCommunity(owner.agent)
    const inside = await createPost(owner.agent, c.id, 'Community post')
    await set({ who: { profile: 'connections' } })
    for (const who of [other, null]) {
      const u = await view(who)
      expect([u.name, u.locked, u.bio, u.city, u.communities, u.stats.posts]).toEqual(['Olu Owner', 'connections', '', null, [], 0])
      expect(JSON.stringify(u)).not.toContain('private bio')
      expect((await get(who, `/api/posts/${p.id}`)).status).toBe(404)
      expect((await get(who, `/api/posts?author=${owner.user.id}`)).body.posts.map((x) => x.id)).not.toContain(p.id)
      expect((await get(who, '/api/feed?limit=60')).body.posts.map((x) => x.id)).not.toContain(p.id)
      expect((await get(who, `/api/users/${owner.user.id}/people?list=connections`)).body.people).toEqual([])
      expect((await get(who, `/api/users/${owner.user.id}/journey`)).status).toBe(403)
      expect((await get(who, `/api/posts/${inside.id}`)).status).toBe(200) // the community's
    }
    expect((await other.agent.post(`/api/posts/${p.id}/comments`).send({ body: 'hi' })).status).toBe(404)
    expect((await view(friend)).bio).toBe('My private bio')
    expect((await get(friend, `/api/posts/${p.id}`)).status).toBe(200)
    expect((await get(friend, '/api/feed?limit=60')).body.posts.map((x) => x.id)).toContain(p.id)
    expect((await get(owner, `/api/posts/${p.id}`)).status).toBe(200)
    expect((await get(owner, '/api/auth/me')).body.user.bio).toBe('My private bio')
    // A list the person shows up in has no more than their name and photo.
    const found = (await get(other, '/api/people/search?q=Olu%20Owner')).body.people.find((x) => x.id === owner.user.id)
    expect(found.bio || '').toBe('')
    await set({ who: { profile: 'everyone' } })
    expect((await get(other, `/api/posts/${p.id}`)).status).toBe(200)
  })
  it('members only: hidden from people who aren’t signed in', async () => {
    const p = await post(owner, 'Members post')
    await set({ who: { profile: 'members' } })
    expect((await view(null)).locked).toBe('members')
    expect((await get(null, `/api/posts/${p.id}`)).status).toBe(404)
    expect((await view(other)).bio).toBe('My private bio')
    expect((await get(other, `/api/posts/${p.id}`)).status).toBe(200)
  })
  it('an earlier loom doesn’t show the original to people who can’t see it', async () => {
    const p = await post(owner, 'Secret original words')
    const l = (await friend.agent.post(`/api/posts/${p.id}/loom`).send({ body: 'Look' })).body.post
    expect(l?.id).toBeTruthy()
    await set({ who: { profile: 'connections' } })
    expect(JSON.stringify((await get(other, `/api/posts/${l.id}`)).body)).not.toContain('Secret original')
    expect((await friend.agent.post(`/api/posts/${p.id}/loom`).send({})).status).toBe(403)
  })
})

describe('what people see', () => {
  it('online, lists, communities, search and suggestions', async () => {
    const c = await createCommunity(owner.agent)
    expect((await view(other)).active).toBe(true)
    await set({ show: { online: false, connections: false, communities: false, search: false, suggested: false } })
    const u = await view(other)
    expect([u.active, u.lastSeenAt, u.communities, u.stats.communities, u.communitiesHidden]).toEqual([false, null, [], 0, true])
    expect(u.activity.some((a) => a.kind === 'community')).toBe(false)
    expect((await get(friend, `/api/users/${owner.user.id}/people?list=followers`)).body.hidden).toBe(true)
    expect((await get(owner, `/api/users/${owner.user.id}/people?list=connections`)).body.people).toHaveLength(1)
    const stranger = await signUp('Stranger')
    const ids = async (who, s) => (await get(who, `/api/people/search?q=${s}`)).body.people.map((x) => x.id)
    expect(await ids(stranger, 'Olu%20Owner')).not.toContain(owner.user.id)
    expect(await ids(stranger, '')).not.toContain(owner.user.id)
    expect(await ids(other, 'Olu%20Owner')).toContain(owner.user.id) // already connected with them
    expect((await get(stranger, `/api/communities/${c.id}/members`)).status).toBe(200)
  })
  it('read receipts are off for both when either turns them off', async () => {
    expect((await owner.agent.post(`/api/messages/${friend.user.id}`).send({ body: 'Hello' })).status).toBe(200)
    const chat = async (who, id) => (await get(who, `/api/messages/${id}`)).body.messages
    expect(await chat(friend, owner.user.id)).toHaveLength(1)
    expect((await chat(owner, friend.user.id))[0].read).toBe(true)
    await set({ show: { receipts: false } }, friend)
    expect((await chat(owner, friend.user.id))[0].read).toBe(false)
    await set({ show: { receipts: true } }, friend); await set({ show: { receipts: false } })
    expect((await chat(owner, friend.user.id))[0].read).toBe(false)
  })
  it('suggestions stop when they’re switched off', async () => {
    await set({ show: { personal: false } })
    expect((await get(owner, '/api/suggestions')).body).toMatchObject({ off: true, people: [] })
  })
  it('local adverts', async () => {
    await q.run("INSERT INTO ads (id, business_name, tagline, city, reach, owner_id, active, status, created_at) VALUES (?, 'Local Shop', 'Hi', 'Lagos', 'city', ?, 1, 'live', ?)", `ad-${owner.user.id}`, owner.user.id, Date.now())
    const has = async () => (await get(owner, '/api/ads')).body.ads.some((a) => a.id === `ad-${owner.user.id}`)
    expect(await has()).toBe(true)
    await set({ show: { localAds: false } })
    expect(await has()).toBe(false)
  })
})

describe('who can reach you', () => {
  it('takes, looms, tags, connecting and invitations', async () => {
    const p = await post(owner, 'Come and see')
    const handle = owner.user.handle
    await set({ who: { takes: 'connections', looms: 'connections', tags: 'connections', connect: 'connections', invites: 'connections' } })
    const tries = (who) => [
      () => who.agent.post(`/api/posts/${p.id}/comments`).send({ body: `Nice ${who.user.id}` }),
      () => who.agent.post(`/api/posts/${p.id}/loom`).send({ body: 'See' }),
      () => who.agent.post('/api/posts').send({ body: `With ${handle} ${who.user.id}`, audience: 'public' }),
    ]
    for (const t of tries(other)) expect((await t()).status).toBe(403)
    for (const t of tries(friend)) expect((await t()).status).toBe(200)
    expect((await get(other, `/api/posts/${p.id}`)).body.post.takesOff).toBe(true)
    expect((await get(friend, `/api/posts/${p.id}`)).body.post.takesOff).toBe(false)
    const s = await signUp('New Person')
    expect((await s.agent.post(`/api/users/${owner.user.id}/connect`)).status).toBe(403)
    // Taking back a connection always works.
    const undo = await other.agent.post(`/api/users/${owner.user.id}/connect`)
    expect([undo.status, undo.body.user.connections]).toEqual([200, []])
    const names = async (who) => (await get(who, `/api/handles?q=${handle.slice(1)}`)).body.users.map((u) => u.id)
    expect(await names(other)).not.toContain(owner.user.id)
    expect(await names(friend)).toContain(owner.user.id)
    const mine = await post(other, 'Plain words')
    expect((await other.agent.patch(`/api/posts/${mine.id}`).send({ body: `Now ${handle}` })).status).toBe(403)
  })
})

describe('mute and restrict', () => {
  it('muted: out of the feed and notifications, and they aren’t told', async () => {
    await owner.agent.post(`/api/users/${other.user.id}/follow`)
    const p = await post(other, 'Loud post')
    const mine = await post(owner, 'My own post')
    await other.agent.post(`/api/posts/${mine.id}/comments`).send({ body: 'Me again' })
    const feed = async () => (await get(owner, '/api/feed?limit=60')).body.posts.map((x) => x.id)
    const bell = async () => JSON.stringify((await get(owner, '/api/notifications')).body)
    expect(await feed()).toContain(p.id); expect(await bell()).toContain('Me again')
    expect((await owner.agent.put(`/api/users/${other.user.id}/mute`).send({ kind: 'mute' })).body.kind).toBe('mute')
    expect(await feed()).not.toContain(p.id); expect(await bell()).not.toContain('Me again')
    expect((await get(owner, `/api/users/${other.user.id}`)).body.user.muted).toBe('mute')
    expect((await get(other, `/api/users/${owner.user.id}`)).body.user.muted).toBe(null)
    expect((await get(owner, `/api/posts?author=${other.user.id}`)).body.posts.map((x) => x.id)).toContain(p.id)
    expect((await get(owner, '/api/me/mutes')).body.people).toMatchObject([{ id: other.user.id, kind: 'mute' }])
    await owner.agent.put(`/api/users/${other.user.id}/mute`).send({ kind: null })
    expect(await feed()).toContain(p.id)
    expect((await owner.agent.put(`/api/users/${other.user.id}/mute`).send({ kind: 'x' })).status).toBe(400)
    expect((await owner.agent.put(`/api/users/${owner.user.id}/mute`).send({ kind: 'mute' })).status).toBe(400)
  })
  it('restricted: only the two of them see that person’s takes', async () => {
    const mine = await post(owner, 'Talk to me')
    await other.agent.post(`/api/posts/${mine.id}/comments`).send({ body: 'Rude words' })
    await owner.agent.put(`/api/users/${other.user.id}/mute`).send({ kind: 'restrict' })
    const sees = async (who) => { const b = (await get(who, `/api/posts/${mine.id}`)).body; return [b.comments.length, Number(b.post.commentCount)] }
    expect(await sees(owner)).toEqual([1, 1]); expect(await sees(other)).toEqual([1, 1])
    expect(await sees(friend)).toEqual([0, 0]); expect(await sees(null)).toEqual([0, 0])
  })
})
