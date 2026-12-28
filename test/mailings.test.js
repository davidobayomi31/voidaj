// Emails to a group of members (Nuel, Dec 27; server/mailings.js).
import crypto from 'crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { runMailings } from '../server/mailings.js'

let boss, ada, bisi, calls, reply
const DAY = 86400000
beforeEach(async () => {
  boss = await signUp('Boss Bola'); ada = await signUp('Ada Ade'); bisi = await signUp('Bisi Bello')
  await q.run('DELETE FROM mailings'); await q.run('DELETE FROM mailing_sends'); await q.run("DELETE FROM site_settings WHERE id = 'mailings'")
  await q.run('UPDATE users SET is_admin = 1, is_founder = 1 WHERE id = ?', boss.user.id)
  await q.run('UPDATE users SET email_confirmed_at = NULL')
  await q.run('UPDATE users SET email_confirmed_at = 1, city = ? WHERE id = ANY(?)', 'Jos', [ada.user.id, bisi.user.id])
  await ada.agent.patch('/api/auth/me').send({ settings: { email: { news: true } } })
  calls = []; reply = () => new Response(JSON.stringify({ data: calls.at(-1).mails.map((_, i) => ({ id: `re_${calls.length}_${i}` })) }), { status: 200 })
  vi.stubGlobal('fetch', async (url, o) => { const b = JSON.parse(o.body); calls.push({ url: String(url), mails: Array.isArray(b) ? b : [b], key: o.headers['Idempotency-Key'] }); return reply() })
  process.env.RESEND_API_KEY = 're_test'; process.env.ADMIN_TWO_STEP = 'off'
})
afterEach(() => { vi.unstubAllGlobals(); delete process.env.RESEND_API_KEY; delete process.env.RESEND_WEBHOOK_SECRET; delete process.env.ADMIN_TWO_STEP })
const mail = { kind: 'important', subject: 'New terms', body: 'We changed the terms.\n\nPlease read them.', link: '/terms', linkLabel: 'Read them', audience: { group: 'all' } }
const add = async (b = {}) => (await boss.agent.post('/api/admin/mailings').send({ ...mail, ...b })).body.id
const send = (id, body = { expect: 99 }) => boss.agent.post(`/api/admin/mailings/${id}/send`).send(body)
const settle = async (id, status) => { for (let i = 0; i < 80; i++) { const s = (await q.get('SELECT status FROM mailings WHERE id = ?', id)).status; if (s === status) return s; await new Promise((r) => setTimeout(r, 25)) } return (await q.get('SELECT status FROM mailings WHERE id = ?', id)).status }
const to = () => calls.flatMap((c) => c.mails.map((m) => m.to[0])).sort()
const state = async (id) => Object.fromEntries((await q.all('SELECT user_id, status FROM mailing_sends WHERE mailing_id = ?', id)).map((r) => [r.user_id, r.status]))

describe('group emails', () => {
  it('only founders write them', async () => {
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', ada.user.id)
    for (const r of [ada.agent.get('/api/admin/mailings'), ada.agent.post('/api/admin/mailings').send(mail), bisi.agent.get('/api/admin/mailings')]) expect((await r).status).toBe(403)
    for (const bad of [{ subject: ' ' }, { body: '' }, { link: 'javascript:alert(1)' }, { link: '//evil.com' }, { triggerOn: 'quiet', triggerDays: 1 }]) expect((await boss.agent.post('/api/admin/mailings').send({ ...mail, ...bad })).status, JSON.stringify(bad)).toBe(400)
  })
  it('shows how it looks and who it reaches', async () => {
    const look = async (b) => (await boss.agent.post('/api/admin/mailings/preview').send({ ...mail, ...b })).body
    const p = await look({ body: '<script>x</script>' })
    expect(p).toMatchObject({ people: 2, group: 2 }); expect(p.html).not.toContain('<script>x'); expect(p.html).toContain('https://voidaj.com/terms'); expect(p.html).not.toContain('email/off')
    const n = await look({ kind: 'news' }); expect(n).toMatchObject({ people: 1, group: 2 }); expect(n.html).toContain('email/off')
    expect((await look({ audience: { group: 'all', city: 'jos ' } })).people).toBe(2)
    expect((await look({ audience: { group: 'all', city: 'Kano' } })).people).toBe(0)
    await q.run("UPDATE users SET plan = 'pro', plan_until = ? WHERE id = ?", Date.now() + DAY, bisi.user.id)
    expect((await look({ audience: { group: 'paid' } })).people).toBe(1); expect((await look({ audience: { group: 'basic' } })).people).toBe(1)
    for (const g of ['business', 'hosts', 'owners', 'quiet']) expect((await look({ audience: { group: g } })).people).toBe(0)
    expect((await look({ audience: { group: 'new' } })).people).toBe(2)
  })
  it('a test goes only to the founder', async () => {
    const id = await add()
    expect((await boss.agent.post(`/api/admin/mailings/${id}/test`)).status).toBe(200)
    expect(to()).toEqual([boss.email]); expect(calls[0].mails[0].subject).toBe('[Test] New terms')
    expect(await state(id)).toEqual({})
  })
  it('sends once each, after the right number was agreed', async () => {
    const id = await add()
    expect((await send(id, { expect: 1 })).body).toMatchObject({ code: 'count_changed', people: 2 })
    expect(calls).toHaveLength(0)
    expect((await send(id)).status).toBe(200)
    expect(await settle(id, 'sent')).toBe('sent')
    await Promise.all([runMailings(), runMailings()])
    expect(to()).toEqual([ada.email, bisi.email].sort()); expect(calls[0].mails[0].text).toMatch(/^Hi (Ada|Bisi),/)
    expect((await send(id)).status).toBe(409)
    expect((await boss.agent.delete(`/api/admin/mailings/${id}`)).status).toBe(409)
    expect((await boss.agent.put(`/api/admin/mailings/${id}`).send(mail)).status).toBe(409)
  })
  it('news only reaches people who asked, even if they say stop after it was scheduled', async () => {
    const id = await add({ kind: 'news' })
    expect((await send(id, { expect: 1, at: Date.now() + 200 * DAY })).status).toBe(400)
    expect((await send(id, { expect: 1, at: Date.now() + DAY })).body.mailings[0].status).toBe('scheduled')
    await runMailings(); expect(calls).toHaveLength(0)
    await q.run('UPDATE mailings SET send_at = 1 WHERE id = ?', id)
    await runMailings()
    expect(to()).toEqual([ada.email]); expect(calls[0].mails[0].headers['List-Unsubscribe']).toContain('k=news')
    // Said stop between being listed and being sent to.
    const two = await add({ kind: 'news' })
    await q.run("UPDATE mailings SET status = 'sending' WHERE id = ?", two)
    await q.run("INSERT INTO mailing_sends (mailing_id, user_id, status, at) VALUES (?, ?, 'waiting', 1)", two, ada.user.id)
    await ada.agent.patch('/api/auth/me').send({ settings: { email: { news: false } } })
    await runMailings()
    expect(calls).toHaveLength(1); expect(await state(two)).toEqual({ [ada.user.id]: 'skipped' })
    expect((await send(await add({ kind: 'news' }))).status).toBe(400)
  })
  it('keeps to the day’s most, and can be stopped', async () => {
    await boss.agent.put('/api/admin/mailings/settings').send({ most: 1 })
    const id = await add(); await send(id)
    for (let i = 0; i < 40 && !calls.length; i++) await new Promise((r) => setTimeout(r, 25))
    await runMailings()
    expect(to()).toHaveLength(1); expect(Object.values(await state(id)).sort()).toEqual(['sent', 'waiting'])
    expect((await boss.agent.post(`/api/admin/mailings/${id}/stop`)).body.mailings[0]).toMatchObject({ status: 'stopped', counts: { sent: 1 } })
    await boss.agent.put('/api/admin/mailings/settings').send({ most: 50 }); await runMailings()
    expect(to()).toHaveLength(1)
  })
  it('a refusal waits and tries again; no answer is never sent twice', async () => {
    const ok = reply
    const id = await add()
    reply = () => new Response('{}', { status: 429 })
    await send(id); for (let i = 0; i < 40 && !calls.length; i++) await new Promise((r) => setTimeout(r, 25)); await new Promise((r) => setTimeout(r, 80))
    expect(Object.values(await state(id))).toEqual(['waiting', 'waiting'])
    reply = () => { throw new Error('lost') }
    await runMailings(); expect(Object.values(await state(id))).toEqual(['unknown', 'unknown'])
    const n = calls.length; reply = ok; await runMailings(); expect(calls).toHaveLength(n)
  })
  it('sends itself after someone joins, not to everyone from before', async () => {
    const id = await add({ triggerOn: 'joined', triggerDays: 3 })
    await q.run('UPDATE users SET created_at = ? WHERE id = ?', Date.now() - 4 * DAY, ada.user.id)
    await q.run('UPDATE users SET created_at = ? WHERE id = ?', Date.now() - 90 * DAY, bisi.user.id)
    expect((await send(id)).body.mailings[0].status).toBe('auto')
    await runMailings(); await runMailings()
    expect(to()).toEqual([ada.email]); expect((await q.get('SELECT status FROM mailings WHERE id = ?', id)).status).toBe('auto')
  })
  it('believes only Resend about deliveries', async () => {
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${Buffer.from('a very secret thing').toString('base64')}`
    const id = await add({ kind: 'news' }); await send(id); await settle(id, 'sent')
    const rid = (await q.get('SELECT resend_id FROM mailing_sends WHERE mailing_id = ?', id)).resend_id
    const tell = (type, sign = true, at = Math.floor(Date.now() / 1000)) => {
      const body = JSON.stringify({ type, data: { email_id: rid } })
      const sig = crypto.createHmac('sha256', 'a very secret thing').update(`msg_1.${at}.${body}`).digest('base64')
      return request(app).post('/api/resend/webhook').set({ 'Content-Type': 'application/json', 'svix-id': 'msg_1', 'svix-timestamp': String(at), 'svix-signature': sign ? `v1,${sig}` : 'v1,AAAA' }).send(body)
    }
    expect((await tell('email.delivered', false)).status).toBe(401); expect((await tell('email.delivered', true, 1000)).status).toBe(401)
    expect((await tell('email.delivered')).status).toBe(200); expect(await state(id)).toEqual({ [ada.user.id]: 'delivered' })
    await tell('email.complained'); expect(await state(id)).toEqual({ [ada.user.id]: 'complained' })
    expect((await ada.agent.get('/api/auth/me')).body.user.settings.email.news).toBe(false)
  })
})
