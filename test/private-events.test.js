// An event made in a private community is for its members, everywhere an
// event can be read (server/post-access.js).
import { describe, it, expect, beforeAll } from 'vitest'
import { signUp, createCommunity, request, app } from './helpers.js'
import q from '../server/db.js'

let owner, member, outsider, admin, guest, community, event
const TITLE = 'Quagga rooftop dinner'
const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
const join = async (who) => {
  await who.agent.post(`/api/communities/${community.id}/join`)
  await owner.agent.post(`/api/communities/${community.id}/requests/${who.user.id}`).send({ accept: true })
}
const listed = async (person, query = '') => (await person.agent.get(`/api/events${query}`)).body.events.map((e) => e.id)

beforeAll(async () => {
  [owner, member, outsider, admin] = [await signUp('Events Owner'), await signUp('Events Member'), await signUp('Events Outsider'), await signUp('Events Admin')]
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
  guest = { agent: request(app) }
  community = await createCommunity(owner.agent)
  await owner.agent.patch(`/api/communities/${community.id}/settings`).send({ needsApproval: true })
  await join(member)
  const made = await member.agent.post(`/api/communities/${community.id}/events`).send({ title: TITLE, date: day, venue: 'Quagga House' })
  expect(made.status, JSON.stringify(made.body)).toBe(200)
  event = made.body.event
})

describe('someone who is not a member', () => {
  const outside = () => [['signed out', guest], ['signed in', outsider]]

  it('finds it in no list, page or link', async () => {
    for (const [who, person] of outside()) {
      expect(await listed(person), who).not.toContain(event.id)
      expect(await listed(person, `?community=${community.id}`), who).toEqual([])
      const page = await person.agent.get(`/api/events/${event.id}/people`)
      expect(page.body.event, who).toBeNull()
      expect(page.body.membersOnly.id, who).toBe(community.id)
      expect(JSON.stringify(page.body), who).not.toContain('Quagga')
      expect((await person.agent.get(`/api/events/${event.id}/tickets`)).body.types, who).toEqual([])
      expect((await person.agent.get(`/api/events/${event.id}/announcements`)).body.announcements, who).toEqual([])
      expect(JSON.stringify((await person.agent.get(`/api/users/${member.user.id}`)).body), who).not.toContain('Quagga')
    }
    expect((await request(app).get(`/api/link-preview?path=/event/${event.id}`)).body.preview).toBeNull()
    expect((await request(app).get(`/api/og?path=/event/${event.id}`)).text).not.toContain('Quagga')
    expect(JSON.stringify((await outsider.agent.get('/api/suggestions')).body)).not.toContain('Quagga')
  })

  it('cannot join it, open its circle or be invited', async () => {
    expect((await outsider.agent.post(`/api/events/${event.id}/rsvp`).send({ status: 'going' })).status).toBe(403)
    expect((await outsider.agent.get(`/api/events/${event.id}/circle`)).status).toBe(403)
    const invite = await member.agent.post(`/api/events/${event.id}/invite`).send({ handle: outsider.user.handle })
    expect(invite.status).toBe(403)
    expect(invite.body.error).toContain('Only members')
  })
})

describe('the Stash and the waitlist keep to the same rule', () => {
  it('names a stashed event only to someone who may open it', async () => {
    const titles = async (person) => (await person.agent.get(`/api/stash/items?keys=event:${event.id}`)).body.items.map((x) => x.title)
    expect(await titles(outsider)).toEqual([])
    expect(await titles(guest)).toEqual([])
    expect(await titles(member)).toEqual([TITLE])
  })

  it('does not give a freed place to someone who has left the community', async () => {
    const leaver = await signUp('Events Waiter')
    await join(leaver)
    const made = (await member.agent.post(`/api/communities/${community.id}/events`).send({ title: 'One seat supper', date: day, venue: 'Small room' })).body.event
    expect((await member.agent.patch(`/api/events/${made.id}`).send({ capacity: 1 })).status).toBe(200)
    const going = (person) => person.agent.post(`/api/events/${made.id}/rsvp`).send({ status: 'going' })
    expect((await going(owner)).body.status).toBe('going')
    expect((await going(leaver)).body.status).toBe('waitlist')
    await leaver.agent.post(`/api/communities/${community.id}/leave`)
    await going(owner) // gives the place up
    expect((await q.get('SELECT status FROM event_rsvps WHERE event_id = ? AND user_id = ?', made.id, leaver.user.id)).status).toBe('waitlist')
  })
})

describe('the people it is for', () => {
  it('members, the owner and the VOIDAJ team see it as before', async () => {
    for (const person of [member, owner, admin]) {
      expect(await listed(person)).toContain(event.id)
      expect((await person.agent.get(`/api/events/${event.id}/people`)).body.event.title).toBe(TITLE)
    }
    expect((await owner.agent.post(`/api/events/${event.id}/rsvp`).send({ status: 'going' })).body.going).toBe(true)
  })

  it('someone who leaves loses it, and a co-host from outside keeps it', async () => {
    const leaver = await signUp('Events Leaver')
    await join(leaver)
    await leaver.agent.post(`/api/events/${event.id}/rsvp`).send({ status: 'going' })
    await leaver.agent.post(`/api/communities/${community.id}/leave`)
    expect(await listed(leaver)).not.toContain(event.id)
    expect((await leaver.agent.get(`/api/events/${event.id}/circle`)).status).toBe(403)
    const added = await member.agent.post(`/api/events/${event.id}/hosts`).send({ handle: leaver.user.handle })
    expect(added.status, JSON.stringify(added.body)).toBe(200)
    expect(await listed(leaver)).toContain(event.id)
  })
})

describe('a community switched back to public', () => {
  it('shows its events to anyone again', async () => {
    await owner.agent.patch(`/api/communities/${community.id}/settings`).send({ needsApproval: false })
    expect(await listed(guest)).toContain(event.id)
    expect((await guest.agent.get(`/api/events/${event.id}/people`)).body.event.title).toBe(TITLE)
  })
})
