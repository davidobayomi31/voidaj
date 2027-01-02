// Older posts on Home, tag pages without hidden or muted posts, and the copy
// of Home kept for going back (David, Jan 2).
import { describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import { freshen } from '../src/homePlace.js'

const stamp = () => Math.random().toString(36).slice(2, 9)
const ids = (r) => r.body.posts.map((p) => p.id)

describe('older posts', () => {
  for (const tab of ['foryou', 'nearby', 'following']) {
    it(`${tab}: every post comes once, newest first, and then it ends`, async () => {
      const city = `Pageville ${stamp()}`
      const [a, me] = [await signUp('Page Author', { city }), await signUp('Page Reader', { city })]
      for (const p of [a, me]) await p.agent.put('/api/me').send({ city })
      if (tab === 'following') await me.agent.post(`/api/users/${a.user.id}/follow`)
      const made = []
      for (let i = 0; i < 7; i++) made.unshift((await a.agent.post('/api/posts').send({ audience: 'city', city, body: `p${i} ${city}` })).body.post.id)
      const got = []; let before = ''; let turns = 0
      do {
        const r = await me.agent.get(`/api/feed?tab=${tab}&limit=3${before ? `&before=${encodeURIComponent(before)}` : ''}`)
        expect(r.status).toBe(200)
        if (r.body.next) expect(r.body.posts.length).toBe(3) // the last page also has the samples
        got.push(...ids(r)); before = r.body.next
      } while (before && ++turns < 200)
      expect(before).toBeNull()
      expect(new Set(got).size).toBe(got.length)
      expect(got.filter((id) => made.includes(id))).toEqual(made)
    })
  }
  it('an odd `before` or limit is ignored, not an error', async () => {
    for (const q of ['before=abc', 'before=1_', "before=1_'; DROP", 'limit=-4', 'limit=2.5', 'before[]=1']) expect((await request(app).get(`/api/feed?${q}`)).status, q).toBe(200)
  })
})

it('a tag page leaves out a post you hid and someone you muted, for you only', async () => {
  const [a, me, them] = [await signUp('Tag Author'), await signUp('Tag Reader'), await signUp('Tag Other')]
  const tag = `t${stamp()}`
  const [x, y] = [(await a.agent.post('/api/posts').send({ audience: 'public', body: `one #${tag}` })).body.post.id, (await a.agent.post('/api/posts').send({ audience: 'public', body: `two #${tag}` })).body.post.id]
  const see = async (w) => ids(await w.agent.get(`/api/tags/${tag}`))
  expect(await see(me)).toEqual(expect.arrayContaining([x, y]))
  await me.agent.post(`/api/posts/${x}/hide`)
  expect(await see(me)).toEqual([y])
  await me.agent.put(`/api/users/${a.user.id}/mute`).send({ kind: 'mute' })
  expect(await see(me)).toEqual([])
  expect((await see(them)).length).toBe(2)
  expect(ids(await request(app).get(`/api/tags/${tag}`)).length).toBe(2)
})

it('going back: counts are brought up to date, gone posts go, unreached ones stay', () => {
  const p = (id, createdAt, sparks = 0, ago = '1m') => ({ id, createdAt, sparks, ago })
  const out = freshen([p('a', 50), p('b', 40), p('c', 30), p('d', 10)], [p('new', 60), p('a', 50, 3), p('c', 30, 0, '2m')], 30)
  expect(out.map((x) => [x.id, x.sparks, x.rev ?? 'old'])).toEqual([['a', 3, 1], ['c', 0, 0], ['d', 0, 'old']])
})
