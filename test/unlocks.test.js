// Referral unlocks (David, Dec 23; server/unlocks.js): extras that open at
// 5, 15, 30 and 50 active friends, or at the matching citizen level.
// Every other test file runs with REFERRAL_LOCKS=off; this one turns that
// off and switches every lock on, as an admin would (they start off).
import crypto from 'crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { app, request, signUp } from './helpers.js'
import q from '../server/db.js'
import { tierFor, UNLOCK_TIERS, UNLOCK_IDS, LOCKABLE_IDS, lockedMessage } from '../server/unlocks.js'

const DAY = 24 * 60 * 60 * 1000
let before
let communityId
let admin

const allLocks = (on) => Object.fromEntries(LOCKABLE_IDS.map((id) => [id, on]))
const setLocks = (locks) => admin.agent.put('/api/admin/unlocks').send({ locks })

beforeAll(async () => {
  before = process.env.REFERRAL_LOCKS
  // A community for invited friends to join, made while the locks are off.
  process.env.REFERRAL_LOCKS = 'off'
  const { agent } = await signUp('Community Maker')
  communityId = (await agent.post('/api/communities').send({ name: `Friends ${crypto.randomUUID().slice(0, 6)}` })).body.community.id
  process.env.REFERRAL_LOCKS = 'on'
  admin = await signUp('Switch Admin')
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
  await setLocks(allLocks(true)).expect(200)
})
afterAll(async () => {
  await q.run('DELETE FROM unlock_settings')
  process.env.REFERRAL_LOCKS = before
})
afterEach(() => { delete process.env.REQUIRE_EMAIL_CONFIRM })

// Friends straight into the database, so a test can have 50 of them.
// `active` friends joined a community on the day they signed up.
async function addFriends(inviterId, n, { active = true, confirmed = true, joinAfterDays = 0 } = {}) {
  const t = Date.now() - 30 * DAY
  for (let i = 0; i < n; i++) {
    const id = `u-fr-${crypto.randomUUID().slice(0, 12)}`
    await q.run(`INSERT INTO users (id, email, name, handle, title, created_at, referred_by, email_confirmed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, `${id}@example.com`, 'Friend', `@${id.replace(/-/g, '_')}`, 'New citizen of VOIDAJ', t, inviterId, confirmed ? t : null)
    if (active) {
      await q.run("INSERT INTO memberships (user_id, community_id, role, created_at) VALUES (?, ?, 'member', ?)", id, communityId, t + joinAfterDays * DAY)
    }
  }
}

const unlocks = async (agent) => (await agent.get('/api/me/unlocks')).body

describe('the tiers', () => {
  it('opens at 5, 15, 30 and 50 friends, or the matching citizen level', () => {
    expect(UNLOCK_TIERS.map((t) => t.friends)).toEqual([5, 15, 30, 50])
    expect(UNLOCK_TIERS.map((t) => t.name)).toEqual(['Resident', 'Neighbour', 'Local Voice', 'Community Pillar'])
    expect(tierFor({ friends: 4 })).toBe(0)
    expect(tierFor({ friends: 5 })).toBe(1)
    expect(tierFor({ friends: 29 })).toBe(2)
    expect(tierFor({ friends: 50 })).toBe(4)
    // Whichever is further along wins.
    expect(tierFor({ friends: 0, citizenLevel: 3 })).toBe(3)
    expect(tierFor({ friends: 15, citizenLevel: 1 })).toBe(2)
    // City Icon and beyond still means every tier.
    expect(tierFor({ friends: 0, citizenLevel: 9 })).toBe(4)
  })

  it('lists every unlock in a tier, two each', () => {
    expect(UNLOCK_IDS).toEqual(['photo-filters', 'custom-title', 'disappearing-messages', 'status-extras',
      'start-community', 'free-promotion', 'live-first', 'gold-ring'])
  })

  it('shows the tiers to anyone, signed in or not', async () => {
    const res = await request(app).get('/api/unlocks')
    expect(res.status).toBe(200)
    expect(res.body.tiers).toHaveLength(4)
    expect(res.body.tiers[2].unlocks.map((u) => u.id)).toContain('start-community')
  })

  it('says what a locked thing needs', () => {
    const m = lockedMessage('start-community')
    expect(m.locked).toMatchObject({ tier: 3, tierName: 'Local Voice', friends: 30 })
    expect(m.error).toMatch(/30 active friends/)
  })
})

describe('the admin switch', () => {
  afterAll(async () => { await setLocks(allLocks(true)) })

  it('starts with every lock off, so everything is open to everyone', async () => {
    const saved = await q.all('SELECT * FROM unlock_settings')
    await q.run('DELETE FROM unlock_settings')
    try {
      const { agent } = await signUp('Day One Member')
      const u = await unlocks(agent)
      expect(u.anyLocked).toBe(false)
      expect(u.tier).toBe(0)
      expect(u.unlocked).toEqual(LOCKABLE_IDS) // everything but the rewards
      expect(u.tiers[2].unlocks.find((x) => x.id === 'start-community').open).toBe(true)
      expect((await agent.post('/api/communities').send({ name: 'Day One Club' })).status).toBe(200)
      expect((await agent.put('/api/me/custom-title').send({ title: 'Early bird' })).status).toBe(200)
      expect((await request(app).get('/api/unlocks')).body.anyLocked).toBe(false)
      // The gold ring is a reward, not a lock: still Community Pillars only.
      expect((await agent.get('/api/auth/me')).body.user.ring).toBeUndefined()
      const sw = (await admin.agent.get('/api/admin/unlocks')).body
      expect(sw.switches.map((x) => x.id)).toEqual(LOCKABLE_IDS)
      expect(sw.switches.every((x) => x.locked === false)).toBe(true)
    } finally {
      for (const r of saved) await q.run('INSERT INTO unlock_settings (id, locked, updated_by, updated_at) VALUES (?, ?, ?, ?)', r.id, r.locked, r.updated_by, r.updated_at)
    }
  })

  it('switches one lock at a time', async () => {
    const { agent } = await signUp('Partly Locked')
    await setLocks({ ...allLocks(false), 'start-community': true }).expect(200)
    const u = await unlocks(agent)
    expect(u.anyLocked).toBe(true)
    expect(u.unlocked).not.toContain('start-community')
    expect(u.unlocked).toContain('live-first')
    expect((await agent.post('/api/communities').send({ name: 'Still Locked Club' })).status).toBe(403)
    await agent.post(`/api/communities/${communityId}/join`).expect(200)
    const live = await agent.post(`/api/communities/${communityId}/live/start`).send({ title: 'Open mic' })
    expect(live.status).toBe(200)
    await agent.post(`/api/live/${live.body.stream.id}/stop`).expect(200)
  })

  it('switches them all back off at once', async () => {
    const { agent } = await signUp('All Open')
    const res = await setLocks(allLocks(false))
    expect(res.status).toBe(200)
    expect(res.body.switches.every((x) => !x.locked)).toBe(true)
    expect((await agent.post('/api/communities').send({ name: 'Open Again Club' })).status).toBe(200)
  })

  it('is for admins only, and records who switched what', async () => {
    const { agent } = await signUp('Not An Admin')
    expect((await agent.get('/api/admin/unlocks')).status).toBe(403)
    expect((await agent.put('/api/admin/unlocks').send({ locks: { 'start-community': false } })).status).toBe(403)
    expect((await setLocks({ 'gold-ring': true })).status).toBe(400) // a reward has no switch
    await setLocks({ 'live-first': true }).expect(200)
    const row = await q.get("SELECT * FROM admin_audit WHERE action = 'unlocks.switched' AND user_id = ? ORDER BY at DESC LIMIT 1", admin.user.id)
    expect(row.detail).toBe('live-first locked')
  })
})

describe('which friends count', () => {
  it('counts a friend who confirmed their email and joined a community in their first week', async () => {
    const { agent, user } = await signUp('Counter')
    await addFriends(user.id, 2)
    const u = await unlocks(agent)
    expect(u).toMatchObject({ friends: 2, joined: 2, waiting: 0, tier: 0 })
    expect(u.next).toMatchObject({ tier: 1, name: 'Resident', friends: 5, friendsToGo: 3, progress: 40 })
  })

  it('does not count a friend who has done nothing yet', async () => {
    const { agent, user } = await signUp('Idle Inviter')
    await addFriends(user.id, 3, { active: false })
    expect(await unlocks(agent)).toMatchObject({ friends: 0, joined: 3, waiting: 3 })
  })

  it('does not count a friend who only got going after their first week', async () => {
    const { agent, user } = await signUp('Late Inviter')
    await addFriends(user.id, 1, { joinAfterDays: 9 })
    expect(await unlocks(agent)).toMatchObject({ friends: 0, joined: 1 })
  })

  it('counts a friend who signs up from the link, then joins a community', async () => {
    const { agent: inviter, user } = await signUp('Poster Inviter')
    const friend = request.agent(app)
    const reg = await friend.post('/api/auth/register')
      .send({ name: 'New Friend', email: `nf-${crypto.randomUUID().slice(0, 8)}@example.com`, password: 'correct-horse-battery', birthDate: '2000-01-01', ref: user.id })
    expect(reg.status).toBe(200)
    expect(await unlocks(inviter)).toMatchObject({ friends: 0, joined: 1 })
    await friend.post(`/api/communities/${communityId}/join`).expect(200)
    expect(await unlocks(inviter)).toMatchObject({ friends: 1, joined: 1 })
  })

  it('needs a confirmed email where codes can be sent', async () => {
    const { agent, user } = await signUp('Confirm Inviter')
    await addFriends(user.id, 1, { confirmed: false })
    expect((await unlocks(agent)).friends).toBe(1) // codes can't be sent here, so it isn't asked
    process.env.REQUIRE_EMAIL_CONFIRM = '1'
    expect((await unlocks(agent)).friends).toBe(0)
  })

  it('leaves out deleted and suspended friends', async () => {
    const { agent, user } = await signUp('Tidy Inviter')
    await addFriends(user.id, 3)
    const ids = (await q.all('SELECT id FROM users WHERE referred_by = ? ORDER BY id', user.id)).map((r) => r.id)
    await q.run('UPDATE users SET deleted_at = ? WHERE id = ?', Date.now(), ids[0])
    await q.run('UPDATE users SET suspended_at = ? WHERE id = ?', Date.now(), ids[1])
    expect((await unlocks(agent)).friends).toBe(1)
  })

  it('gives citizen points only for active friends', async () => {
    const { agent, user } = await signUp('Points Inviter')
    const start = (await agent.get(`/api/users/${user.id}/journey`)).body.points
    await addFriends(user.id, 2, { active: false })
    expect((await agent.get(`/api/users/${user.id}/journey`)).body.points).toBe(start)
    await addFriends(user.id, 1)
    expect((await agent.get(`/api/users/${user.id}/journey`)).body.points).toBe(start + 10)
  })
})

describe('what each tier unlocks', () => {
  it('keeps starting a community locked until Local Voice, but joining stays open', async () => {
    const { agent, user } = await signUp('Would-be Founder')
    const locked = await agent.post('/api/communities').send({ name: 'Too Early Club' })
    expect(locked.status).toBe(403)
    expect(locked.body.locked).toMatchObject({ id: 'start-community', tier: 3 })
    await agent.post(`/api/communities/${communityId}/join`).expect(200)

    await addFriends(user.id, 30)
    const u = await unlocks(agent)
    expect(u.tier).toBe(3)
    expect(u.unlocked).toContain('start-community')
    expect(u.tiers.map((t) => t.unlocked)).toEqual([true, true, true, false])
    expect((await agent.post('/api/communities').send({ name: 'Earned It Club' })).status).toBe(200)
  })

  it('opens at the matching citizen level without any friends', async () => {
    const { agent, user } = await signUp('Climber')
    // 220 points: Local Voice (200) from taking part, no friends at all.
    for (let i = 0; i < 44; i++) {
      await q.run("INSERT INTO posts (id, community_id, author_id, title, body, media, audience, created_at) VALUES (?, ?, ?, 'p', '', '[]', 'community', ?)",
        `p-cl-${crypto.randomUUID().slice(0, 12)}`, communityId, user.id, Date.now())
    }
    const u = await unlocks(agent)
    expect(u).toMatchObject({ friends: 0, citizenLevel: 3, citizenLevelName: 'Local Voice', tier: 3 })
    expect(u.tiers[2]).toMatchObject({ byLevel: true, byFriends: false, unlocked: true })
    expect((await agent.post('/api/communities').send({ name: 'Climbed Club' })).status).toBe(200)
  })

  it('unlocks a custom profile title at Resident', async () => {
    const { agent, user } = await signUp('Title Seeker')
    expect((await agent.put('/api/me/custom-title').send({ title: 'Yaba foodie' })).status).toBe(403)
    await addFriends(user.id, 5)
    const res = await agent.put('/api/me/custom-title').send({ title: '  Yaba   foodie  ' })
    expect(res.status).toBe(200)
    expect(res.body.customTitle).toBe('Yaba foodie')
    expect((await request(app).get(`/api/users/${user.id}`)).body.user.customTitle).toBe('Yaba foodie')
    expect((await agent.put('/api/me/custom-title').send({ title: 'x' })).status).toBe(400)
    expect((await agent.put('/api/me/custom-title').send({ title: '' })).body.customTitle).toBe('')
  })

  it('unlocks disappearing messages at Neighbour, gone for both people after a day', async () => {
    const ada = await signUp('Ada Vanish')
    const bo = await signUp('Bo Vanish')
    const timer = (who, other, seconds) => who.agent.post(`/api/messages/${other.user.id}/vanish`).send({ seconds })
    const locked = await timer(ada, bo, 86400)
    expect(locked.status).toBe(403)
    expect(locked.body.locked).toMatchObject({ id: 'disappearing-messages', tier: 2 })

    await addFriends(ada.user.id, 15)
    expect((await timer(ada, bo, 86400)).body.vanish).toBe(86400)
    const sent = await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: 'secret' })
    expect(sent.status).toBe(200)
    expect(sent.body.message.expiresAt - sent.body.message.createdAt).toBe(DAY)
    // Bo hasn't unlocked it, but can still switch the timer off.
    expect((await timer(bo, ada, 604800)).status).toBe(403)
    expect((await timer(bo, ada, 0)).body.vanish).toBe(0)
    await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: 'plain' }).expect(200)
    expect((await bo.agent.get(`/api/messages/${ada.user.id}`)).body.messages.map((m) => m.body)).toEqual(['secret', 'plain'])

    // A day later the disappearing one has gone; the ordinary one stays.
    await q.run('UPDATE dm_messages SET expires_at = ? WHERE id = ?', Date.now() - 1, sent.body.message.id)
    expect((await bo.agent.get(`/api/messages/${ada.user.id}`)).body.messages.map((m) => m.body)).toEqual(['plain'])
    expect(await q.get('SELECT 1 FROM dm_messages WHERE id = ?', sent.body.message.id)).toBeUndefined()
  })

  it('unlocks 48-hour statuses at Neighbour', async () => {
    const { agent, user } = await signUp('Status Fan')
    const bg = 'linear-gradient(135deg, #3B82F6, #8B5CF6)'
    expect((await agent.post('/api/statuses').send({ text: 'two days', keepFor: 48 })).status).toBe(403)
    const day = await agent.post('/api/statuses').send({ text: 'one day', bg })
    expect(day.status).toBe(200)
    await addFriends(user.id, 15)
    const two = await agent.post('/api/statuses').send({ text: 'two days', keepFor: 48 })
    expect(two.status).toBe(200)
    const row = await q.get('SELECT created_at, expires_at FROM statuses WHERE id = ?', two.body.id)
    expect(Number(row.expires_at) - Number(row.created_at)).toBe(2 * DAY)
    // The whole background is kept, last colour included.
    expect((await q.get('SELECT bg FROM statuses WHERE id = ?', day.body.id)).bg).toBe(bg)
  })

  it('lets only Community Pillars host Live, and gives them a gold ring', async () => {
    const { agent, user } = await signUp('Live Host')
    await agent.post(`/api/communities/${communityId}/join`).expect(200)
    const early = await agent.post(`/api/communities/${communityId}/live/start`).send({ title: 'Hello' })
    expect(early.status).toBe(403)
    expect(early.body.locked.id).toBe('live-first')
    expect((await agent.get('/api/auth/me')).body.user.ring).toBeUndefined()

    await addFriends(user.id, 50)
    expect((await unlocks(agent)).tier).toBe(4)
    expect((await agent.get('/api/auth/me')).body.user.ring).toBe('gold')
    const live = await agent.post(`/api/communities/${communityId}/live/start`).send({ title: 'Hello' })
    expect(live.status).toBe(200)
    await agent.post(`/api/live/${live.body.stream.id}/stop`).expect(200)
  })

  it('opens everything for admins, so the team can try each one', async () => {
    const { agent, user } = await signUp('Team Member')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', user.id)
    const u = await unlocks(agent)
    expect(u.everything).toBe(true)
    expect(u.unlocked).toEqual(UNLOCK_IDS)
    expect((await agent.post('/api/communities').send({ name: 'Team Club' })).status).toBe(200)
  })

  it('opens everything when REFERRAL_LOCKS is off', async () => {
    const { agent } = await signUp('Unlocked Tester')
    process.env.REFERRAL_LOCKS = 'off'
    try {
      expect((await agent.post('/api/communities').send({ name: 'Open Club' })).status).toBe(200)
    } finally { process.env.REFERRAL_LOCKS = 'on' }
  })

  it('needs you signed in to see where you stand', async () => {
    expect((await request(app).get('/api/me/unlocks')).status).toBe(401)
  })
})
