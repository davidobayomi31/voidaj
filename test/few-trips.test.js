// Pages must not get slower with every post anyone makes: the number of trips
// to the database stays the same however long the list is (Dec 29).
import { describe, expect, it, vi } from 'vitest'
import pg from 'pg'
import { app, request, signUp } from './helpers.js'

const trips = async (work) => {
  const spy = vi.spyOn(pg.Client.prototype, 'query')
  await work()
  const n = spy.mock.calls.length
  spy.mockRestore()
  return n
}

describe('trips to the database', () => {
  it('are about the same for 3 posts and 23', async () => {
    const { agent } = await signUp('Writer')
    const write = async (n) => { for (let i = 0; i < n; i++) expect((await agent.post('/api/posts').send({ body: `Post number ${i} about the market today`, audience: 'public' })).status).toBe(200) }
    const read = async () => { const r = await agent.get('/api/posts'); expect(r.status).toBe(200); return r.body.posts.length }
    await write(3)
    await read()
    const few = await trips(read)
    await write(20)
    const many = await trips(read)
    expect(await read()).toBeGreaterThanOrEqual(23)
    expect(many).toBeLessThanOrEqual(few + 6)
  })
  it('are few for a page of badges', async () => {
    const people = []
    for (let i = 0; i < 12; i++) people.push((await signUp(`Person ${i}`)).user.id)
    const ask = async () => {
      const r = await request(app).get(`/api/badges?ids=${people.join(',')}`)
      expect(Object.keys(r.body.badges).sort()).toEqual([...people].sort())
    }
    await ask()
    expect(await trips(ask)).toBeLessThan(40)
  })
})
