// Notifications someone controls (Nuel, Dec 27; server/alerts.js).
import crypto from 'crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { app, request, signUp, createCommunity, createPost } from './helpers.js'
import q from '../server/db.js'
import { lock, vapid, cleanSub } from '../server/web-push.js'
import { deliver, remindEvents, sendSummaries } from '../server/alerts.js'
import { notice } from '../server/dec18.js'
import { isQuiet, clockIn } from '../src/alertKinds.js'
import * as guard from '../server/guard.js'
import { offLink } from '../server/email-choices.js'

const keys = crypto.createECDH('prime256v1'); keys.generateKeys()
const pad = (b) => Buffer.concat([Buffer.alloc(32 - b.length), b])
let me, other, sentTo, answer
const device = (n = crypto.randomUUID()) => { const d = crypto.createECDH('prime256v1'); d.generateKeys(); return { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: d.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } }
const on = (who, sub = device()) => who.agent.post('/api/push').send({ subscription: sub })
const set = (settings, who = me) => who.agent.patch('/api/auth/me').send({ settings })
const ping = (kind = 'messages', more = {}) => deliver(me.user.id, kind, { title: 'Hi', ...more })
beforeAll(() => {
  process.env.VAPID_PUBLIC_KEY = keys.getPublicKey().toString('base64url'); process.env.VAPID_PRIVATE_KEY = pad(keys.getPrivateKey()).toString('base64url')
  vi.stubGlobal('fetch', async (url, o) => { sentTo.push({ url: String(url), o }); return new Response(null, { status: answer }) })
})
afterAll(() => { vi.unstubAllGlobals(); delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY })
beforeEach(async () => { sentTo = []; answer = 201; me = await signUp('Mina Me'); other = await signUp('Otis Other') })

describe('the push standard', () => {
  it('locks a message exactly like the example in RFC 8291', () => {
    const out = lock('When I grow up, I want to be a watermelon',
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      { key: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' })
    expect(out.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  })
  it('signs with VOIDAJ’s key', () => {
    const [, t, k] = vapid('https://fcm.googleapis.com/x').match(/^vapid t=(.+), k=(.+)$/)
    const [h, p, s] = t.split('.'); const pub = Buffer.from(k, 'base64url')
    const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } })
    expect(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true)
    expect(JSON.parse(Buffer.from(p, 'base64url'))).toMatchObject({ aud: 'https://fcm.googleapis.com' })
  })
  it('only ever sends to the real push services', () => {
    const d = device()
    for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com:8080/x', 'nope']) expect(cleanSub({ ...d, endpoint })).toBe(null)
    expect(cleanSub(d)).toBeTruthy(); expect(cleanSub({ ...d, endpoint: 'https://web.push.apple.com/abc' })).toBeTruthy()
    expect(cleanSub({ ...d, keys: { p256dh: 'x', auth: 'y' } })).toBe(null)
  })
})

describe('devices', () => {
  it('sign up, get what they chose, and are forgotten when gone', async () => {
    expect(await ping()).toBe(0)
    expect((await on(me)).status).toBe(200); expect((await on(me)).status).toBe(200)
    expect((await me.agent.get('/api/push')).body).toMatchObject({ devices: 2, kinds: { messages: true, people: false } })
    expect(await ping()).toBe(2)
    expect(await ping('people')).toBe(0)
    await set({ push: { people: true, messages: false, evil: true } })
    expect([await ping('people'), await ping()]).toEqual([2, 0])
    answer = 410; await ping('people')
    expect((await me.agent.get('/api/push')).body.devices).toBe(0)
  })
  it('belongs to whoever is signed in on it, and stops on sign-out', async () => {
    const d = device()
    await on(me, d); await on(other, d)
    expect(await ping()).toBe(0)
    expect((await request(app).post('/api/push/off').send({ endpoint: d.endpoint })).status).toBe(200)
    expect((await other.agent.get('/api/push')).body.devices).toBe(0)
    expect((await request(app).post('/api/push').send({ subscription: d })).status).toBe(401)
  })
  it('stays quiet for blocked and muted people, quiet hours and a pause', async () => {
    await on(me)
    expect(await ping('messages', { from: other.user.id })).toBe(1)
    await me.agent.put(`/api/users/${other.user.id}/mute`).send({ kind: 'mute' })
    expect(await ping('messages', { from: other.user.id })).toBe(0)
    await me.agent.put(`/api/users/${other.user.id}/mute`).send({ kind: null })
    await me.agent.post(`/api/users/${other.user.id}/block`)
    expect(await ping('messages', { from: other.user.id })).toBe(0)
    await set({ pauseUntil: Date.now() + 60000 }); expect(await ping()).toBe(0)
    await set({ pauseUntil: 0 }); expect(await ping()).toBe(1)
    await set({ quiet: { on: true, from: '00:00', to: '23:59' }, tz: 'Africa/Lagos' })
    if (clockIn('Africa/Lagos').time !== '23:59') expect(await ping()).toBe(0)
  })
  it('a message, a follow (once a day) and a take each reach the phone', async () => {
    await on(me); await set({ push: { people: true } })
    const n = async (fn, want) => { sentTo = []; await fn(); for (let i = 0; i < 40 && sentTo.length < want; i++) await new Promise((r) => setTimeout(r, 25)); await new Promise((r) => setTimeout(r, 60)); expect(sentTo).toHaveLength(want) }
    await n(() => other.agent.post(`/api/messages/${me.user.id}`).send({ body: 'Hello' }), 1)
    const follow = () => other.agent.post(`/api/users/${me.user.id}/follow`)
    // The suite runs with limits off; this one is about a limit.
    const was = process.env.RATE_LIMITS
    process.env.RATE_LIMITS = 'on'
    try { await n(follow, 1); await n(async () => { await follow(); await follow() }, 0) } finally { process.env.RATE_LIMITS = was }
    const p = (await me.agent.post('/api/posts').send({ body: 'My post', audience: 'public' })).body.post
    await n(() => other.agent.post(`/api/posts/${p.id}/comments`).send({ body: 'Nice' }), 1)
    await n(() => me.agent.post(`/api/posts/${p.id}/comments`).send({ body: 'Thanks' }), 0)
    await me.agent.post(`/api/users/${other.user.id}/bell`)
    await n(() => other.agent.post('/api/posts').send({ body: 'New from Otis', audience: 'public' }), 1)
    await n(() => other.agent.post('/api/posts').send({ body: 'Just for followers', audience: 'followers' }), 0)
  })
})

describe('quiet hours', () => {
  it('run past midnight, in the person’s own time', () => {
    const s = { quiet: { on: true, from: '22:00', to: '07:00' } }
    const at = (h) => Date.UTC(2026, 0, 5, h, 30)
    expect([20, 21, 23, 5, 6, 12].map((h) => isQuiet(s, 'Africa/Lagos', at(h)))).toEqual([false, true, true, true, false, false])
    expect(isQuiet({ quiet: { on: true, from: '13:00', to: '15:00' } }, 'UTC', at(14))).toBe(true)
    expect(isQuiet({ quiet: { ...s.quiet, on: false } }, 'UTC', at(23))).toBe(false)
  })
})

describe('the list', () => {
  it('clears, mutes a community, and goes back to the usual settings', async () => {
    const c = await createCommunity(other.agent)
    await me.agent.post(`/api/communities/${c.id}/join`)
    await other.agent.post(`/api/users/${me.user.id}/follow`); await createPost(other.agent, c.id)
    await notice(me.user.id, { title: 'Hello from the team', email: false })
    const list = async () => { const b = (await me.agent.get('/api/notifications')).body; return [b.followers.length, b.communityPosts.length, (await me.agent.get('/api/notices')).body.notices.length] }
    expect(await list()).toEqual([1, 1, 1])
    await set({ mute: { communities: [c.id] } }); expect(await list()).toEqual([1, 0, 1])
    await me.agent.post('/api/notifications/clear'); expect(await list()).toEqual([0, 0, 0])
    expect((await me.agent.get('/api/notifications/count')).body.count).toBe(0)
    await set({ quiet: { on: true, from: 'late' }, summary: 'daily', sound: true, notify: { jobs: false }, email: { news: true }, push: { jobs: false } })
    const s = (await set({ alertsReset: true })).body.user.settings
    expect(s).toMatchObject({ quiet: { on: false, from: '22:00' }, summary: 'off', sound: false, notify: { jobs: true }, email: { news: false, jobs: true }, push: {}, mute: { communities: [c.id] } })
    expect((await q.get('SELECT summary_every FROM users WHERE id = ?', me.user.id)).summary_every).toBe('')
  })
  it('reminds people once, the day before', async () => {
    const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    const ev = (await other.agent.post('/api/events').send({ title: 'Beach day', date, audience: 'public', time: '10:00', venue: 'Tarkwa Bay' })).body.event
    for (const w of [me, await signUp('Muted Mo')]) { await w.agent.post(`/api/events/${ev.id}/rsvp`).send({ status: 'going' }); if (w !== me) await set({ mute: { events: [ev.id] } }, w) }
    await q.run('UPDATE event_rsvps SET created_at = 1 WHERE event_id = ?', ev.id)
    expect((await q.all('SELECT status FROM event_rsvps WHERE event_id = ?', ev.id)).length).toBeGreaterThanOrEqual(2)
    await remindEvents(notice); await remindEvents(notice)
    const got = await q.all("SELECT * FROM notices WHERE title = 'Coming up: Beach day'")
    expect(got.map((n) => n.user_id)).toEqual([me.user.id]); expect(got[0].body).toContain('10:00 · Tarkwa Bay')
  })
})

describe('the summary email', () => {
  const run = (at, items = { followers: [{ at: at - 1000 }] }) => sendSummaries(async () => items, at)
  const mon8 = Date.UTC(2031, 0, 6, 8, 30) // a Monday, 9:30 in Lagos
  it('goes once in the morning, only with something in it', async () => {
    await q.run("UPDATE users SET summary_every = ''")
    const mail = vi.spyOn(guard, 'sendMail')
    await set({ summary: 'daily', tz: 'Africa/Lagos' })
    expect(await run(mon8 - 4 * 3600000)).toBe(0)
    expect(await run(mon8, {})).toBe(0)
    expect(await run(mon8 + 86400000)).toBe(1)
    expect(await run(mon8 + 86400000 + 3600000)).toBe(0)
    await set({ summary: 'weekly' })
    expect(await run(mon8 + 3 * 86400000)).toBe(0)
    expect(await run(mon8 + 7 * 86400000)).toBe(1)
    mail.mockRestore()
    // The link in the email stops it.
    const link = new URL(offLink(me.user.id, 'summary'))
    expect((await request(app).post(link.pathname + link.search)).status).toBe(200)
    expect((await me.agent.get('/api/auth/me')).body.user.settings).toMatchObject({ summary: 'off', email: { summary: false } })
    expect(await run(mon8 + 14 * 86400000)).toBe(0)
  })
})

describe('founders', () => {
  it('decide which kinds exist and how people start', async () => {
    await on(me)
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', other.user.id)
    expect((await me.agent.get('/api/admin/alerts')).status).toBe(403)
    expect((await other.agent.put('/api/admin/alerts').send({ kinds: { people: { start: true } } })).status).toBe(403)
    await q.run('UPDATE users SET is_founder = 1 WHERE id = ?', other.user.id)
    const save = (b) => other.agent.put('/api/admin/alerts').send(b)
    expect((await save({ kinds: { people: { start: true } } })).body.kinds.people).toEqual({ on: true, start: true })
    expect(await ping('people')).toBe(1)
    await save({ kinds: { people: { on: false } } })
    await set({ push: { people: true } })
    expect(await ping('people')).toBe(0)
    await save({ kinds: { people: { on: true, start: false } } })
    await set({ summary: 'daily' })
    await save({ emails: { summary: false } })
    expect(await sendSummaries(async () => ({ followers: [{ at: 9e15 }] }), Date.UTC(2032, 0, 6, 9))).toBe(0)
    await save({ emails: { summary: true } })
  })
})
