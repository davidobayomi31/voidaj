// Saved drafts and scheduled posts (server/drafts.js).
import { beforeAll, describe, expect, it } from 'vitest'
import q from '../server/db.js'
import { app, request, signUp, createCommunity } from './helpers.js'

const onPlan = (m) => q.run("UPDATE users SET plan = 'pro', plan_until = ? WHERE id = ?", Date.now() + 86400000, m.user.id)
const DAY = 86400000
const pro = async () => { const m = await signUp(); await onPlan(m); return m }
const save = (m, body) => m.agent.post('/api/drafts').send({ audience: 'public', body: 'Nearly done', ...body })
const list = async (m) => (await m.agent.get('/api/drafts')).body.drafts
const posts = async (m) => (await m.agent.get(`/api/posts?author=${m.user.id}`)).body.posts
const due = (id) => q.run('UPDATE post_drafts SET publish_at = 1 WHERE id = ?', id)

describe('drafts', () => {
  let me
  beforeAll(async () => { me = await pro() })

  it('need a plan, and are only ever yours', async () => {
    const free = await signUp()
    expect((await save(free)).body.code).toBe('plan_limit')
    expect((await save(free, { publishAt: Date.now() + DAY })).body.code).toBe('plan_limit')
    expect((await request(app).get('/api/drafts')).status).toBe(401)
    const { draft } = (await save(me, { body: 'Private thought' })).body
    const other = await pro()
    for (const go of [other.agent.get(`/api/drafts/${draft.id}`), other.agent.put(`/api/drafts/${draft.id}`).send({ body: 'x' }), other.agent.post(`/api/drafts/${draft.id}/post`), other.agent.delete(`/api/drafts/${draft.id}`)]) expect((await go).status).toBe(404)
    expect(await list(other)).toEqual([])
    expect(await posts(me)).toEqual([])
  })

  it('keep everything, can be changed, and leave the list once posted', async () => {
    const m = await pro()
    const { draft } = (await save(m, { body: 'First go', location: 'Yaba', category: 'music', takesOff: true })).body
    expect((await m.agent.put(`/api/drafts/${draft.id}`).send({ audience: 'public', body: 'Second go', location: 'Yaba', takesOff: true })).status).toBe(200)
    expect((await m.agent.get(`/api/drafts/${draft.id}`)).body.draft).toMatchObject({ body: 'Second go', location: 'Yaba', takesOff: true, publishAt: null })
    const { post } = (await m.agent.post(`/api/drafts/${draft.id}/post`)).body
    expect(post).toMatchObject({ body: 'Second go', location: 'Yaba' })
    expect(await list(m)).toEqual([])
    expect((await m.agent.post(`/api/drafts/${draft.id}/post`)).status).toBe(404)
    expect(await posts(m)).toHaveLength(1)
  })

  it('refuse nothing at all, blocked language and too many', async () => {
    expect((await save(me, { body: '  ' })).status).toBe(400)
    expect((await save(me, { body: 'fuck this' })).status).toBe(400)
    const m = await pro()
    for (let i = 0; i < 50; i++) await q.run("INSERT INTO post_drafts (id, user_id, state, data, created_at, updated_at) VALUES (?, ?, 'draft', '{}', 1, 1)", `x-${m.user.id}-${i}`, m.user.id)
    expect((await save(m)).status).toBe(400)
  })

  it('a post that breaks a rule stays a draft', async () => {
    const m = await pro(); const owner = await signUp()
    const c = await createCommunity(owner.agent)
    const { draft } = (await save(m, { audience: 'community', communityId: c.id, body: 'Not a member' })).body
    expect((await m.agent.post(`/api/drafts/${draft.id}/post`)).status).toBe(403)
    expect(await list(m)).toHaveLength(1)
  })

  it('stay usable when the plan ends, but no more can be added', async () => {
    const m = await pro()
    const { draft } = (await save(m)).body
    const { draft: timed } = (await save(m, { body: 'Later on', publishAt: Date.now() + DAY })).body
    await q.run('UPDATE users SET plan_until = 1 WHERE id = ?', m.user.id)
    expect((await save(m)).status).toBe(403)
    expect((await m.agent.put(`/api/drafts/${draft.id}`).send({ publishAt: Date.now() + DAY })).status).toBe(403)
    expect((await m.agent.put(`/api/drafts/${draft.id}`).send({ audience: 'public', body: 'Fixed' })).status).toBe(200)
    expect((await m.agent.post(`/api/drafts/${draft.id}/post`)).status).toBe(200)
    await due(timed.id); await list(m)
    expect((await posts(m)).map((p) => p.body).sort()).toEqual(['Fixed', 'Later on'])
  })
})

describe('scheduled posts', () => {
  it('only take a time that makes sense', async () => {
    const m = await pro()
    for (const publishAt of [Date.now() - 1000, Date.now() + 61 * DAY, 'soon']) expect((await save(m, { publishAt })).status).toBe(400)
    const { draft } = (await save(m, { publishAt: Date.now() + DAY })).body
    expect(draft.publishAt).toBeGreaterThan(Date.now())
    expect((await m.agent.put(`/api/drafts/${draft.id}`).send({ publishAt: null })).body.draft).toMatchObject({ publishAt: null, body: 'Nearly done' })
  })

  it('wait for their time, then go up once and say so', async () => {
    const m = await pro()
    const { draft } = (await save(m, { publishAt: Date.now() + DAY, body: 'Doors open now' })).body
    expect(await list(m)).toHaveLength(1)
    expect(await posts(m)).toEqual([])
    await due(draft.id)
    await Promise.all([list(m), list(m), list(m), m.agent.post(`/api/drafts/${draft.id}/post`)])
    expect((await posts(m)).map((p) => p.body)).toEqual(['Doors open now'])
    expect(await list(m)).toEqual([])
  })

  it('come back as a draft with the reason when they can’t go up', async () => {
    const m = await pro(); const owner = await signUp()
    const c = await createCommunity(owner.agent)
    await m.agent.post(`/api/communities/${c.id}/join`)
    const { draft } = (await save(m, { audience: 'community', communityId: c.id, publishAt: Date.now() + DAY })).body
    await q.run('DELETE FROM memberships WHERE user_id = ?', m.user.id)
    await due(draft.id)
    expect((await list(m))[0]).toMatchObject({ id: draft.id, publishAt: null, problem: 'Join the community to post in it.' })
    const told = (await q.all('SELECT title FROM notices WHERE user_id = ?', m.user.id)).map((n) => n.title)
    expect(told).toContain('Your scheduled post didn’t go up')
  })

  it('one cut off half way is never posted again by itself, and a deleted account’s go', async () => {
    const m = await pro()
    const { draft } = (await save(m, { publishAt: Date.now() + DAY })).body
    await q.run("UPDATE post_drafts SET state = 'posting', publish_at = 1, updated_at = 1 WHERE id = ?", draft.id)
    expect((await list(m))[0].problem).toMatch(/Check your profile/)
    expect(await posts(m)).toEqual([])
    await m.agent.delete('/api/auth/me').send({ password: m.password, confirm: 'DELETE' })
    expect(await q.all('SELECT id FROM post_drafts WHERE user_id = ?', m.user.id)).toEqual([])
  })
})
