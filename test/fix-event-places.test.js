// Places at events: who gets one, who keeps it, and who can't take one.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'
import q from '../server/db.js'

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const makeEvent = async (host, extra = {}) => (await host.agent.post('/api/events').send({ title: 'Park meetup', date: day(14), ...extra })).body.event
const rsvp = (who, ev, status = 'going') => who.agent.post(`/api/events/${ev.id}/rsvp`).send({ status })
const statusOf = async (who, ev) => (await q.get('SELECT status FROM event_rsvps WHERE event_id = ? AND user_id = ?', ev.id, who.user.id))?.status ?? null
const goingCount = async (ev) => (await q.get("SELECT COUNT(*)::int AS n FROM event_rsvps WHERE event_id = ? AND status = 'going'", ev.id)).n
const inCircle = async (who, ev) => !!(await q.get('SELECT 1 FROM chat_members m JOIN chats c ON c.id = m.chat_id WHERE c.event_id = ? AND m.user_id = ?', ev.id, who.user.id))
const block = (who, them) => who.agent.post(`/api/users/${them.user.id}/block`)

describe('blocked people and events', () => {
  it('can’t join or follow the event, whichever of the two blocked', async () => {
    const [host, pest, shy] = [await signUp('Host'), await signUp('Pest'), await signUp('Shy')]
    const ev = await makeEvent(host)
    await block(host, pest)
    await block(shy, host)
    for (const who of [pest, shy]) {
      expect((await rsvp(who, ev)).status).toBe(403)
      expect((await rsvp(who, ev, 'interested')).status).toBe(403)
      expect((await who.agent.get(`/api/events/${ev.id}/circle`)).status).toBe(403)
      expect(await statusOf(who, ev)).toBe(null)
    }
  })

  it('lose their place and the Event Circle when the host blocks them, and the next in line moves up', async () => {
    const [host, pest, next] = [await signUp('Host'), await signUp('Pest'), await signUp('Next')]
    const ev = await makeEvent(host, { capacity: 1 })
    await rsvp(pest, ev)
    await rsvp(next, ev)
    expect(await statusOf(next, ev)).toBe('waitlist')
    await block(host, pest)
    expect(await statusOf(pest, ev)).toBe(null)
    expect(await inCircle(pest, ev)).toBe(false)
    expect(await statusOf(next, ev)).toBe('going')
    expect(await inCircle(next, ev)).toBe(true)
  })
})

describe('a free event with limited places', () => {
  it('doesn’t overfill when people tap together', async () => {
    const host = await signUp('Host')
    const people = []
    for (let i = 0; i < 6; i++) people.push(await signUp(`P${i}`))
    const ev = await makeEvent(host, { capacity: 2 })
    const out = await Promise.all(people.map((p) => rsvp(p, ev)))
    expect(out.filter((r) => r.body.status === 'going')).toHaveLength(2)
    expect(await goingCount(ev)).toBe(2)
  })

  it('doesn’t move the waitlist up past a capacity the host has lowered', async () => {
    const host = await signUp('Host')
    const [a, b, c, d] = [await signUp('A'), await signUp('B'), await signUp('C'), await signUp('D')]
    const ev = await makeEvent(host, { capacity: 3 })
    for (const p of [a, b, c, d]) await rsvp(p, ev)
    await host.agent.patch(`/api/events/${ev.id}`).send({ capacity: 1 })
    await rsvp(a, ev) // gives up a place
    await host.agent.delete(`/api/events/${ev.id}/attendees/${b.user.id}`)
    expect(await statusOf(d, ev)).toBe('waitlist')
    await rsvp(c, ev)
    expect(await statusOf(d, ev)).toBe('going')
  })

  it('frees a deleted member’s place, and never gives one to them', async () => {
    const host = await signUp('Host')
    const [a, gone, c, d] = [await signUp('A'), await signUp('Gone'), await signUp('C'), await signUp('D')]
    const ev = await makeEvent(host, { capacity: 1 })
    for (const p of [a, gone, c, d]) await rsvp(p, ev)
    // Someone waiting deletes their account, then someone going does.
    expect((await gone.agent.delete('/api/auth/me').send({ password: gone.password })).status).toBe(200)
    expect(await statusOf(gone, ev)).toBe(null)
    expect((await a.agent.delete('/api/auth/me').send({ password: a.password })).status).toBe(200)
    expect(await statusOf(c, ev)).toBe('going')
    expect(await statusOf(d, ev)).toBe('waitlist')
  })
})

describe('changing your answer', () => {
  it('keeps an approved guest approved after “Interested”', async () => {
    const [host, guest] = [await signUp('Host'), await signUp('Guest')]
    const ev = await makeEvent(host, { inviteOnly: true })
    expect((await rsvp(guest, ev)).body.status).toBe('requested')
    await host.agent.post(`/api/events/${ev.id}/requests/${guest.user.id}`).send({ decision: 'approve' })
    expect((await rsvp(guest, ev, 'interested')).body.status).toBe('interested')
    expect((await rsvp(guest, ev)).body.status).toBe('going')
    await rsvp(guest, ev, 'interested')
    // Tapping Interested again leaves them invited, not a stranger.
    expect((await rsvp(guest, ev, 'interested')).body.status).toBe('invited')
    expect((await rsvp(guest, ev)).body.status).toBe('going')
  })

  it('takes you out of the Event Circle when you cancel', async () => {
    const [host, guest] = [await signUp('Host'), await signUp('Guest')]
    const ev = await makeEvent(host)
    await rsvp(guest, ev)
    const chat = (await guest.agent.get(`/api/events/${ev.id}/circle`)).body.chatId
    expect((await guest.agent.get(`/api/chats/${chat}/messages`)).status).toBe(200)
    await rsvp(guest, ev)
    expect((await guest.agent.get(`/api/chats/${chat}/messages`)).status).toBe(403)
  })
})

describe('moving an event', () => {
  it('to a later date keeps it up until after the new date', async () => {
    const host = await signUp('Host')
    const ev = await makeEvent(host, { date: day(2), keepFor: '1w' })
    expect(ev.expiresAt).toBeGreaterThan(Date.now())
    const moved = (await host.agent.patch(`/api/events/${ev.id}`).send({ date: day(12) })).body.event
    expect(moved.expiresAt - ev.expiresAt).toBe(10 * 86400000)
  })
})

describe('banning someone', () => {
  it('hides their takes too', async () => {
    const boss = await signUp('Boss')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', boss.user.id)
    const [author, troll] = [await signUp('Author'), await signUp('Troll')]
    const post = (await author.agent.post('/api/posts').send({ audience: 'public', body: 'hello all' })).body.post
    await troll.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'something nasty' })
    expect((await boss.agent.post(`/api/admin/users/${troll.user.id}/ban`).send({ reason: 'abuse' })).status).toBe(200)
    const seen = (await author.agent.get(`/api/posts/${post.id}`)).body
    expect(JSON.stringify(seen)).not.toContain('something nasty')
  })
})
