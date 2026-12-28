// The community page from Nuel's mock-up: posts without a title, polls, the
// member list and the square picture (server/polls.js, server/index.js).
import { describe, it, expect, beforeAll } from 'vitest'
import { signUp, createCommunity, request, app } from './helpers.js'

let owner, member, outsider, community
const post = (who, body) => who.agent.post('/api/posts').send({ communityId: community.id, ...body })
beforeAll(async () => {
  [owner, member, outsider] = [await signUp('Owner One'), await signUp('Member Two'), await signUp('Outside Three')]
  community = await createCommunity(owner.agent)
  await member.agent.post(`/api/communities/${community.id}/join`)
})

describe('posting in a community', () => {
  it('needs words or a photo, but no title', async () => {
    expect((await post(member, { body: '' })).status).toBe(400)
    const r = await post(member, { body: 'Good morning everyone' })
    expect(r.status).toBe(200)
    expect(r.body.post).toMatchObject({ title: '', body: 'Good morning everyone' })
    expect(r.body.post.poll).toBeUndefined()
  })
})

describe('polls', () => {
  it('want a question and two to four different choices', async () => {
    for (const bad of [{ body: '', poll: ['A', 'B'] }, { body: 'Q1?', poll: ['A'] }, { body: 'Q2?', poll: ['A', 'a '] }, { body: 'Q3?', poll: ['1', '2', '3', '4', '5'] }]) expect((await post(owner, bad)).status).toBe(400)
  })

  it('count one vote each, which can change, and show numbers after voting', async () => {
    const made = (await post(owner, { body: 'Where should we meet?', poll: ['Yaba', ' Lekki ', ''] })).body.post
    expect(made.poll).toEqual({ mine: null, total: 0, options: [{ text: 'Yaba', votes: 0 }, { text: 'Lekki', votes: 0 }] })
    const seen = (await member.agent.get(`/api/posts/${made.id}`)).body.post
    expect(seen.poll.options.map((o) => o.votes)).toEqual([null, null])
    const vote = (who, choice) => who.agent.post(`/api/posts/${made.id}/poll`).send({ choice })
    expect((await vote(member, 0)).body.poll).toMatchObject({ mine: 0, total: 1 })
    expect((await vote(member, 1)).body.poll).toEqual({ mine: 1, total: 1, options: [{ text: 'Yaba', votes: 0 }, { text: 'Lekki', votes: 1 }] })
    expect((await vote(owner, 1)).body.poll.total).toBe(2)
    for (const c of [2, -1, 'x', 0.5]) expect((await vote(member, c)).status).toBe(400)
    expect((await vote(outsider, 0)).status).toBe(403)
    expect((await request(app).post(`/api/posts/${made.id}/poll`).send({ choice: 0 })).status).toBe(401)
  })
})

describe('members and the picture', () => {
  it('lists the people who run it first, and hides members of a closed community from outsiders', async () => {
    const list = async (who) => (await (who ? who.agent : request(app)).get(`/api/communities/${community.id}/members`)).body
    const open = await list(null)
    expect(open.members.map((m) => [m.id, m.role])).toEqual([[owner.user.id, 'owner'], [member.user.id, 'member']])
    expect(JSON.stringify(open)).not.toMatch(/password|email|phone/)
    const { default: q } = await import('../server/db.js')
    await q.run('UPDATE communities SET needs_approval = 1 WHERE id = ?', community.id)
    expect(await list(outsider)).toMatchObject({ limited: true, members: [{ id: owner.user.id }] })
    expect((await list(outsider)).members).toHaveLength(1)
    expect((await list(member)).members).toHaveLength(2)
    await q.run('UPDATE communities SET needs_approval = 0 WHERE id = ?', community.id)
    await member.agent.post(`/api/users/${owner.user.id}/block`)
    expect((await list(member)).members.map((m) => m.id)).toEqual([member.user.id])
    await member.agent.post(`/api/users/${owner.user.id}/block`)
  })

  it('only staff change the square picture', async () => {
    const put = (who, photo) => who.agent.put(`/api/communities/${community.id}/photo`).send({ photo })
    const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    expect((await put(member, px)).status).toBe(403)
    expect((await put(owner, 'javascript:alert(1)')).status).toBe(400)
    const ok = await put(owner, px)
    expect(ok.status, JSON.stringify(ok.body).slice(0, 200)).toBe(200)
    expect((await request(app).get(`/api/communities/${community.id}`)).body.community.photo).toBe(px)
  })
})
