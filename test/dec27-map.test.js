// The map (server/map.js): what shows, and above all what never does.
import { describe, it, expect, beforeAll } from 'vitest'
import { signUp, createCommunity, request, app } from './helpers.js'

let q, host, other
const LAGOS = { w: 3, s: 6, e: 4, n: 7 }
const see = async (who, params = {}) => (await (who ? who.agent : request(app)).get('/api/map').query({ ...LAGOS, ...params }))
const titles = async (who, params) => (await see(who, params)).body.items.map((i) => i.title)
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
let n = 0
const event = (over = {}) => {
  const e = { id: `mev-${++n}`, community_id: '', creator_id: host.user.id, title: `Event ${n}`, date: day(3), venue: 'Freedom Park', city: 'Lagos', country: 'NG', lat: 6.45, lon: 3.39, created_at: Date.now(), ...over }
  return q.run(`INSERT INTO events (${Object.keys(e).join(', ')}) VALUES (${Object.keys(e).map(() => '?').join(', ')})`, ...Object.values(e))
}
const job = (over = {}) => {
  const j = { id: `mjob-${++n}`, poster_id: host.user.id, title: `Job ${n}`, category: 'other', city: 'Lagos', area: '', country: 'NG', status: 'open', kind: 'job', arrangement: 'local', created_at: Date.now(), ...over }
  return q.run(`INSERT INTO jobs (${Object.keys(j).join(', ')}) VALUES (${Object.keys(j).map(() => '?').join(', ')})`, ...Object.values(j))
}
beforeAll(async () => {
  q = (await import('../server/db.js')).default
  ;[host, other] = [await signUp('Map Host'), await signUp('Map Other')]
})

describe('events', () => {
  it('show when public, near and still to come', async () => {
    await event({ title: 'Open show' })
    await event({ title: 'Far away', lat: 43.6, lon: -79.4, city: 'Toronto', country: 'CA' })
    await event({ title: 'Last week', date: day(-7) })
    const got = await titles(null)
    expect(got).toContain('Open show')
    expect(got).not.toContain('Far away')
    expect(got).not.toContain('Last week')
  })
  it('never show when private, suspended, removed, online or in a closed community', async () => {
    const closed = await createCommunity(host.agent)
    await q.run('UPDATE communities SET needs_approval = 1 WHERE id = ?', closed.id)
    await event({ title: 'Secret invite', invite_only: 1 })
    await event({ title: 'Secret suspended', suspended_at: 1 })
    await event({ title: 'Secret removed', removed_at: 1 })
    await event({ title: 'Secret online', format: 'online' })
    await event({ title: 'Secret closed', community_id: closed.id })
    for (const who of [null, other, host]) expect((await titles(who)).filter((t) => t.startsWith('Secret'))).toEqual([])
  })
  it('answer the date filter and the search', async () => {
    await event({ title: 'Tomorrow jam', date: day(1) })
    expect(await titles(null, { from: day(1), to: day(1), kinds: 'event' })).toEqual(['Tomorrow jam'])
    expect(await titles(null, { q: 'tomorrow JAM' })).toEqual(['Tomorrow jam'])
    expect(await titles(null, { q: '%' , kinds: 'event' })).toContain('Open show')
  })
})

describe('everything else', () => {
  it('is shown by area or city, never an exact spot, and closed or remote work is left out', async () => {
    await q.run("INSERT INTO geo_spots (key, lat, lon, at) VALUES ('yaba|lagos|NG', 6.51, 3.38, 0) ON CONFLICT DO NOTHING")
    await job({ title: 'Paint a wall', area: 'Yaba' })
    await job({ title: 'Fix a tap', kind: 'service', area: 'Somewhere new' })
    await job({ title: 'Hidden done', status: 'closed' })
    await job({ title: 'Hidden remote', arrangement: 'remote' })
    const { items } = (await see(null)).body
    expect(items.find((i) => i.title === 'Paint a wall')).toMatchObject({ kind: 'job', lat: 6.51, lon: 3.38, about: true })
    expect(items.find((i) => i.title === 'Fix a tap')).toMatchObject({ kind: 'service', lat: 6.52, lon: 3.38, about: true })
    expect(items.filter((i) => i.title.startsWith('Hidden'))).toEqual([])
    expect(JSON.stringify(items)).not.toMatch(/password|email|phone/)
  })
  it('puts paid-for listings first and says so', async () => {
    await job({ title: 'Bumped job', bumped_until: Date.now() + 1e7, created_at: 1 })
    const [first] = (await see(null, { kinds: 'job' })).body.items
    expect(first).toMatchObject({ title: 'Bumped job', promoted: true })
  })
  it('leaves out closed communities', async () => {
    const [open, closed] = [await createCommunity(host.agent), await createCommunity(host.agent)]
    await q.run("UPDATE communities SET city = 'Lagos', country = 'NG', scope = 'city', needs_approval = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE id IN (?, ?)", closed.id, open.id, closed.id)
    const ids = (await see(other, { kinds: 'community' })).body.items.map((i) => i.id)
    expect(ids).toContain(open.id)
    expect(ids).not.toContain(closed.id)
  })
  it('hides people you blocked, and suspended accounts', async () => {
    await q.run('INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)', other.user.id, host.user.id, 1)
    expect((await see(other)).body.items.filter((i) => i.ownerId === host.user.id)).toEqual([])
    await q.run('DELETE FROM user_blocks WHERE blocker_id = ?', other.user.id)
    await q.run('UPDATE users SET suspended_at = 1 WHERE id = ?', host.user.id)
    expect((await see(null, { kinds: 'event,job,service' })).body.items.filter((i) => i.ownerId === host.user.id)).toEqual([])
    await q.run('UPDATE users SET suspended_at = NULL WHERE id = ?', host.user.id)
  })
})

describe('asking', () => {
  it('needs an area, and works across the date line and zoomed right out', async () => {
    expect((await request(app).get('/api/map')).status).toBe(400)
    expect((await see(null, { w: 170, e: 190 })).body.items).toEqual([])
    expect(await titles(null, { w: -300, e: 300, s: -85, n: 85 })).toContain('Far away')
    expect((await request(app).get('/api/map/place?q=Ikorodu')).status).toBe(401)
  })
})

describe('the switches', () => {
  it('are for founders, and off means off', async () => {
    const put = (who, body) => who.agent.put('/api/admin/map').send(body)
    expect((await put(other, { on: false })).status).toBe(403)
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', other.user.id)
    expect((await put(other, { on: false })).status).toBe(403)
    await q.run('UPDATE users SET is_founder = 1 WHERE id = ?', other.user.id)
    expect((await put(other, { kinds: { job: false } })).body).toMatchObject({ on: true, kinds: { job: false, event: true } })
    const r = (await see(null, { kinds: 'job,event' })).body
    expect(r.kinds).not.toContain('job')
    expect(r.items.some((i) => i.kind === 'job')).toBe(false)
    expect((await put(other, { on: false })).body).toMatchObject({ on: false, kinds: { job: false } })
    expect((await see(null)).status).toBe(404)
    expect((await put(other, { on: true, kinds: { job: true } })).body.on).toBe(true)
  })
  it('has no way in to what isn’t built', async () => {
    for (const p of ['pins', 'zones', 'drops', 'challenges', 'surprise', 'heatmap']) expect((await other.agent.get(`/api/map/${p}`)).status).toBe(404)
  })
})
