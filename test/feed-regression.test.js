// Feed regressions (David, Dec 23: the feed and "signed in but can't post"
// have broken more than once). These run on every push with the rest of the
// suite, so a change that breaks Home's feed or the post and status boxes
// turns the Tests check red before it can be merged.
import { describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

describe('posting right after sign-up', () => {
  it('a brand-new account with no city can share a status and a public post', async () => {
    const p = await signUp('Brand New')
    const text = `first status ${stamp()}`
    const st = await p.agent.post('/api/statuses').send({ text, bg: 'violet' })
    expect(st.status).toBe(200)

    const body = `first post ${stamp()}`
    const post = await p.agent.post('/api/posts').send({ audience: 'public', body })
    expect(post.status).toBe(200)

    const mine = (await p.agent.get('/api/statuses')).body.groups.find((g) => g.mine)
    expect(mine?.statuses.map((s) => s.text)).toContain(text)
    expect((await p.agent.get('/api/feed')).body.posts.map((x) => x.id)).toContain(post.body.post.id)
    expect((await request(app).get('/api/feed')).body.posts.map((x) => x.id)).toContain(post.body.post.id)
  })

  it('a signed-in account that signs back in on another device can still post from both', async () => {
    const p = await signUp('Two Devices')
    const phone = request.agent(app)
    expect((await phone.post('/api/auth/login').send({ email: p.email, password: p.password })).status).toBe(200)
    expect((await p.agent.post('/api/statuses').send({ text: `laptop ${stamp()}` })).status).toBe(200)
    expect((await phone.post('/api/statuses').send({ text: `phone ${stamp()}` })).status).toBe(200)
  })

  it('a session ended from another device is refused, and /auth/me says signed out', async () => {
    const p = await signUp('Ended Session')
    const other = request.agent(app)
    await other.post('/api/auth/login').send({ email: p.email, password: p.password })
    expect((await p.agent.post('/api/auth/logout-others')).status).toBe(200)
    expect((await other.post('/api/statuses').send({ text: 'should fail' })).status).toBe(401)
    expect((await other.get('/api/auth/me')).body.user).toBeNull()
  })
})

describe('the feed keeps loading', () => {
  it('gives every post the fields Home draws', async () => {
    const p = await signUp('Shape Check')
    await p.agent.post('/api/posts').send({ audience: 'public', body: `shape ${stamp()}` })
    const res = await request(app).get('/api/feed')
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.posts)).toBe(true)
    expect(res.body.posts.length).toBeGreaterThan(0)
    for (const post of res.body.posts) {
      expect(typeof post.id).toBe('string')
      expect(post.author && typeof post.author.id).toBe('string')
      expect(typeof post.author.name).toBe('string')
      expect(Array.isArray(post.media)).toBe(true)
      expect(Number.isFinite(Number(post.createdAt))).toBe(true)
      expect(typeof post.commentCount).toBe('number')
    }
  })

  it('both tabs answer for a signed-in member with no city and no follows', async () => {
    const p = await signUp('Empty Member')
    for (const tab of ['foryou', 'following']) {
      const res = await p.agent.get(`/api/feed?tab=${tab}`)
      expect(res.status).toBe(200)
      expect(Array.isArray(res.body.posts)).toBe(true)
    }
  })

  it('still loads after an author deletes their account', async () => {
    const p = await signUp('Leaving Soon')
    const post = (await p.agent.post('/api/posts').send({ audience: 'public', body: `bye ${stamp()}` })).body.post
    expect(post?.id).toBeTruthy()
    expect((await p.agent.delete('/api/auth/me').send({ password: p.password })).status).toBe(200)
    for (const agent of [request(app), (await signUp('Reader')).agent]) {
      const res = await agent.get('/api/feed')
      expect(res.status).toBe(200)
      expect(Array.isArray(res.body.posts)).toBe(true)
    }
    expect((await request(app).get('/api/statuses')).status).toBe(200)
  })

  it('still loads when a post spreads one that was later taken down', async () => {
    const author = await signUp('Original Author')
    const looper = await signUp('Looper')
    const original = (await author.agent.post('/api/posts').send({ audience: 'public', body: `original ${stamp()}` })).body.post
    const loom = await looper.agent.post(`/api/posts/${original.id}/loom`).send({ note: 'worth a look' })
    expect(loom.status).toBe(200)
    await author.agent.delete(`/api/posts/${original.id}`)
    const res = await request(app).get('/api/feed')
    expect(res.status).toBe(200)
    expect(res.body.posts.map((x) => x.id)).not.toContain(original.id)
  })

  it('statuses answer for guests and members', async () => {
    expect((await request(app).get('/api/statuses')).status).toBe(200)
    const p = await signUp('Status Reader')
    const res = await p.agent.get('/api/statuses')
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.groups)).toBe(true)
  })
})
