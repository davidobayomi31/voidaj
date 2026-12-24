// Chat info: what's been shared in a conversation (Nuel, Dec 23), and who
// may see it.
import { describe, expect, it } from 'vitest'
import { request, app, signUp } from './helpers.js'
import q from '../server/db.js'

const addDm = (id, from, to, body, media, at, expires = null) => q.run(
  'INSERT INTO dm_messages (id, from_id, to_id, body, media, context, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  `${id}-${from}`, from, to, body, JSON.stringify(media), '', at, expires)

describe('chat info', () => {
  it('lists photos, videos, voice notes and links from this chat only, newest first', async () => {
    const [a, b, c] = [await signUp('Info A'), await signUp('Info B'), await signUp('Info C')]
    const t = Date.now()
    await addDm('i1', a.user.id, b.user.id, 'see https://example.com/one. ok', [{ kind: 'image', src: '/api/media/1.jpg' }], t - 3000)
    await addDm('i2', b.user.id, a.user.id, 'again https://example.com/one', [{ kind: 'video', src: '/api/media/2.mp4', poster: '/api/media/2.jpg' }, { kind: 'audio', src: '/api/media/3.webm' }], t - 2000)
    await addDm('i3', a.user.id, b.user.id, 'vanished https://example.com/gone', [{ kind: 'image', src: '/api/media/gone.jpg' }], t - 1000, t - 500)
    await addDm('i4', a.user.id, c.user.id, 'https://example.com/private', [], t)
    const r = (await b.agent.get(`/api/messages/${a.user.id}/shared`)).body
    expect(r.media.map((m) => m.src)).toEqual(['/api/media/2.mp4', '/api/media/1.jpg'])
    expect(r.voice.map((m) => m.src)).toEqual(['/api/media/3.webm'])
    expect(r.links.map((l) => l.url)).toEqual(['https://example.com/one'])
    expect((await c.agent.get(`/api/messages/${b.user.id}/shared`)).body).toEqual({ media: [], voice: [], links: [] })
    expect((await request(app).get(`/api/messages/${a.user.id}/shared`)).status).toBe(401)
  })

  it('keeps a group’s shared things to the people in it', async () => {
    const [a, b] = [await signUp('Group A'), await signUp('Group B')]
    const chat = (await a.agent.post('/api/chats').send({ name: 'Family' })).body.chat
    await a.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'Plan: https://example.com/plan' })
    expect((await a.agent.get(`/api/chats/${chat.id}/shared`)).body.links).toHaveLength(1)
    expect((await b.agent.get(`/api/chats/${chat.id}/shared`)).status).toBe(403)
  })
})
