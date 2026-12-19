// The year-in-review globe (Nuel, Dec 16): server/globe.js
import { describe, it, expect } from 'vitest'
import { app, request, signUp, createCommunity } from './helpers.js'
import { q } from '../server/db.js'

describe('your year on VOIDAJ (globe)', () => {
  it('lists this year’s communities and connections with their cities', async () => {
    const me = await signUp('Globe Trotter')
    const friend = await signUp('Accra Friend')
    await q.run("UPDATE users SET city = 'Accra', country = 'GH' WHERE id = ?", friend.user.id)
    await q.run('INSERT INTO connections (user_id, other_id, created_at) VALUES (?, ?, ?), (?, ?, ?)', me.user.id, friend.user.id, Date.now(), friend.user.id, me.user.id, Date.now())
    const c = await createCommunity(me.agent)
    await q.run("UPDATE communities SET city = 'Nairobi', country = 'KE' WHERE id = ?", c.id)
    const r = await me.agent.get('/api/me/year')
    expect(r.status).toBe(200)
    expect(r.body.totals.people).toBe(1)
    expect(r.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'person', city: 'Accra', link: `/profile/${friend.user.id}` }),
      expect.objectContaining({ kind: 'community', city: 'Nairobi' }),
    ]))
    expect((await request(app).get('/api/me/year')).status).toBe(401)
  })
  it('the public globe gives counts per city only, for cities with 3+ members', async () => {
    for (let i = 0; i < 3; i++) { const u = await signUp(`Kigali ${i}`); await q.run("UPDATE users SET city = 'Kigali', country = 'RW' WHERE id = ?", u.user.id) }
    const lone = await signUp('Lone Ranger'); await q.run("UPDATE users SET city = 'Reykjavik' WHERE id = ?", lone.user.id)
    const { cities } = (await request(app).get('/api/globe')).body
    expect(cities.find((c) => c.city === 'Kigali').members).toBeGreaterThanOrEqual(3)
    expect(cities.some((c) => c.city === 'Reykjavik')).toBe(false)
    expect(Object.keys(cities[0]).sort()).toEqual(['city', 'country', 'members'])
  })
})
