// Paused accounts, what the Home feed shows, stashed things that have gone,
// and what a profile, search or upload will take.
import crypto from 'crypto'
import { describe, expect, it, vi } from 'vitest'
import { app, createCommunity, createPost, request, signUp } from './helpers.js'
import q, { pool } from '../server/db.js'
import * as guard from '../server/guard.js'
import { startUpload } from '../server/storage.js'

const id = (prefix) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`
const pause = (who, until = null) => q.run('UPDATE users SET suspended_at = ?, suspended_until = ? WHERE id = ?', Date.now(), until, who.user.id)
const feed = async (who, tab) => (await who.agent.get(`/api/feed?tab=${tab}&limit=60`)).body.posts.map((p) => p.body)
const write = async (who, body, audience) => {
  const res = await who.agent.post('/api/posts').send({ body, audience })
  expect(res.status).toBe(200)
  return res.body.post
}

describe('an account that’s paused', () => {
  it('can’t be followed, connected with or messaged until it’s back', async () => {
    const away = await signUp('Paused Person')
    const me = await signUp('Reacher')
    await pause(away)
    const follow = await me.agent.post(`/api/users/${away.user.id}/follow`)
    expect(follow.status).toBe(404)
    expect(follow.body.error).toContain('isn’t available')
    expect((await me.agent.post(`/api/users/${away.user.id}/connect`)).status).toBeGreaterThanOrEqual(400)
    expect((await me.agent.post(`/api/messages/${away.user.id}`).send({ body: 'Hello?' })).status).toBe(404)
    expect(await q.get('SELECT 1 FROM follows WHERE follower_id = ?', me.user.id)).toBeUndefined()
    expect(await q.get('SELECT 1 FROM dm_messages WHERE from_id = ?', me.user.id)).toBeUndefined()

    // A suspension that has run out counts as back.
    await pause(away, Date.now() - 1000)
    expect((await me.agent.post(`/api/users/${away.user.id}/follow`)).status).toBe(200)
  })

  it('can still be unfollowed', async () => {
    const away = await signUp('Followed Then Paused')
    const me = await signUp('Unfollower')
    expect((await me.agent.post(`/api/users/${away.user.id}/follow`)).status).toBe(200)
    await pause(away)
    expect((await me.agent.post(`/api/users/${away.user.id}/follow`)).status).toBe(200)
    expect(await q.get('SELECT 1 FROM follows WHERE follower_id = ?', me.user.id)).toBeUndefined()
  })
})

describe('the Home feed', () => {
  it('shows a followers-only post to its author and followers, and nobody else', async () => {
    const author = await signUp('Quiet Author')
    const fan = await signUp('Fan')
    const stranger = await signUp('Stranger')
    await fan.agent.post(`/api/users/${author.user.id}/follow`)
    await write(author, 'Only for my followers', 'followers')
    for (const tab of ['foryou', 'following']) {
      expect(await feed(author, tab)).toContain('Only for my followers')
      expect(await feed(fan, tab)).toContain('Only for my followers')
      expect(await feed(stranger, tab)).not.toContain('Only for my followers')
    }
    const guest = (await request(app).get('/api/feed?limit=60')).body.posts.map((p) => p.body)
    expect(guest).not.toContain('Only for my followers')
  })

  it('keeps your city’s posts on Nearby however much is posted elsewhere', async () => {
    const local = await signUp('Local')
    const busy = await signUp('Busy Elsewhere')
    await q.run("UPDATE users SET city = 'Enugu' WHERE id = ?", local.user.id)
    await write(local, 'Water is back on our street', 'city')
    const later = Date.now() + 1000
    for (let i = 0; i < 31; i++) {
      await q.run("INSERT INTO posts (id, author_id, title, body, media, audience, created_at) VALUES (?, ?, '', ?, '[]', 'public', ?)", id('p'), busy.user.id, `Elsewhere ${i}`, later + i)
    }
    const nearby = await feed(local, 'nearby')
    expect(nearby).toContain('Water is back on our street')
    expect(nearby.some((b) => b.startsWith('Elsewhere'))).toBe(false)
  })

  it('drops a deleted post’s words from the loom made of it', async () => {
    const author = await signUp('Regretful')
    const sharer = await signUp('Loomer')
    const community = await createCommunity(author.agent)
    await sharer.agent.post(`/api/communities/${community.id}/join`)
    const post = await createPost(author.agent, community.id, 'Zebra crossing secret')
    const loom = await sharer.agent.post(`/api/posts/${post.id}/loom`).send({ to: 'community', communityId: community.id })
    expect(loom.status).toBe(200)
    expect((await author.agent.delete(`/api/posts/${post.id}`)).status).toBe(200)
    for (const url of [`/api/posts/${loom.body.post.id}`, '/api/feed', '/api/posts', `/api/users/${sharer.user.id}`]) {
      expect(JSON.stringify((await sharer.agent.get(url)).body), url).not.toContain('Zebra crossing')
    }
  })
})

describe('stashed things', () => {
  it('only come back for what can still be opened, under today’s name', async () => {
    const owner = await signUp('Stash Owner')
    const me = await signUp('Stasher')
    const community = await createCommunity(owner.agent, id('Gardeners'))
    const closed = await createCommunity(owner.agent, id('Closed'))
    await q.run('UPDATE communities SET suspended_at = ? WHERE id = ?', Date.now(), closed.id)
    const job = (status) => {
      const jobId = id('job')
      return q.run("INSERT INTO jobs (id, poster_id, title, category, status, created_at) VALUES (?, ?, ?, 'other', ?, ?)", jobId, owner.user.id, `Job ${status}`, status, Date.now()).then(() => jobId)
    }
    const [open, removed] = [await job('open'), await job('removed')]
    const keys = [`community:${community.id}`, `community:${closed.id}`, `job:${open}`, `job:${removed}`, `person:${owner.user.id}`]
    const ask = async () => (await me.agent.get(`/api/stash/items?keys=${keys.join(',')}`)).body.items.map((x) => `${x.kind}:${x.id}`).sort()
    expect(await ask()).toEqual([`community:${community.id}`, `job:${open}`, `person:${owner.user.id}`].sort())
    // A block takes the person and their listing away, not the community.
    await owner.agent.post(`/api/users/${me.user.id}/block`)
    expect(await ask()).toEqual([`community:${community.id}`])
  })

  it('covers events, businesses and their listings', async () => {
    const owner = await signUp('Shop Owner')
    const me = await signUp('Window Shopper')
    const [biz, listing, event] = [id('biz'), id('lst'), id('ev')]
    await q.run("INSERT INTO businesses (id, owner_id, name, category, created_at) VALUES (?, ?, 'Corner Shop', 'other', ?)", biz, owner.user.id, Date.now())
    await q.run("INSERT INTO business_listings (id, business_id, kind, title, created_at) VALUES (?, ?, 'product', 'Palm oil', ?)", listing, biz, Date.now())
    await q.run("INSERT INTO events (id, creator_id, title, date, created_at) VALUES (?, ?, 'Street party', '2030-01-01', ?)", event, owner.user.id, Date.now())
    const ask = async () => (await me.agent.get(`/api/stash/items?keys=business:${biz},business:${listing},event:${event}`)).body.items.map((x) => x.title).sort()
    expect(await ask()).toEqual(['Corner Shop', 'Palm oil', 'Street party'])
    await pause(owner)
    await q.run('UPDATE events SET removed_at = ? WHERE id = ?', Date.now(), event)
    expect(await ask()).toEqual([])
  })
})

describe('what a profile will take', () => {
  it('refuses words that aren’t words and keeps lists short', async () => {
    const me = await signUp('Tidy Profile')
    for (const body of [{ worksAt: { $gt: '' } }, { bio: ['a'] }, { name: 12 }]) {
      expect((await me.agent.patch('/api/auth/me').send(body)).status, JSON.stringify(body)).toBe(400)
    }
    const skills = [{ a: 1 }, 'x'.repeat(500), ...Array.from({ length: 80 }, (_, i) => `Skill ${i}`)]
    expect((await me.agent.patch('/api/auth/me').send({ skills })).status).toBe(200)
    const saved = (await me.agent.get('/api/auth/me')).body.user.skills
    expect(saved).toHaveLength(50)
    expect(saved[0]).toBe('x'.repeat(80))
    expect(saved.every((s) => typeof s === 'string')).toBe(true)
  })
})

describe('searching businesses', () => {
  it('finds a business by what it lists', async () => {
    const owner = await signUp('Baker')
    const made = await owner.agent.post('/api/businesses').send({ name: 'Mama Nkechi', category: 'other', description: 'Open daily' })
    expect(made.status).toBe(200)
    const listed = await owner.agent.post(`/api/businesses/${made.body.business.id}/listings`).send({ title: 'Coconut chinchin', kind: 'product' })
    expect(listed.status).toBe(200)
    const found = (await owner.agent.get('/api/businesses?q=chinchin')).body.businesses
    expect(found.map((b) => b.name)).toContain('Mama Nkechi')
    expect(found.find((b) => b.name === 'Mama Nkechi').offers).toContain('Coconut chinchin')
  })
})

describe('uploads', () => {
  it('stop one account after a great many in an hour', async () => {
    const me = await signUp('Uploader')
    const key = `upload:${me.user.id}`
    const limits = process.env.RATE_LIMITS
    process.env.RATE_LIMITS = 'on'
    try {
      const send = () => me.agent.post('/api/media/uploads').send({ type: 'image/png', size: 100, for: 'post' })
      expect((await send()).status).toBe(200)
      for (let i = 0; i < 199; i++) await guard.record(key)
      expect((await send()).status).toBe(429)
    } finally { process.env.RATE_LIMITS = limits }
  })

  it('sign the size into a direct upload link', async () => {
    const env = { R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', R2_PUBLIC_URL: 'https://files.example.com' }
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
    try {
      const { uploadUrl } = await startUpload({ type: 'image/png', size: 1234, folder: 'posts', ownerId: 'u' })
      expect(new URL(uploadUrl).searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host')
    } finally { vi.unstubAllEnvs() }
  })
})

describe('a new version of the database', () => {
  it('doesn’t redo the one-off changes to roles and sparks', async () => {
    const owner = await signUp('Founder')
    const mod = await signUp('Newer Moderator')
    const community = await createCommunity(owner.agent)
    await mod.agent.post(`/api/communities/${community.id}/join`)
    await q.run("UPDATE memberships SET role = 'moderator' WHERE user_id = ? AND community_id = ?", mod.user.id, community.id)
    const post = await createPost(owner.agent, community.id, 'Vote on this')
    await q.run("INSERT INTO votes (user_id, target_type, target_id, value) VALUES (?, 'post', ?, 1)", mod.user.id, post.id)
    await pool.query("UPDATE schema_meta SET version = 'older'")
    vi.resetModules()
    const again = await import('../server/db.js')
    await again.init()
    await again.pool.end()
    expect((await q.get('SELECT role FROM memberships WHERE user_id = ? AND community_id = ?', mod.user.id, community.id)).role).toBe('moderator')
    expect(await q.get('SELECT 1 FROM post_sparks WHERE user_id = ?', mod.user.id)).toBeUndefined()
  })
})
