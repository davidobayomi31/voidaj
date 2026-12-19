// Nuel, Dec 5: an owner can delete their community, and can make new
// members wait for approval, then accept or decline them.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'

const make = async (owner, extra = {}) => (await owner.agent.post('/api/communities').send({ name: 'Lekki Runners', ...extra })).body.community

describe('community owner tools', () => {
  it('approval: a join becomes a request, staff accept or decline it', async () => {
    const owner = await signUp('Owner J')
    const a = await signUp('Asker A')
    const b = await signUp('Asker B')
    const c = await make(owner, { needsApproval: true })
    expect(c.needsApproval).toBe(true)
    const r = (await a.agent.post(`/api/communities/${c.id}/join`)).body
    expect(r.requested).toBe(true)
    expect(r.community.joined).toBe(false)
    expect(r.community.requested).toBe(true)
    await b.agent.post(`/api/communities/${c.id}/join`)
    expect((await a.agent.get(`/api/communities/${c.id}/requests`)).status).toBe(403)
    const list = (await owner.agent.get(`/api/communities/${c.id}/requests`)).body.requests
    expect(list.map((x) => x.user.id).sort()).toEqual([a.user.id, b.user.id].sort())
    const n = (await owner.agent.get('/api/notifications')).body.joinRequests
    expect(n.length).toBe(2)
    await owner.agent.post(`/api/communities/${c.id}/requests/${a.user.id}`).send({ accept: true })
    await owner.agent.post(`/api/communities/${c.id}/requests/${b.user.id}`).send({ accept: false })
    expect((await a.agent.get(`/api/communities/${c.id}`)).body.community.joined).toBe(true)
    const bView = (await b.agent.get(`/api/communities/${c.id}`)).body.community
    expect(bView.joined).toBe(false)
    expect(bView.requested).toBe(false)
  })

  it('turning approval off lets the people waiting in', async () => {
    const owner = await signUp('Owner K')
    const a = await signUp('Waiter K')
    const c = await make(owner, { needsApproval: true })
    await a.agent.post(`/api/communities/${c.id}/join`)
    expect((await a.agent.patch(`/api/communities/${c.id}/settings`).send({ needsApproval: false })).status).toBe(403)
    await owner.agent.patch(`/api/communities/${c.id}/settings`).send({ needsApproval: false })
    expect((await a.agent.get(`/api/communities/${c.id}`)).body.community.joined).toBe(true)
  })

  it('only the owner can delete it, and then it is gone', async () => {
    const owner = await signUp('Owner L')
    const member = await signUp('Member L')
    const c = await make(owner)
    await member.agent.post(`/api/communities/${c.id}/join`)
    const post = (await member.agent.post('/api/posts').send({ communityId: c.id, title: 'Hello runners', body: 'First run Saturday' })).body.post
    expect((await member.agent.delete(`/api/communities/${c.id}`)).status).toBe(403)
    expect((await owner.agent.delete(`/api/communities/${c.id}`)).status).toBe(200)
    expect((await member.agent.get(`/api/communities/${c.id}`)).status).toBe(404)
    expect((await member.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
  })
})
