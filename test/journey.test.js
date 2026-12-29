// VOIDAJ Journey (Nuel, Dec 27; server/journey.js).
import crypto from 'crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { signUp, createCommunity, app, request } from './helpers.js'
import q, { ladderFor, inbox } from '../server/db.js'
import { settle } from '../server/journey.js'
import { useCredit, giveBack } from '../server/journey-credits.js'
import { forgetPlans } from '../server/plans.js'
import { FIRST_LEVELS, FIRST_ACHIEVEMENTS, FIRST_REWARDS, FIRST_RULES } from '../src/journeyKinds.js'

const DAY = 86400000
let boss, town
beforeAll(async () => {
  boss = await signUp('Boss Bola')
  await q.run('UPDATE users SET is_admin = 1, is_founder = 1 WHERE id = ?', boss.user.id)
  town = (await createCommunity(boss.agent)).id
})
const save = (part, value) => boss.agent.put(`/api/admin/journey/${part}`).send({ value })
beforeEach(async () => { await q.run("DELETE FROM site_settings WHERE id = 'journey'"); await save('rules', FIRST_RULES).expect(200) })
afterAll(async () => { await q.run("DELETE FROM site_settings WHERE id = 'journey'"); await q.run("DELETE FROM plan_settings WHERE id = '_limits'"); forgetPlans() })

const mine = async (p) => (await p.agent.get('/api/me/journey')).body
// Someone invited by `by`, straight into the database.
async function guest(by, { joined = true, email, ip, agent = 'Phone', days = 1 } = {}) {
  const id = `u-g-${crypto.randomUUID().slice(0, 10)}`
  const at = Date.now() - days * DAY
  await q.run('INSERT INTO users (id, email, name, handle, created_at, referred_by, email_confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, email || `${id}@example.com`, 'Guest', `@${id.replace(/-/g, '_')}`, at, by.user.id, at)
  if (joined) await q.run("INSERT INTO memberships (user_id, community_id, role, created_at) VALUES (?, ?, 'member', ?)", id, town, at + 1000)
  if (ip) await signedIn(id, ip, agent)
  return id
}
const signedIn = (id, ip, agent) => q.run('INSERT INTO login_events (id, user_id, at, user_agent, ip) VALUES (?, ?, ?, ?, ?)', crypto.randomUUID(), id, Date.now(), agent, ip)
const reward = (r) => ({ id: 'r-test', name: 'Test reward', on: true, way: 'campaign', ends: Date.now() + 5 * DAY, days: 0, ...r })
const only = (...r) => save('rewards', r.map(reward)).expect(200)
const claim = (p, id) => p.agent.post(`/api/me/journey/claim/${id}`)
const look = async (p) => (await p.agent.get('/api/auth/me')).body.user

describe('levels', () => {
  it('open by counted invites or by points, whichever is further', () => {
    expect(FIRST_LEVELS.map((l) => [l.name, l.invites])).toEqual([['Explorer', 0], ['Resident', 5], ['Neighbour', 15], ['Local Voice', 30], ['Connector', 50], ['Pioneer', 100], ['Ambassador', 250]])
    expect(ladderFor(0, 0).level.name).toBe('Explorer'); expect(ladderFor(0, 5).level.name).toBe('Resident'); expect(ladderFor(0, 100).level.name).toBe('Pioneer')
    expect(ladderFor(200, 5).level.name).toBe('Local Voice'); expect(ladderFor(0, 250).level.name).toBe('Ambassador'); expect(ladderFor(2600, 0).level.name).toBe('Ambassador II')
    expect(ladderFor(0, 250).next.at).toBeGreaterThan(2000)
  })
  it('founders change them, and the older unlocks follow', async () => {
    const levels = FIRST_LEVELS.map((l, i) => (i === 1 ? { ...l, name: 'Settler', invites: 2 } : l))
    expect((await save('levels', levels)).body.levels[1]).toMatchObject({ name: 'Settler', invites: 2 })
    expect((await request(app).get('/api/unlocks')).body.tiers[0]).toMatchObject({ name: 'Settler', friends: 2 })
    const p = await signUp('Two Friends'); await guest(p); await guest(p)
    expect(await mine(p)).toMatchObject({ level: { name: 'Settler' }, invites: { counted: 2 } })
    expect((await save('levels', levels.slice(0, 4))).status).toBe(400)
    expect((await save('levels', levels.map((l, i) => (i === 3 ? { ...l, invites: 15 } : l)))).body.error).toMatch(/Local Voice has to need more/)
    expect((await save('levels', FIRST_LEVELS.slice(0, 6))).body.error).toMatch(/Starlight frame/)
  })
  it('only founders change anything', async () => {
    const p = await signUp('Admin Only'); await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', p.user.id)
    expect((await p.agent.put('/api/admin/journey/rules').send({ value: FIRST_RULES })).status).toBe(403)
    expect((await p.agent.post(`/api/admin/journey/person/${boss.user.id}`).send({ do: 'give', id: 'frame-ocean', reason: 'because I can' })).status).toBe(403)
    const m = await signUp('Member'); expect((await m.agent.get('/api/admin/journey')).status).toBe(403)
    expect((await save('nonsense', [])).status).toBe(404); expect((await save('constructor', [])).status).toBe(404)
  })
})

describe('invites', () => {
  it('count once someone has joined in, as founders set it', async () => {
    const p = await signUp('Inviter'); await guest(p); await guest(p, { joined: false }); await guest(p, { joined: false, days: 9 })
    expect((await mine(p)).invites.people.map((x) => x.state).sort()).toEqual(['counted', 'late', 'waiting'])
    await save('rules', { ...FIRST_RULES, need: 2 }).expect(200)
    expect((await mine(p)).invites.counted).toBe(0)
    expect((await save('rules', { ...FIRST_RULES, does: [] })).status).toBe(400)
  })
  it('holds one that looks like their own second account, until the team decides', async () => {
    expect(inbox('Ada.Ade+two@gmail.com')).toBe('adaade@gmail.com'); expect(inbox('a.b+x@work.com')).toBe('a.b@work.com')
    const p = await signUp('Sneaky'); await signedIn(p.user.id, '102.89.1.1', 'Phone')
    const same = await guest(p, { ip: '102.89.1.1' })
    const [n, host] = p.email.split('@'); const plus = await guest(p, { email: `${n}+two@${host}` })
    await guest(p, { ip: '102.89.1.1', agent: 'Another phone' }) // same wifi, own phone: fine
    let m = await mine(p)
    expect(m.invites).toMatchObject({ counted: 1 }); expect(m.invites.people.find((x) => x.id === same).state).toBe('checking')
    expect(JSON.stringify(m)).not.toMatch(/"device"|"inbox"|burst/) // never says what gave it away
    const held = (await boss.agent.get('/api/admin/journey')).body.held.filter((h) => h.inviter.id === p.user.id)
    expect(Object.fromEntries(held.map((h) => [h.id, h.flags]))).toEqual({ [same]: ['device'], [plus]: ['inbox'] })
    expect((await boss.agent.post(`/api/admin/journey/invites/${plus}`).send({ ok: false })).status).toBe(400)
    await boss.agent.post(`/api/admin/journey/invites/${plus}`).send({ ok: false, reason: 'The same person twice' }).expect(200)
    await boss.agent.post(`/api/admin/journey/invites/${same}`).send({ ok: true }).expect(200)
    m = await mine(p)
    expect(m.invites.counted).toBe(2); expect(m.invites.people.find((x) => x.id === plus)).toMatchObject({ state: 'refused', reason: 'The same person twice' })
  })
  it('holds a crowd that signed up from one place', async () => {
    const p = await signUp('Crowd'); for (let i = 0; i < 6; i++) await guest(p, { ip: '41.1.1.9', agent: `Phone ${i}` })
    expect((await mine(p)).invites.counted).toBe(0)
    await q.run('DELETE FROM invite_checks WHERE inviter_id = ?', p.user.id); await save('rules', { ...FIRST_RULES, check: false }).expect(200)
    expect((await mine(p)).invites.counted).toBe(6)
  })
  it('nobody can invite themselves', async () => {
    const p = await signUp('Self'); await p.agent.put('/api/me/age').send({ over16: true, ref: p.user.id })
    expect((await q.get('SELECT referred_by FROM users WHERE id = ?', p.user.id)).referred_by).toBeNull()
  })
})

describe('achievements', () => {
  it('count what people really did, add points, and are kept', async () => {
    const p = await signUp('Doer')
    expect((await mine(p)).achievements).toHaveLength(FIRST_ACHIEVEMENTS.length) // every count works
    await q.run(`UPDATE users SET photo = 'x', bio = 'I fix old radios', interests = '["music"]', city = 'Jos' WHERE id = ?`, p.user.id)
    const m = await mine(p)
    expect(m.achievements.find((a) => a.id === 'all-set')).toMatchObject({ count: 4, earnedAt: expect.any(Number) }); expect(m.points).toBe(10)
    await q.run("UPDATE users SET photo = '' WHERE id = ?", p.user.id)
    expect((await mine(p)).achievements.find((a) => a.id === 'all-set').earnedAt).toBeTruthy()
    expect((await p.agent.get('/api/users/me/journey')).body.badges.map((b) => b.id)).toContain('j-all-set')
  })
  it('ten takes on one person’s posts are still one person', async () => {
    const a = await signUp('Writer'), p = await signUp('Chatty')
    for (const who of [a, p]) await who.agent.post(`/api/communities/${town}/join`)
    const post = (await a.agent.post('/api/posts').send({ communityId: town, title: 'Morning all', body: 'How are we?' })).body.post
    for (let i = 0; i < 4; i++) await p.agent.post(`/api/posts/${post.id}/comments`).send({ body: `Fine thanks ${i}` })
    expect((await mine(p)).achievements.find((x) => x.id === 'good-company').count).toBe(1)
  })
  it('founders add one, and one a reward needs can’t go', async () => {
    const own = { name: 'Two homes', group: 'community', how: 'Be in one', measure: 'communities', target: 1, points: 30, style: 'blue' }
    const r = await save('achievements', [...FIRST_ACHIEVEMENTS, own])
    expect(r.body.achievements.at(-1)).toMatchObject({ id: 'two-homes', on: true })
    const p = await signUp('Settled'); await q.run("INSERT INTO memberships (user_id, community_id, role, created_at) VALUES (?, ?, 'member', ?)", p.user.id, town, Date.now() - 5 * DAY)
    expect((await mine(p)).level.name).toBe('Resident') // 30 points, no invites
    expect((await save('achievements', FIRST_ACHIEVEMENTS.filter((a) => a.id !== 'helping-hand'))).status).toBe(409)
    expect((await save('achievements', [{ ...own, measure: 'logins' }])).status).toBe(400)
  })
})

describe('rewards', () => {
  it('a level’s frame is claimed once, worn, and taken off', async () => {
    const p = await signUp('Framed'); for (let i = 0; i < 5; i++) await guest(p)
    const [g] = (await mine(p)).grants
    expect(g).toMatchObject({ rewardId: 'frame-ocean', status: 'ready' }); expect((await look(p)).ring).toBeUndefined()
    const both = await Promise.all([claim(p, g.id), claim(p, g.id)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]); expect((await look(p)).ring).toBe('ocean')
    expect((await p.agent.put('/api/me/journey/frame').send({ id: 'sunset' })).status).toBe(400)
    await p.agent.put('/api/me/journey/frame').send({ id: '' }).expect(200); expect((await look(p)).ring).toBeUndefined()
    await p.agent.put('/api/me/journey/frame').send({ id: 'ocean' }).expect(200); expect((await look(p)).ring).toBe('ocean')
    const o = await signUp('Other'); expect((await claim(o, g.id)).status).toBe(404)
  })
  it('a tool for some days works, then ends by itself', async () => {
    await only({ type: 'tool', of: 'chatStyles', days: 7 })
    const p = await signUp('Tooled'); const [g] = (await mine(p)).grants
    expect((await look(p)).planGives.chatStyles).toBeFalsy()
    await claim(p, g.id).expect(200); expect((await look(p)).planGives.chatStyles).toBe(true); expect((await look(p)).plus).toBeUndefined()
    await q.run('UPDATE journey_grants SET until = 5 WHERE id = ?', g.id); await settle(p.user.id)
    expect((await look(p)).planGives.chatStyles).toBeFalsy(); expect((await mine(p)).grants[0].status).toBe('expired')
  })
  it('room for one more adds to the limit, and taking it back closes nothing', async () => {
    await only({ type: 'room', of: 'communities', amount: 1, days: 0 })
    const p = await signUp('Roomy'); const [g] = (await mine(p)).grants
    expect((await claim(p, g.id)).body).toMatchObject({ code: 'keep' }) // no limits on yet
    await q.run("INSERT INTO plan_settings (id, on_sale) VALUES ('_limits', 1) ON CONFLICT (id) DO UPDATE SET on_sale = 1"); forgetPlans()
    try {
      const { entitlementsFor } = await import('../server/plans.js')
      const room = async () => (await entitlementsFor(await q.get('SELECT * FROM users WHERE id = ?', p.user.id))).communities
      const was = await room(); await claim(p, g.id).expect(200); expect(await room()).toBe(was + 1)
      const c = await createCommunity(p.agent)
      await boss.agent.post(`/api/admin/journey/person/${p.user.id}`).send({ do: 'take', id: g.id, reason: 'Given by mistake' }).expect(200)
      expect(await room()).toBe(was); expect((await p.agent.get(`/api/communities/${c.id}`)).status).toBe(200)
      expect((await mine(p)).grants[0]).toMatchObject({ status: 'revoked', reason: 'Given by mistake' }); expect((await claim(p, g.id)).status).toBe(409)
    } finally { await q.run("DELETE FROM plan_settings WHERE id = '_limits'"); forgetPlans() }
  })
  it('a credit is used once, even twice at the same moment', async () => {
    await only({ type: 'keep', uses: 1 })
    const p = await signUp('Keeper'); const [g] = (await mine(p)).grants
    const post = (await p.agent.post('/api/posts').send({ title: 'Stay up', body: 'Please', audience: 'public' })).body.post
    expect((await p.agent.post(`/api/posts/${post.id}/renew`)).status).toBe(403)
    await claim(p, g.id).expect(200)
    const both = await Promise.all([1, 2].map(() => p.agent.post(`/api/posts/${post.id}/renew`)))
    expect(both.map((r) => r.status).sort()).toEqual([200, 403]); expect((await mine(p)).grants[0]).toMatchObject({ status: 'used', used: 1 })
    await giveBack(g.id); expect((await mine(p)).grants[0]).toMatchObject({ status: 'active', used: 0, usedOn: [] })
    expect(await useCredit(p.user.id, 'promo', 'x')).toBeNull()
  })
  it('a free bump moves the listing up', async () => {
    await only({ type: 'bump', uses: 1 })
    const p = await signUp('Bumper'); const [g] = (await mine(p)).grants; await claim(p, g.id).expect(200)
    const job = (await p.agent.post('/api/jobs').send({ title: 'Paint a gate', category: 'other', description: 'One gate, two coats of paint.', area: 'Yaba', city: 'Lagos', budget: '5000' })).body.job
    expect((await p.agent.post(`/api/jobs/${job.id}/bump`).send({ reward: true })).body).toMatchObject({ bumped: true })
    expect((await p.agent.post(`/api/jobs/${job.id}/bump`).send({ reward: true })).status).toBe(409)
  })
  it('keeps to dates, how many there are, and whether it’s on', async () => {
    expect((await save('rewards', [reward({ type: 'keep', uses: 1, ends: 0 })])).body.error).toMatch(/end date/)
    await only({ id: 'r-few', type: 'keep', uses: 1, most: 1 })
    const a = await signUp('First'), b = await signUp('Second')
    const [ga] = (await mine(a)).grants, [gb] = (await mine(b)).grants
    const both = await Promise.all([claim(a, ga.id), claim(b, gb.id)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    const c = await signUp('Third'); const [gc] = (await mine(c)).grants
    await only({ id: 'r-few', type: 'keep', uses: 1, on: false }); expect((await claim(c, gc.id)).body.error).toMatch(/isn’t being given/)
    await only({ type: 'keep', uses: 1, starts: Date.now() + DAY }); expect((await mine(await signUp('Early'))).grants).toEqual([])
  })
  it('the team gives one with a reason, and can pause someone’s rewards', async () => {
    await only({ type: 'frame', of: 'emerald', way: 'gift', on: false })
    const p = await signUp('Gifted'); expect((await mine(p)).rewards).toEqual([])
    const act = (b) => boss.agent.post(`/api/admin/journey/person/${p.user.id}`).send(b)
    expect((await act({ do: 'give', id: 'r-test' })).status).toBe(400)
    const { body } = await act({ do: 'give', id: 'r-test', reason: 'Helped at the launch' }); const g = body.grants[0]
    await act({ do: 'hold', reason: 'Looking at sign-ups' }).expect(200); expect((await claim(p, g.id)).body.error).toMatch(/Looking at sign-ups/)
    await act({ do: 'release' }).expect(200); await claim(p, g.id).expect(200); expect((await look(p)).ring).toBe('emerald')
    await act({ do: 'take', id: g.id, reason: 'Not theirs after all' }).expect(200); expect((await look(p)).ring).toBeUndefined()
    expect((await q.get("SELECT COUNT(*)::int AS n FROM admin_audit WHERE action LIKE 'journey.%' AND detail LIKE ?", `${p.user.handle}%`)).n).toBe(4)
  })
  it('tells someone once about a new level, and not about old news', async () => {
    const p = await signUp('Climber'); const notices = async () => (await q.all('SELECT title FROM notices WHERE user_id = ?', p.user.id)).map((n) => n.title)
    await settle(p.user.id, { tell: true }); expect(await notices()).toEqual([])
    for (let i = 0; i < 5; i++) await guest(p)
    await settle(p.user.id, { tell: true }); await settle(p.user.id, { tell: true }); expect(await notices()).toEqual(['You’re now a Resident'])
    await p.agent.patch('/api/auth/me').send({ settings: { journeyNews: false } }); for (let i = 0; i < 10; i++) await guest(p)
    await settle(p.user.id, { tell: true }); expect(await notices()).toHaveLength(1)
  })
  it('starts with nothing that costs money switched on', () => {
    expect(FIRST_REWARDS.filter((r) => r.on).every((r) => r.type === 'frame')).toBe(true)
  })
})
