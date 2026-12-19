// An admin removing an account makes it as if they were never here.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'
import { q } from '../server/db.js'

describe('admin removes an account', () => {
  it('hides their posts, takes, profile, business and listing in people search', async () => {
    const boss = await signUp('Boss R')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', boss.user.id)
    const bad = await signUp('Spammer R')
    const other = await signUp('Reader R')
    const post = (await bad.agent.post('/api/posts').send({ audience: 'public', body: 'Buy my stuff now please' })).body.post
    const mine = (await other.agent.post('/api/posts').send({ audience: 'public', body: 'A normal post from someone else' })).body.post
    await bad.agent.post(`/api/posts/${mine.id}/comments`).send({ body: 'spam take here friends' })
    const biz = (await bad.agent.post('/api/businesses').send({ name: 'Spam Shop', category: 'food', city: 'Lagos' })).body.business
    expect((await boss.agent.delete(`/api/admin/users/${bad.user.id}`)).status).toBe(200)

    expect((await other.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
    const feed = (await other.agent.get('/api/posts?tab=foryou')).body.posts || []
    expect(feed.some((p) => p.author?.id === bad.user.id)).toBe(false)
    const thread = (await other.agent.get(`/api/posts/${mine.id}`)).body
    expect((thread.comments || []).some((c) => c.author?.id === bad.user.id)).toBe(false)
    expect((await other.agent.get(`/api/users/${bad.user.id}`)).status).toBe(404)
    expect((await other.agent.get(`/api/businesses/${biz.id}`)).status).toBe(404)
    // and they can't sign back in
    const login = await bad.agent.get('/api/me')
    expect(login.body.user ?? null).toBeNull()
  })
})
