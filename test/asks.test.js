// Questions a few at a time (Nuel, Dec 26; server/asks.js).
import { beforeEach, describe, expect, it } from 'vitest'
import { app, request, signUp, createCommunity } from './helpers.js'
import q from '../server/db.js'
import { mix } from '../server/suggestions.js'
import { ASKS } from '../src/askKinds.js'
import { ALL_INTERESTS, interestList } from '../src/interests.js'

let boss, me
beforeEach(async () => {
  boss = await signUp('Boss Bola'); me = await signUp('Mina Me')
  await q.run('UPDATE users SET is_admin = 1, is_founder = 1 WHERE id = ?', boss.user.id)
  await q.run('DELETE FROM ask_questions'); await q.run('DELETE FROM ask_answers'); await q.run("DELETE FROM site_settings WHERE id = 'interests'")
  await q.run("UPDATE users SET interests = '[\"music\"]' WHERE id = ?", me.user.id)
  await boss.agent.get('/api/admin/asks')
})
const here = async (place) => (await me.agent.get(`/api/asks?place=${place}`)).body.asks.map((a) => a.id)
const answer = (id, picked) => me.agent.post(`/api/asks/${id}`).send({ picked })
const joined = (days) => q.run('UPDATE users SET created_at = ? WHERE id = ?', Date.now() - days * 86400000 - 1000, me.user.id)
const ago = (days) => q.run('UPDATE ask_answers SET at = ? WHERE user_id = ?', Date.now() - days * 86400000, me.user.id)

describe('questions', () => {
  it('every one VOIDAJ starts with only adds interests that exist', () => {
    for (const a of ASKS) for (const o of a.options) for (const t of o.tags) expect(ALL_INTERESTS[t], `${a.id} ${t}`).toBeTruthy()
    expect(new Set(ASKS.map((a) => a.id)).size).toBe(ASKS.length)
  })
  it('are asked on their page, once, and an answer adds interests', async () => {
    expect((await request(app).get('/api/asks?place=events')).status).toBe(401)
    expect(await here('events')).toEqual(['events-kind']); expect(await here('home')).toEqual([])
    expect((await answer('events-kind', ['music', 'food', 'nope'])).body.interests).toEqual(['music', 'food'])
    expect(await here('events')).toEqual([])
    await ago(400); expect(await here('events')).toEqual([])
    // Changed in Settings: Food goes, Music was theirs before and stays.
    expect((await answer('events-kind', ['learning'])).body.interests).toEqual(['music', 'learning'])
    expect((await me.agent.get('/api/me/asks')).body.answers).toMatchObject([{ id: 'events-kind', picked: ['learning'] }])
    expect((await me.agent.get('/api/me/export')).body.answers).toHaveLength(1)
  })
  it('skipping counts as asked', async () => {
    expect((await answer('jobs-why', [])).body.interests).toEqual(['music'])
    expect(await here('jobs')).toEqual([]); expect((await me.agent.get('/api/me/asks')).body.answers).toEqual([])
  })
  it('wait for their day, come two at a time, and can come back', async () => {
    for (const id of ['learn-next', 'aim', 'suggestions-good', 'still-into']) await boss.agent.put(`/api/admin/asks/${id}`).send({ active: true })
    expect(await here('home')).toEqual([])
    await joined(2); expect(await here('home')).toEqual(['learn-next'])
    await joined(120); expect(await here('home')).toEqual(['learn-next', 'aim'])
    await answer('learn-next', []); expect(await here('home')).toEqual([])
    await ago(1); expect(await here('home')).toEqual(['aim', 'suggestions-good'])
    await answer('aim', ['fun']); await answer('suggestions-good', ['good']); await answer('still-into', ['tech'])
    expect((await answer('aim', ['fun', 'job'])).status).toBe(400)
    await ago(60); expect(await here('home')).toEqual([])
    await ago(91); expect(await here('home')).toEqual(['still-into'])
  })
  it('founders write their own and see totals only', async () => {
    expect((await me.agent.get('/api/admin/asks')).status).toBe(403)
    const add = (b) => boss.agent.post('/api/admin/asks').send({ place: 'events', words: 'Indoors or outdoors?', options: [{ label: 'Indoors', tags: ['art', 'made-up'] }, { label: 'Outdoors' }], ...b })
    for (const bad of [{ words: ' ' }, { place: 'x' }, { options: [{ label: 'A' }, { label: 'a' }] }, { every: 5 }]) expect((await add(bad)).status, JSON.stringify(bad)).toBe(400)
    const own = (await add()).body.asks.find((a) => a.own)
    expect(own.options).toEqual([{ id: 'indoors', label: 'Indoors', tags: ['art'] }, { id: 'outdoors', label: 'Outdoors', tags: [] }])
    await answer(own.id, ['indoors'])
    // Rewording an answer keeps its count.
    const after = (await boss.agent.put(`/api/admin/asks/${own.id}`).send({ options: [{ id: 'indoors', label: 'Inside', tags: ['art'] }, { id: 'outdoors', label: 'Outside' }] })).body.asks.find((a) => a.own)
    expect(after).toMatchObject({ options: [{ id: 'indoors', label: 'Inside' }, { id: 'outdoors' }], stats: { answered: 1, skipped: 0, by: { indoors: 1 } } })
    expect(JSON.stringify(after)).not.toContain(me.user.id)
    expect((await boss.agent.delete('/api/admin/asks/aim')).status).toBe(400)
    await boss.agent.delete(`/api/admin/asks/${own.id}`)
    expect((await answer(own.id, ['indoors'])).status).toBe(404)
  })
  it('interests can be added and hidden, and stay with whoever has them', async () => {
    const save = (b) => boss.agent.put('/api/admin/interests').send(b)
    expect((await me.agent.put('/api/admin/interests').send({})).status).toBe(403)
    await save({ added: [{ label: 'Board Games' }, { label: 'Music' }], hidden: ['music', 'nope'] })
    const c = (await request(app).get('/api/interests')).body
    expect(c).toEqual({ added: [{ id: 'board-games', label: 'Board Games' }], hidden: ['music'] })
    const ids = (o) => interestList(c, o).map(([id]) => id)
    expect(ids()).toContain('board-games'); expect(ids()).not.toContain('music'); expect(ids({ keep: ['music', 'old-one'] })).toEqual(expect.arrayContaining(['music', 'old-one']))
    expect(ids({ first: true })).toContain('board-games')
  })
})

describe('suggestions', () => {
  it('are about seven in ten what they like and the rest something new', async () => {
    const x = (n, k) => Array.from({ length: n }, (_, i) => ({ row: `${k}${i}`, why: 'Fits' }))
    const m = mix(x(9, 'a'), x(9, 'b'))
    expect(m).toHaveLength(6); expect(m.filter((y) => y.why === 'Something different')).toHaveLength(2)
    expect(mix([], x(9, 'b'))).toEqual([]); expect(mix(x(2, 'a'), [])).toHaveLength(2)
    await createCommunity(boss.agent)
    expect((await me.agent.get('/api/suggestions')).status).toBe(200)
  })
})
