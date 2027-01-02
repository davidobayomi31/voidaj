// A community that approves its members is private: what's posted there is for
// its members, everywhere a post can be read (server/post-access.js).
import { describe, it, expect, beforeAll } from 'vitest'
import { signUp, createCommunity, request, app } from './helpers.js'
import q from '../server/db.js'

let owner, member, outsider, admin, guest, community, post
const SECRET = 'Rooftop plans zebrafish'
const TAG = 'zebrafishplans'
const join = async (who, place) => {
  await who.agent.post(`/api/communities/${place.id}/join`)
  await owner.agent.post(`/api/communities/${place.id}/requests/${who.user.id}`).send({ accept: true })
}
const ids = (r) => r.body.posts.map((p) => p.id)

beforeAll(async () => {
  [owner, member, outsider, admin] = [await signUp('Private Owner'), await signUp('Inside Member'), await signUp('Outside Person'), await signUp('Team Admin')]
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
  guest = { agent: request(app) }
  community = await createCommunity(owner.agent)
  expect((await owner.agent.patch(`/api/communities/${community.id}/settings`).send({ needsApproval: true })).status).toBe(200)
  await join(member, community)
  // Before the post, so the bell is there to ring for it.
  await outsider.agent.post(`/api/users/${member.user.id}/bell`).send({})
  await outsider.agent.post(`/api/users/${member.user.id}/follow`)
  const made = await member.agent.post('/api/posts').send({ communityId: community.id, body: `${SECRET} #${TAG}`, poll: ['Friday', 'Saturday'] })
  expect(made.status, JSON.stringify(made.body)).toBe(200)
  post = made.body.post
})

describe('someone who is not a member', () => {
  const outside = () => [['signed out', guest], ['signed in', outsider]]

  it('sees no posts in any list, and cannot open one', async () => {
    for (const [who, person] of outside()) {
      const get = (url) => person.agent.get(url)
      expect(ids(await get(`/api/posts?community=${community.id}`)), who).toEqual([])
      expect(ids(await get('/api/posts')), who).not.toContain(post.id)
      expect(ids(await get(`/api/posts?author=${member.user.id}`)), who).not.toContain(post.id)
      expect(ids(await get('/api/feed')), who).not.toContain(post.id)
      expect(ids(await get(`/api/tags/${TAG}`)), who).not.toContain(post.id)
      expect((await get(`/api/posts/${post.id}`)).status, who).toBe(404)
      expect(JSON.stringify((await get(`/api/users/${member.user.id}`)).body), who).not.toContain('zebrafish')
      expect((await get(`/api/hashtags?q=${TAG}`)).body.tags, who).toEqual([])
    }
    expect(ids(await outsider.agent.get('/api/feed?tab=following'))).not.toContain(post.id)
    expect(JSON.stringify((await outsider.agent.get('/api/notifications')).body)).not.toContain('zebrafish')
  })

  it('gets nothing from its link', async () => {
    const preview = await request(app).get(`/api/link-preview?path=/post/${post.id}`)
    expect(preview.body.preview).toBeNull()
    expect((await request(app).get(`/api/og?path=/post/${post.id}`)).text).not.toContain('zebrafish')
  })

  it('cannot spark, loom, vote on or leave a take on it', async () => {
    expect((await outsider.agent.post(`/api/posts/${post.id}/spark`).send({ kind: 'spark' })).status).toBe(404)
    expect((await outsider.agent.post(`/api/posts/${post.id}/loom`).send({ to: 'public' })).status).toBe(404)
    expect((await outsider.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'Let me in' })).status).toBe(404)
    expect((await outsider.agent.post(`/api/posts/${post.id}/poll`).send({ choice: 0 })).status).toBe(404)
  })

  it('still waits outside after only asking to join', async () => {
    const asker = await signUp('Still Waiting')
    await asker.agent.post(`/api/communities/${community.id}/join`)
    expect((await asker.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
  })
})

describe('the people it is for', () => {
  it('members, the owner and the VOIDAJ team read it as before', async () => {
    for (const person of [member, owner, admin]) {
      expect((await person.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
      expect(ids(await person.agent.get(`/api/posts?community=${community.id}`))).toContain(post.id)
    }
    expect((await owner.agent.get(`/api/hashtags?q=${TAG}`)).body.tags).toEqual([])
  })

  it('a loom of it keeps its words from people outside', async () => {
    const loomed = await member.agent.post(`/api/posts/${post.id}/loom`).send({ to: 'public' })
    expect(loomed.status).toBe(200)
    const id = loomed.body.post.id
    for (const person of [guest, outsider]) {
      const seen = await person.agent.get(`/api/posts/${id}`)
      expect(seen.status).toBe(200)
      expect(JSON.stringify(seen.body)).not.toContain('zebrafish')
    }
    expect((await request(app).get(`/api/og?path=/post/${id}`)).text).not.toContain('zebrafish')
    expect(JSON.stringify((await request(app).get(`/api/link-preview?path=/post/${id}`)).body)).not.toContain('zebrafish')
  })

  it('someone who leaves loses the others’ posts and keeps their own', async () => {
    const leaver = await signUp('Passing Through')
    await join(leaver, community)
    const own = (await leaver.agent.post('/api/posts').send({ communityId: community.id, body: 'My own hello' })).body.post
    expect((await leaver.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    await leaver.agent.post(`/api/communities/${community.id}/leave`)
    expect((await leaver.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
    expect(JSON.stringify((await leaver.agent.get('/api/me/posts')).body)).not.toContain('zebrafish')
    expect((await leaver.agent.get(`/api/posts/${own.id}`)).status).toBe(200)
  })
})

describe('a public community', () => {
  it('is open to anyone, and so is one switched from private', async () => {
    const open = await createCommunity(owner.agent)
    const made = (await owner.agent.post('/api/posts').send({ communityId: open.id, body: 'Everyone welcome' })).body.post
    expect((await request(app).get(`/api/posts/${made.id}`)).status).toBe(200)
    await owner.agent.patch(`/api/communities/${community.id}/settings`).send({ needsApproval: false })
    expect((await request(app).get(`/api/posts/${post.id}`)).status).toBe(200)
    expect((await request(app).get(`/api/hashtags?q=${TAG}`)).body.tags.map((t) => t.tag)).toEqual([TAG])
  })
})
