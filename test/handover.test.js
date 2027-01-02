// Handing over a community, business page or event (Nuel, Dec 24 and 26).
import { beforeEach, describe, expect, it } from 'vitest'
import { signUp, createCommunity } from './helpers.js'
import q from '../server/db.js'

let owner, heir, other, admin
const soon = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10)
beforeEach(async () => {
  owner = await signUp('Ola Owner'); heir = await signUp('Hana Heir'); other = await signUp('Obi Other'); admin = await signUp('Ada Admin')
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
})
const offer = (kind, id, more = {}, who = owner) => who.agent.post('/api/handovers').send({ kind, id, to: heir.user.handle, password: who.password, ...more })
const answer = (h, accept, who = heir) => who.agent.post(`/api/handovers/${h.id}/answer`).send({ accept })
const biz = async (who = owner) => (await who.agent.post('/api/businesses').send({ name: 'Olu Bakery', category: 'food', description: 'Bread every day', city: 'Lagos', country: 'NG' })).body.business
const event = async (who = owner) => (await who.agent.post('/api/events').send({ title: 'Street party', date: soon, audience: 'public', time: '18:00', venue: 'The park' })).body.event
const role = async (cid, u) => (await q.get('SELECT role FROM memberships WHERE community_id = ? AND user_id = ?', cid, u.user.id))?.role
const ticket = (ev) => q.run("INSERT INTO purchases (id, reference, user_id, payee_id, kind, item_id, amount, status, created_at, paid_at) VALUES (?, ?, ?, ?, 'ticket', ?, 500000, 'paid', ?, ?)", `p-${ev.id}`, `r-${ev.id}`, other.user.id, owner.user.id, ev.id, Date.now(), Date.now())

describe('handing over', () => {
  it('a community moves only when they say yes, and both sides hear about it', async () => {
    const c = await createCommunity(owner.agent)
    await q.run('UPDATE communities SET verified = 1 WHERE id = ?', c.id)
    const r = await offer('community', c.id, { stay: true, note: 'Look after it' })
    expect(r.status).toBe(200)
    expect(await role(c.id, owner)).toBe('owner')
    expect((await offer('community', c.id)).status).toBe(409)
    expect((await answer(r.body.handover, true, other)).status).toBe(404)
    expect((await answer(r.body.handover, true, owner)).status).toBe(404)
    const members = Number((await q.get('SELECT member_count FROM communities WHERE id = ?', c.id)).member_count)
    const yes = await answer(r.body.handover, true)
    expect(yes.body.handover.status).toBe('done')
    expect([await role(c.id, heir), await role(c.id, owner)]).toEqual(['owner', 'admin'])
    const row = await q.get('SELECT * FROM communities WHERE id = ?', c.id)
    expect([row.created_by, row.verified, Number(row.member_count)]).toEqual([heir.user.id, 0, members + 1])
    expect((await heir.agent.get(`/api/mod/history?community=${c.id}`)).body.entries[0]).toMatchObject({ action: 'owner.changed', targetUser: { id: heir.user.id } })
    expect((await q.all('SELECT title FROM notices WHERE user_id = ?', heir.user.id)).length).toBe(2)
    expect((await answer(r.body.handover, true)).status).toBe(409)
    expect((await heir.agent.get(`/api/handovers/community/${c.id}`)).body.handovers).toHaveLength(1)
    expect((await other.agent.get(`/api/handovers/community/${c.id}`)).status).toBe(404)
    // The old owner can leave now, and can't delete it.
    expect((await owner.agent.delete(`/api/communities/${c.id}`)).status).toBe(403)
    expect((await owner.agent.post(`/api/communities/${c.id}/leave`)).status).toBe(200)
  })
  it('checks who is asking and who is receiving', async () => {
    const b = await biz()
    expect((await offer('business', b.id, { password: 'wrong' })).status).toBe(401)
    expect((await offer('business', b.id, {}, other)).status).toBe(403)
    expect((await offer('business', b.id, { to: owner.user.handle })).status).toBe(400)
    expect((await offer('business', b.id, { to: '@nobody_here_1' })).status).toBe(400)
    expect((await offer('constructor', b.id)).status).toBe(404)
    await heir.agent.post(`/api/users/${owner.user.id}/block`)
    expect((await offer('business', b.id)).status).toBe(400)
    await heir.agent.post(`/api/users/${owner.user.id}/block`)
    await heir.agent.patch('/api/auth/me').send({ settings: { who: { invites: 'nobody' } } })
    expect((await offer('business', b.id)).status).toBe(403)
  })
  it('a business page: declined, taken back, run out, then accepted', async () => {
    const b = await biz()
    const one = (await offer('business', b.id)).body.handover
    expect((await answer(one, false)).body.handover.status).toBe('declined')
    const two = (await offer('business', b.id)).body.handover
    expect((await owner.agent.post(`/api/handovers/${two.id}/cancel`)).body.handover.status).toBe('cancelled')
    expect((await answer(two, true)).status).toBe(409)
    const three = (await offer('business', b.id)).body.handover
    await q.run('UPDATE handovers SET expires_at = ? WHERE id = ?', Date.now() - 1, three.id)
    expect((await answer(three, true)).status).toBe(409)
    await heir.agent.post(`/api/businesses/${b.id}/follow`)
    const four = (await offer('business', b.id)).body.handover
    expect((await answer(four, true)).body.handover.status).toBe('done')
    const seen = (await heir.agent.get(`/api/businesses/${b.id}`)).body.business
    expect([seen.isOwner, seen.followers]).toEqual([true, 0])
    expect((await owner.agent.get(`/api/businesses/${b.id}`)).body.business.canManage).toBe(false)
    expect((await heir.agent.get('/api/handovers')).body.handovers.map((h) => h.status)).toEqual(['done', 'expired', 'cancelled', 'declined'])
  })
  it('two answers at once move it once', async () => {
    const b = await biz()
    const h = (await offer('business', b.id)).body.handover
    const both = await Promise.all([answer(h, true), answer(h, true)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
  })
  it('no room for another one', async () => {
    const b = await biz()
    const h = (await offer('business', b.id)).body.handover
    const most = 40
    for (let i = 0; i < most; i++) await q.run("INSERT INTO businesses (id, owner_id, name, created_at) VALUES (?, ?, 'x', 1)", `bx-${heir.user.id}-${i}`, heir.user.id)
    expect((await answer(h, true)).status).toBe(403)
    expect((await q.get('SELECT owner_id FROM businesses WHERE id = ?', b.id)).owner_id).toBe(owner.user.id)
  })
})

describe('with tickets sold', () => {
  it('the team decides, and someone in it can’t decide their own', async () => {
    const ev = await event()
    await ticket(ev)
    const h = (await offer('event', ev.id, { stay: true })).body.handover
    const yes = (await answer(h, true)).body.handover
    expect(yes.status).toBe('review'); expect(yes.reasons[0]).toContain('1 ticket')
    const creator = async () => (await q.get('SELECT creator_id FROM events WHERE id = ?', ev.id)).creator_id
    expect(await creator()).toBe(owner.user.id)
    expect((await heir.agent.post(`/api/admin/handovers/${h.id}`).send({ allow: true })).status).toBe(403)
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', heir.user.id)
    expect((await heir.agent.post(`/api/admin/handovers/${h.id}`).send({ allow: true })).status).toBe(403)
    expect((await admin.agent.post(`/api/admin/handovers/${h.id}`).send({ allow: false })).status).toBe(400)
    expect((await admin.agent.get('/api/admin/handovers')).body.handovers[0].status).toBe('review')
    expect((await admin.agent.post(`/api/admin/handovers/${h.id}`).send({ allow: true, note: 'Checked with both' })).body.handover.status).toBe('done')
    expect(await creator()).toBe(heir.user.id)
    expect((await q.get('SELECT role FROM event_hosts WHERE event_id = ? AND user_id = ?', ev.id, owner.user.id)).role).toBe('cohost')
    expect((await admin.agent.post(`/api/admin/handovers/${h.id}`).send({ allow: true })).status).toBe(409)
    // Money already paid stays with whoever it was paid to.
    expect((await q.get('SELECT payee_id FROM purchases WHERE item_id = ?', ev.id)).payee_id).toBe(owner.user.id)
  })
  it('refused: both hear why and nothing moves', async () => {
    const ev = await event(); await ticket(ev)
    const h = (await offer('event', ev.id)).body.handover
    await answer(h, true)
    expect((await admin.agent.post(`/api/admin/handovers/${h.id}`).send({ allow: false, note: 'Refund the tickets first' })).body.handover.status).toBe('refused')
    for (const who of [owner, heir]) expect((await q.all('SELECT body FROM notices WHERE user_id = ?', who.user.id)).some((n) => n.body.includes('Refund the tickets'))).toBe(true)
  })
})

describe('deleting an account', () => {
  it('passes on what others help run, and closes open offers', async () => {
    const b = await biz(); const alone = await biz(); const ev = await event()
    await q.run('INSERT INTO business_team (business_id, user_id, created_at) VALUES (?, ?, 1)', b.id, heir.user.id)
    await owner.agent.post(`/api/events/${ev.id}/hosts`).send({ handle: heir.user.handle, role: 'cohost' })
    await offer('business', alone.id)
    expect((await owner.agent.delete('/api/auth/me').send({ password: owner.password })).status).toBe(200)
    expect((await q.get('SELECT owner_id FROM businesses WHERE id = ?', b.id)).owner_id).toBe(heir.user.id)
    expect(await q.get('SELECT 1 AS x FROM businesses WHERE id = ?', alone.id)).toBeFalsy()
    expect((await q.get('SELECT creator_id FROM events WHERE id = ?', ev.id)).creator_id).toBe(heir.user.id)
    expect((await heir.agent.get('/api/handovers')).body.handovers.map((h) => h.status).sort()).toEqual(['cancelled', 'passed', 'passed'])
  })
})
