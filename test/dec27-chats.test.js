// Nuel's list of Dec 24 to 27: who sees a status and its limits, deleting
// messages and chats, replies to statuses that have gone, who sees an
// event's attendees, and what a profile says about someone's business.
import { describe, expect, it } from 'vitest'
import q from '../server/db.js'
import { signUp } from './helpers.js'

const say = async (from, to, body, extra = {}) => (await from.agent.post(`/api/messages/${to.user.id}`).send({ body, ...extra })).body.message
const thread = async (me, other) => (await me.agent.get(`/api/messages/${other.user.id}`)).body.messages
const chatWith = async (me, other) => (await me.agent.get('/api/messages')).body.conversations.find((c) => c.other.id === other.user.id)
const sees = async (me, other) => (await me.agent.get('/api/statuses')).body.groups.some((g) => g.user.id === other.user.id)

describe('who sees a status', () => {
  it('people who follow either way and people who have both written, and nobody else', async () => {
    const me = await signUp('Status Person')
    const [fan, idol, pal, cold, stranger] = await Promise.all(['Fan', 'Idol', 'Pal', 'Cold', 'Stranger'].map((n) => signUp(`${n} One`)))
    const { id } = (await me.agent.post('/api/statuses').send({ text: 'Hello friends' })).body
    await fan.agent.post(`/api/users/${me.user.id}/follow`)
    await me.agent.post(`/api/users/${idol.user.id}/follow`)
    await say(pal, me, 'hi'); await say(me, pal, 'hey')
    await say(cold, me, 'let me see your status')
    expect(await Promise.all([fan, idol, pal, cold, stranger].map((p) => sees(p, me)))).toEqual([true, true, true, false, false])
    expect((await stranger.agent.post(`/api/statuses/${id}/react`).send({ emoji: '🔥' })).status).toBe(404)
    expect((await stranger.agent.post(`/api/statuses/${id}/view`)).status).toBe(404)
  })

  it('five up at once, 500 characters, and a video only by its uploaded link', async () => {
    const me = await signUp()
    expect((await me.agent.post('/api/statuses').send({ text: 'x'.repeat(501) })).status).toBe(400)
    expect((await me.agent.post('/api/statuses').send({ video: 'https://example.com/a.mp4' })).status).toBe(400)
    for (let i = 0; i < 5; i++) expect((await me.agent.post('/api/statuses').send({ text: `status ${i}` })).status).toBe(200)
    const sixth = await me.agent.post('/api/statuses').send({ text: 'one more' })
    expect(sixth.status).toBe(400)
    const mine = (await me.agent.get('/api/statuses')).body.groups.find((g) => g.mine).statuses
    await me.agent.delete(`/api/statuses/${mine[0].id}`)
    expect((await me.agent.post('/api/statuses').send({ text: 'one more' })).status).toBe(200)
  })

  it('a reply to a status says when the status has gone', async () => {
    const me = await signUp(); const fan = await signUp()
    await fan.agent.post(`/api/users/${me.user.id}/follow`)
    const { id } = (await me.agent.post('/api/statuses').send({ text: 'Rice is ready' })).body
    await say(fan, me, 'Save me some', { context: { kind: 'status', id } })
    expect((await thread(me, fan))[0].context).toMatchObject({ kind: 'status', title: 'Rice is ready' })
    expect((await thread(me, fan))[0].context.expired).toBeUndefined()
    await q.run('UPDATE statuses SET expires_at = 1 WHERE id = ?', id)
    expect((await thread(me, fan))[0].context.expired).toBe(true)
  })
})

describe('deleting messages', () => {
  it('for everyone: only your own, and nothing of it is left', async () => {
    const a = await signUp(); const b = await signUp(); const outsider = await signUp()
    const m = await say(a, b, 'wrong person, sorry')
    const url = `/api/chat-messages/dm/${m.id}`
    expect((await outsider.agent.delete(`${url}?for=everyone`)).status).toBe(404)
    expect((await b.agent.delete(`${url}?for=everyone`)).status).toBe(403)
    await say(b, a, 'what?', { replyTo: m.id })
    expect((await a.agent.delete(`${url}?for=everyone`)).body.message).toMatchObject({ deleted: true, body: '', media: [] })
    const seen = await thread(b, a)
    expect(seen[0]).toMatchObject({ deleted: true, body: '' })
    expect(seen[1].replyTo.gone).toBe(true)
    expect((await q.get('SELECT body, media FROM dm_messages WHERE id = ?', m.id))).toEqual({ body: '', media: '[]' })
    // Gone means gone: no reactions, edits or replies to it.
    expect((await b.agent.put(`${url}/reaction`).send({ emoji: '👍' })).status).toBe(404)
    expect((await a.agent.patch(url).send({ body: 'back again' })).status).toBe(404)
  })

  it('for me: theirs stays', async () => {
    const a = await signUp(); const b = await signUp()
    const m = await say(a, b, 'keep this')
    await say(a, b, 'and this')
    expect((await b.agent.delete(`/api/chat-messages/dm/${m.id}?for=me`)).status).toBe(200)
    expect((await thread(b, a)).map((x) => x.body)).toEqual(['and this'])
    expect((await thread(a, b)).map((x) => x.body)).toEqual(['keep this', 'and this'])
  })

  it('a whole chat goes from your side only, and starts again with a new message', async () => {
    const a = await signUp(); const b = await signUp()
    await say(a, b, 'old one https://example.com/x'); await say(b, a, 'old two')
    expect((await b.agent.delete(`/api/chat-prefs/dm/${a.user.id}`)).status).toBe(200)
    expect(await chatWith(b, a)).toBeUndefined()
    expect(await thread(b, a)).toEqual([])
    expect((await b.agent.get(`/api/messages/${a.user.id}/shared`)).body.links).toEqual([])
    expect((await thread(a, b)).length).toBe(2)
    await say(a, b, 'new one')
    expect(await chatWith(b, a)).toMatchObject({ lastMessage: 'new one', unread: 1 })
    expect((await thread(b, a)).map((x) => x.body)).toEqual(['new one'])
  })

  it('works in a group too', async () => {
    const a = await signUp()
    const { chat } = (await a.agent.post('/api/chats').send({ name: 'Family' })).body
    const { message } = (await a.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'oops' })).body
    expect((await a.agent.delete(`/api/chat-messages/group/${message.id}?for=everyone`)).body.message.deleted).toBe(true)
    expect((await a.agent.get('/api/chats')).body.chats.find((c) => c.id === chat.id).lastMessage).toBe('Message deleted')
    await a.agent.delete(`/api/chat-prefs/group/${chat.id}`)
    expect((await a.agent.get(`/api/chats/${chat.id}/messages`)).body.messages).toEqual([])
  })
})

describe('profiles, events and Home', () => {
  it('only paying members and the hosts see who chose to be on the list', async () => {
    const [host, goer, free, pro] = await Promise.all(['Host', 'Goer', 'Free', 'Pro'].map((n) => signUp(`${n} Person`)))
    const { event } = (await host.agent.post('/api/events').send({ title: 'Picnic', date: '2030-01-01', category: 'music' })).body
    await goer.agent.post(`/api/events/${event.id}/rsvp`).send({ status: 'going', visible: true })
    await q.run("UPDATE users SET plan = 'pro', plan_until = ? WHERE id = ?", Date.now() + 86400000, pro.user.id)
    const list = async (p) => (await p.agent.get(`/api/events/${event.id}/people`)).body
    const names = (d) => d.going.map((u) => u.id)
    expect(names(await list(pro))).toContain(goer.user.id)
    expect(names(await list(host))).toContain(goer.user.id)
    expect(names(await list(goer))).toEqual([goer.user.id])
    const f = await list(free)
    expect(names(f)).toEqual([])
    expect(f.lockedGoing).toBeGreaterThan(0)
  })

  it('a profile shows the business, and Home counts it in its city and country', async () => {
    const me = await signUp('Shop Owner')
    const before = (await me.agent.get('/api/businesses/count?city=Kano&country=NG')).body
    const { business } = (await me.agent.post('/api/businesses').send({ name: 'Shop Stop', category: 'other', city: 'Kano' })).body
    expect((await me.agent.get(`/api/users/${me.user.id}`)).body.user.businesses).toEqual([expect.objectContaining({ id: business.id, name: 'Shop Stop' })])
    const after = (await me.agent.get('/api/businesses/count?city=kano&country=NG')).body
    expect(after).toEqual({ city: before.city + 1, country: before.country + 1 })
  })
})
