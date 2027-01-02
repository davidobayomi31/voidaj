// Notices around the site (Nuel, Dec 26; server/site-notes.js).
import { beforeEach, describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { NOTES } from '../src/notePlaces.js'

let boss, me
beforeEach(async () => {
  boss = await signUp('Boss Bola'); me = await signUp('Mina Me')
  await q.run('UPDATE users SET is_admin = 1, is_founder = 1 WHERE id = ?', boss.user.id)
  await q.run('DELETE FROM site_notes'); await q.run('DELETE FROM note_acks')
  await boss.agent.get('/api/admin/notes')
})
const seen = async (who = me.agent) => (await who.get('/api/notes')).body
const add = (body) => boss.agent.post('/api/admin/notes').send(body)

describe('notices', () => {
  it('start with VOIDAJ’s own, for guests too', async () => {
    const { notes, agreed } = (await request(app).get('/api/notes')).body
    expect(notes.map((n) => n.id).sort()).toEqual(NOTES.map((n) => n.id).sort())
    expect(agreed).toEqual([])
    expect(notes.find((n) => n.id === 'money-outside')).toEqual({ id: 'money-outside', place: 'chat.money', kind: 'warning', title: '', body: NOTES[0].body, version: 1 })
  })
  it('only founders change them, and VOIDAJ’s own can be switched off but not deleted', async () => {
    expect((await me.agent.get('/api/admin/notes')).status).toBe(403)
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', me.user.id)
    expect((await me.agent.get('/api/admin/notes')).body.founder).toBe(false)
    expect((await me.agent.put('/api/admin/notes/money-outside').send({ active: false })).status).toBe(403)
    expect((await boss.agent.delete('/api/admin/notes/money-outside')).status).toBe(400)
    await boss.agent.put('/api/admin/notes/money-outside').send({ active: false, place: 'home' })
    expect((await seen()).notes.some((n) => n.id === 'money-outside')).toBe(false)
    const r = await boss.agent.put('/api/admin/notes/money-outside').send({ active: true, body: 'Pay here only.' })
    expect(r.body.notes.find((n) => n.id === 'money-outside')).toMatchObject({ place: 'chat.money', body: 'Pay here only.', version: 2, active: true })
  })
  it('adds and deletes their own', async () => {
    expect((await add({ place: 'nowhere', body: 'x' })).status).toBe(400)
    expect((await add({ place: 'home', body: ' ' })).status).toBe(400)
    expect((await add({ place: 'home', kind: 'agree', body: 'x' })).status).toBe(400)
    const own = (await add({ place: 'home', kind: 'important', title: 'Hi', body: 'New hours.' })).body.notes.find((n) => n.own)
    expect((await seen()).notes).toContainEqual({ id: own.id, place: 'home', kind: 'important', title: 'Hi', body: 'New hours.', version: 1 })
    await boss.agent.delete(`/api/admin/notes/${own.id}`)
    expect((await seen()).notes.some((n) => n.place === 'home')).toBe(false)
  })
  it('“Must agree” holds back buying until they tick it, and again when the words change', async () => {
    const buy = () => me.agent.post('/api/plans/checkout').send({ plan: 'pro', period: 'month' })
    const before = await buy(); expect(before.body.code).not.toBe('agree_first')
    const n = (await add({ place: 'plans.buy', kind: 'agree', body: 'No refunds after 7 days.' })).body.notes.find((x) => x.own)
    expect(await buy()).toMatchObject({ status: 409, body: { code: 'agree_first' } })
    expect((await request(app).post(`/api/notes/${n.id}/agree`).send({ version: 1 })).status).toBe(401)
    expect((await me.agent.post(`/api/notes/${n.id}/agree`).send({ version: 9 })).body.code).toBe('note_changed')
    expect((await me.agent.post('/api/notes/before-plan/agree').send({ version: 1 })).status).toBe(404)
    await me.agent.post(`/api/notes/${n.id}/agree`).send({ version: 1 }); await me.agent.post(`/api/notes/${n.id}/agree`).send({ version: 1 })
    expect((await seen()).agreed).toEqual([`${n.id}:1`]); expect((await seen(boss.agent)).agreed).toEqual([])
    expect((await buy()).body.code).toBe(before.body.code)
    await boss.agent.put(`/api/admin/notes/${n.id}`).send({ body: 'No refunds after 3 days.' })
    expect((await buy()).body.code).toBe('agree_first')
    const p = (await boss.agent.get(`/api/admin/notes/${n.id}/agreed`)).body.people
    expect(p).toHaveLength(1); expect(p[0]).toMatchObject({ version: 1, words: 'No refunds after 7 days.', user: { name: 'Mina Me' } })
    expect((await me.agent.get('/api/me/export')).body.agreements).toMatchObject([{ note_id: n.id, words: 'No refunds after 7 days.' }])
    await boss.agent.delete(`/api/admin/notes/${n.id}`)
    expect((await buy()).body.code).toBe(before.body.code)
  })
})
