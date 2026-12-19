import { describe, it, expect } from 'vitest'
import { app, request, signUp } from './helpers.js'

// Items from Nuel's Dec 5–18 messages found on the second read (Dec 19).
describe('post views (Nuel, Dec 5: "Show amount of views on things")', () => {
  it('counts each member once, whether seen in a feed or opened, and not the author', async () => {
    const author = await signUp('View Author')
    const a = await signUp('Viewer One')
    const b = await signUp('Viewer Two')
    const made = await author.agent.post('/api/posts').send({ title: 'Seen?', body: 'hello', audience: 'public' })
    expect(made.status).toBe(200)
    const id = made.body.post.id
    expect(made.body.post.views).toBe(0)

    await author.agent.post('/api/posts/seen').send({ ids: [id] }) // own post: not counted
    await a.agent.post('/api/posts/seen').send({ ids: [id, id] })
    await a.agent.post('/api/posts/seen').send({ ids: [id] })
    await b.agent.get(`/api/posts/${id}`)
    await b.agent.post('/api/posts/seen').send({ ids: [id, 'no-such-post'] })

    const got = await request(app).get(`/api/posts/${id}`)
    expect(got.body.post.views).toBe(2)
  })

  it('needs a signed-in member', async () => {
    expect((await request(app).post('/api/posts/seen').send({ ids: ['x'] })).status).toBe(401)
  })
})

describe('the bell counts new notifications (Nuel, Dec 5: "Notifications still not showing you got new")', () => {
  it('counts follows and takes since Notifications was last opened', async () => {
    const me = await signUp('Bell Owner')
    const fan = await signUp('Bell Fan')
    expect((await me.agent.get('/api/notifications/count')).body.count).toBe(0)
    await fan.agent.post(`/api/users/${me.user.id}/follow`)
    const post = (await me.agent.post('/api/posts').send({ title: 'Hi', body: 'x', audience: 'public' })).body.post
    await fan.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'Nice one' })
    expect((await me.agent.get('/api/notifications/count')).body.count).toBe(2)
    await me.agent.post('/api/notifications/seen')
    expect((await me.agent.get('/api/notifications/count')).body.count).toBe(0)
  })
})
