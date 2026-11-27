import { describe, it, expect } from 'vitest'
import { app, request, signUp } from './helpers.js'

// A 1x1 PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('photo uploads without Supabase (Nov 27)', () => {
  it('stores the photo in the database, serves it, and the profile accepts the link', async () => {
    const { agent } = await signUp('Photo Uploader')
    const up = await agent.post('/api/uploads').send({ image: PNG, kind: 'avatar' })
    expect(up.status).toBe(200)
    expect(up.body.url).toMatch(/^\/api\/images\/[0-9a-f-]{36}\.png$/)

    const img = await request(app).get(up.body.url)
    expect(img.status).toBe(200)
    expect(img.headers['content-type']).toBe('image/png')

    const me = await agent.patch('/api/auth/me').send({ photo: up.body.url })
    expect(me.status).toBe(200)
    expect(me.body.user.photo).toBe(up.body.url)
  })
  it('refuses something that isn’t a photo, and 404s an unknown one', async () => {
    const { agent } = await signUp('Photo Refuser')
    expect((await agent.post('/api/uploads').send({ image: 'data:text/plain;base64,aGk=', kind: 'avatar' })).status).toBe(400)
    expect((await request(app).get('/api/images/00000000-0000-0000-0000-000000000000.png')).status).toBe(404)
  })
})

describe('activity is private unless shared (Nov 27)', () => {
  it('hides someone’s activity from others until they switch it on', async () => {
    const a = await signUp('Activity Owner')
    const b = await signUp('Activity Viewer')
    let res = await b.agent.get(`/api/users/${a.user.id}`)
    expect(res.body.user.activityHidden).toBe(true)
    expect(res.body.user.activity).toEqual([])
    expect((await a.agent.get(`/api/users/${a.user.id}`)).body.user.activityHidden).toBe(false)
    await a.agent.patch('/api/auth/me').send({ settings: { activityPublic: true } })
    res = await b.agent.get(`/api/users/${a.user.id}`)
    expect(res.body.user.activityHidden).toBe(false)
  })
})

describe('blocking (Nov 27)', () => {
  it('stops follows, hides them from search, and shows in the chat', async () => {
    const a = await signUp('Blocker Person')
    const b = await signUp('Blocked Person')
    await b.agent.post(`/api/messages/${a.user.id}`).send({ body: 'hello' })
    expect((await a.agent.post(`/api/users/${b.user.id}/block`)).body.blocked).toBe(true)

    expect((await b.agent.post(`/api/users/${a.user.id}/follow`)).status).toBe(403)
    const found = await a.agent.get('/api/people/search').query({ q: 'Blocked Person' })
    expect(found.body.people.some((p) => p.id === b.user.id)).toBe(false)

    const convo = await a.agent.get(`/api/messages/${b.user.id}`)
    expect(convo.body.blocked).toBe(true)
    const theirs = await b.agent.get(`/api/messages/${a.user.id}`)
    expect(theirs.body.blockedYou).toBe(true)
    const list = await a.agent.get('/api/messages')
    expect(list.body.conversations.find((c) => c.other.id === b.user.id)?.blocked).toBe(true)

    // Unblocking puts things back.
    expect((await a.agent.post(`/api/users/${b.user.id}/block`)).body.blocked).toBe(false)
    expect((await b.agent.post(`/api/users/${a.user.id}/follow`)).status).toBe(200)
  })
})

describe('admin removes an account (Nov 27)', () => {
  it('only admins can, and the account and its posts go', async () => {
    const { default: q } = await import('../server/db.js')
    const admin = await signUp('Admin Remover')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
    const spam = await signUp('Spam Account')
    const other = await signUp('Not An Admin')
    expect((await other.agent.delete(`/api/admin/users/${spam.user.id}`)).status).toBe(403)
    expect((await admin.agent.delete(`/api/admin/users/${admin.user.id}`)).status).toBe(400)
    expect((await admin.agent.delete(`/api/admin/users/${spam.user.id}`)).status).toBe(200)
    expect((await other.agent.get(`/api/users/${spam.user.id}`)).status).toBe(404)
    const list = await admin.agent.get('/api/admin/users')
    expect(list.body.users.some((u) => u.id === spam.user.id)).toBe(false)
  })
})
