// Nuel, Dec 5: "make it just a tick box that I'm above 16".
import { describe, expect, it } from 'vitest'
import { app, request } from './helpers.js'

const body = (extra) => ({ name: 'Tick Person', email: `tick${Math.random().toString(36).slice(2)}@example.test`, password: 'secret123', ...extra })

describe('age tick box', () => {
  it('signs up with the tick and no date of birth', async () => {
    const r = await request(app).post('/api/auth/register').send(body({ over16: true }))
    expect(r.status).toBe(200)
    expect(r.body.user?.needsAge ?? false).toBe(false)
  })
  it('refuses a sign-up without the tick', async () => {
    const r = await request(app).post('/api/auth/register').send(body({}))
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/16 or older/)
  })
})
