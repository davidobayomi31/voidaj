// The Events page lists what's coming up, however many events there have
// been (it asked for the 50 oldest, Dec 28), and nothing by someone who
// paused their account or was suspended.
import { describe, it, expect } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'

const day = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10)
const list = async () => (await request(app).get('/api/events')).body.events.map((e) => e.title)

describe('the events list', () => {
  it('shows a new event after hundreds have passed', async () => {
    const { user, agent } = await signUp('Host')
    for (let i = 1; i <= 210; i++) await q.run("INSERT INTO events (id, title, date, time, venue, creator_id, audience, created_at) VALUES (?, ?, ?, '18:00', 'Yaba', ?, 'public', ?)", `old-${i}`, `Old ${i}`, day(-i - 2), user.id, i)
    const made = await agent.post('/api/events').send({ title: 'Brand new event', date: day(3), time: '18:00', place: 'Yaba' })
    expect(made.status).toBe(200)
    const titles = await list()
    expect(titles).toHaveLength(200)
    expect(titles).toContain('Brand new event')
    expect(titles.indexOf('Brand new event')).toBeGreaterThan(titles.indexOf('Old 1')) // still in date order
    expect(titles).toContain('Old 1')
    expect(titles).not.toContain('Old 210')
    // Suspended hosts: off the list, and back when it's lifted.
    await q.run('UPDATE users SET suspended_at = ? WHERE id = ?', Date.now(), user.id)
    expect(await list()).not.toContain('Brand new event')
    await q.run('UPDATE users SET suspended_at = NULL WHERE id = ?', user.id)
    expect(await list()).toContain('Brand new event')
  })
})

describe('the feed', () => {
  it('isn’t emptied by one busy person you muted or blocked', async () => {
    const me = await signUp('Reader'); const quiet = await signUp('Quiet'); const loud = await signUp('Loud')
    await quiet.agent.post('/api/posts').send({ audience: 'public', body: 'Worth reading' })
    for (let i = 0; i < 35; i++) await q.run("INSERT INTO posts (id, author_id, title, body, audience, created_at) VALUES (?, ?, '', ?, 'public', ?)", `loud-${i}`, loud.user.id, `Noise ${i}`, Date.now() + 1000 + i)
    const feed = async () => (await me.agent.get('/api/feed')).body.posts.map((p) => p.body)
    expect(await feed()).not.toContain('Worth reading')
    await me.agent.post(`/api/users/${loud.user.id}/block`)
    const now = await feed()
    expect(now[0]).toBe('Worth reading')
    expect(now.some((b) => b.startsWith('Noise'))).toBe(false)
  })
})
