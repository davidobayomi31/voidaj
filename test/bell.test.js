// The profile bell: you hear about an account's new posts without following it.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'

describe('profile bell', () => {
  it('turns on, tells you about new posts, and turns off', async () => {
    const poster = await signUp('Bell Poster')
    const me = await signUp('Bell Fan')
    expect((await me.agent.get(`/api/users/${poster.user.id}/bell`)).body.on).toBe(false)
    expect((await me.agent.post(`/api/users/${poster.user.id}/bell`).send({})).body.on).toBe(true)
    await new Promise((r) => setTimeout(r, 5))
    await poster.agent.post('/api/posts').send({ audience: 'public', body: 'Opening my shop on Friday' })
    const n = (await me.agent.get('/api/notifications')).body
    expect(n.bellPosts.map((b) => b.user.id)).toEqual([poster.user.id])
    expect((await me.agent.post(`/api/users/${poster.user.id}/bell`).send({})).body.on).toBe(false)
    expect((await me.agent.get('/api/notifications')).body.bellPosts).toEqual([])
    expect((await me.agent.post(`/api/users/${me.user.id}/bell`).send({})).status).toBe(400)
  })
})
