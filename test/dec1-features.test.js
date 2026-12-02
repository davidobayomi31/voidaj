import { describe, it, expect } from 'vitest'
import { app, request, signUp } from './helpers.js'

describe('admin overview (Dec 1)', () => {
  it('only admins get the waiting counts and totals', async () => {
    const { default: q } = await import('../server/db.js')
    const boss = await signUp('Overview Boss')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', boss.user.id)
    const other = await signUp('Overview Member')
    expect((await other.agent.get('/api/admin/overview')).status).toBe(403)
    const res = await boss.agent.get('/api/admin/overview')
    expect(res.status).toBe(200)
    expect(res.body.waiting).toEqual(expect.objectContaining({ ids: expect.any(Number), ads: expect.any(Number), disputes: expect.any(Number) }))
    expect(res.body.content).toEqual(expect.objectContaining({ posts: expect.any(Number), events: expect.any(Number), communities: expect.any(Number) }))
  })
})

describe('signed out after being away (Dec 1)', () => {
  it('ends a session whose owner has not been around for over a week', async () => {
    const { default: q } = await import('../server/db.js')
    const a = await signUp('Away Member')
    expect((await a.agent.get('/api/auth/me')).body.user?.id).toBe(a.user.id)
    await q.run('UPDATE users SET last_seen_at = ? WHERE id = ?', Date.now() - 8 * 24 * 3600 * 1000, a.user.id)
    const me = await a.agent.get('/api/auth/me')
    expect(me.body.user ?? null).toBeNull()
    expect(String(me.headers['set-cookie'] || '')).toMatch(/is_token=;/)
  })
  it('keeps someone who was here recently signed in', async () => {
    const { default: q } = await import('../server/db.js')
    const a = await signUp('Recent Member')
    await q.run('UPDATE users SET last_seen_at = ? WHERE id = ?', Date.now() - 2 * 24 * 3600 * 1000, a.user.id)
    expect((await a.agent.get('/api/auth/me')).body.user?.id).toBe(a.user.id)
  })
})

describe('scraping guard (Dec 1)', () => {
  it('turns away scraping tools when signed out, but not members or browsers', async () => {
    const m = await signUp('Scraper Test Member')
    const before = process.env.RATE_LIMITS
    process.env.RATE_LIMITS = 'on'
    try {
      expect((await request(app).get('/api/communities').set('User-Agent', 'python-requests/2.31')).status).toBe(403)
      expect((await request(app).get('/api/communities').set('User-Agent', 'Mozilla/5.0 (iPhone)')).status).not.toBe(403)
      expect((await m.agent.get('/api/communities').set('User-Agent', 'python-requests/2.31')).status).not.toBe(403)
    } finally { process.env.RATE_LIMITS = before }
  })
})
