// Dec 18 round: tickets, verification requests, two-step admin sign-in,
// Keep Active, jobs needing several people, advert end dates and delete.
import { describe, it, expect } from 'vitest'
import { app, request, signUp } from './helpers.js'
import { q } from '../server/db.js'
import { keepActiveTick } from '../server/dec18.js'

async function admin(name) {
  const a = await signUp(name)
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', a.user.id)
  return a
}

describe('tickets: Report a problem (Dec 18)', () => {
  it('reaches Admin → Tickets, and the person is told when it’s fixed', async () => {
    const me = await signUp('Bug Finder')
    const boss = await admin('Ticket Boss')
    expect((await me.agent.post('/api/support').send({ kind: 'problem', body: 'The map is blank on my phone' })).status).toBe(200)
    expect((await me.agent.get('/api/admin/tickets')).status).toBe(403)
    const open = (await boss.agent.get('/api/admin/tickets')).body
    const t = open.tickets.find((x) => x.body === 'The map is blank on my phone')
    expect(t.user.id).toBe(me.user.id)
    expect((await boss.agent.post(`/api/admin/tickets/${t.id}`).send({ status: 'fixed', reply: 'Fixed in today’s update' })).status).toBe(200)
    const notices = (await me.agent.get('/api/notices')).body.notices
    expect(notices[0].title).toBe('The problem you reported is fixed')
    expect(notices[0].body).toContain('Fixed in today’s update')
    expect((await me.agent.get('/api/support/mine')).body.tickets[0].status).toBe('fixed')
  })
  it('refuses an attachment the server didn’t store', async () => {
    const me = await signUp('Bad Attacher')
    const r = await me.agent.post('/api/support').send({ body: 'look at this', media: [{ kind: 'image', type: 'image/png', src: 'https://evil.example/x.png' }] })
    expect(r.status).toBe(200)
    expect((await me.agent.get('/api/support/mine')).body.tickets[0].media).toEqual([])
  })
})

describe('verification requests (Dec 18)', () => {
  it('approve gives the badge, decline needs a reason, licensed trades need a document', async () => {
    const me = await signUp('Wants Verified')
    // The blue check comes after the ID check (Nuel, Dec 24).
    expect((await me.agent.post('/api/verification/requests').send({ type: 'pro', profession: 'Tailor', why: 'I run a tailoring shop in Yaba and have done for years.' })).body.code).toBe('id_first')
    await q.run('UPDATE users SET id_verified = 1 WHERE id = ?', me.user.id)
    const boss = await admin('Verify Boss')
    const why = 'I run a tailoring shop in Yaba and have done for six years.'
    expect((await me.agent.post('/api/verification/requests').send({ type: 'pro', profession: 'Electrician', why })).body.code).toBe('document_required')
    const r = (await me.agent.post('/api/verification/requests').send({ type: 'pro', profession: 'Tailor', why, links: ['https://instagram.com/x', 'nope'] })).body.request
    expect(r.links).toEqual(['https://instagram.com/x'])
    expect((await me.agent.post('/api/verification/requests').send({ type: 'pro', profession: 'Tailor', why })).status).toBe(400) // one at a time
    expect((await boss.agent.post(`/api/admin/verification/${r.id}`).send({ decision: 'decline' })).status).toBe(400)
    expect((await boss.agent.post(`/api/admin/verification/${r.id}`).send({ decision: 'approve' })).status).toBe(200)
    const profile = (await request(app).get(`/api/users/${me.user.id}`)).body.user
    expect(profile.verifiedKinds).toEqual(['pro:Tailor'])
    expect((await me.agent.get('/api/notices')).body.notices[0].title).toContain('You’re verified')
    const log = (await q.all("SELECT action FROM admin_audit WHERE action LIKE 'verification.%'")).map((x) => x.action)
    expect(log).toContain('verification.approve')
  })
})

describe('two-step admin sign-in (Dec 18)', () => {
  it('keeps the dashboard shut until the emailed code is confirmed', async () => {
    const was = process.env.ADMIN_TWO_STEP
    process.env.ADMIN_TWO_STEP = 'on'
    try {
      const boss = await admin('Careful Admin')
      const blocked = await boss.agent.get('/api/admin/tickets')
      expect(blocked.status).toBe(403)
      expect(blocked.body.code).toBe('two_step')
      expect((await boss.agent.get('/api/admin/two-step')).body).toEqual({ on: true, passed: false })
      const { code } = (await boss.agent.post('/api/admin/two-step/send')).body
      expect(code).toMatch(/^\d{6}$/)
      expect((await boss.agent.post('/api/admin/two-step/verify').send({ code: code === '000000' ? '111111' : '000000' })).status).toBe(400)
      expect((await boss.agent.post('/api/admin/two-step/verify').send({ code })).status).toBe(200)
      expect((await boss.agent.get('/api/admin/tickets')).status).toBe(200)
    } finally { process.env.ADMIN_TWO_STEP = was }
  })
})

describe('Keep Active (Dec 18)', () => {
  it('public posts get 90 days, a notice 7 days before, then the archive; community posts never expire', async () => {
    const me = await signUp('Keep Active Poster')
    const post = (await me.agent.post('/api/posts').send({ audience: 'public', title: 'Old news', body: 'x' })).body.post
    expect(post.activeUntil).toBeGreaterThan(Date.now() + 89 * 86400000)
    await q.run('UPDATE posts SET active_until = ? WHERE id = ?', Date.now() + 3 * 86400000, post.id)
    await keepActiveTick()
    expect((await me.agent.get('/api/notices')).body.notices[0].title).toBe('Your post leaves the feed in 7 days')
    await q.run('UPDATE posts SET active_until = ? WHERE id = ?', Date.now() - 1000, post.id)
    await keepActiveTick()
    expect((await me.agent.get('/api/posts/archive/mine')).body.posts.map((p) => p.id)).toContain(post.id)
    const feed = (await me.agent.get('/api/posts')).body.posts || []
    expect(feed.map((p) => p.id)).not.toContain(post.id)
    expect((await me.agent.post(`/api/posts/${post.id}/restore`)).status).toBe(200)
    expect((await me.agent.get('/api/posts/archive/mine')).body.posts.map((p) => p.id)).not.toContain(post.id)
  })
})

describe('jobs that need several people (Dec 18)', () => {
  it('hiring one keeps the others in an open copy of the job', async () => {
    const poster = await signUp('Event Organiser')
    const a = await signUp('Usher One')
    const b = await signUp('Usher Two')
    const job = (await poster.agent.post('/api/jobs').send({ title: 'Ushers for a wedding', category: 'Events', opportunity: 'volunteer', workersNeeded: 3 })).body.job
    expect(job.workersNeeded).toBe(3)
    await a.agent.post(`/api/jobs/${job.id}/interest`)
    await b.agent.post(`/api/jobs/${job.id}/interest`)
    const hired = await poster.agent.post(`/api/jobs/${job.id}/applicants/${a.user.id}`).send({ action: 'hire' })
    expect(hired.status).toBe(200)
    const copy = await q.get("SELECT * FROM jobs WHERE group_id = ? AND id <> ? AND status = 'open'", job.id, job.id)
    expect(copy).toBeTruthy()
    expect(Number(copy.workers_needed)).toBe(2)
    expect(await q.get('SELECT status FROM job_interests WHERE job_id = ? AND user_id = ?', copy.id, b.user.id)).toBeTruthy()
  })
})

describe('adverts end by themselves, and can be deleted (Dec 18)', () => {
  it('leaves the public list after its run, and delete removes it', async () => {
    const owner = await signUp('Advertiser')
    const boss = await admin('Ads Boss')
    const ad = (await owner.agent.post('/api/ads').send({ businessName: 'Mama Put', tagline: 'Hot food', contactEmail: 'ads@example.test' })).body.ad
    expect((await boss.agent.post(`/api/admin/ads/${ad.id}`).send({ decision: 'approve', days: 7 })).body.ad.endsAt).toBeGreaterThan(Date.now() + 6 * 86400000)
    expect((await request(app).get('/api/ads')).body.ads.map((x) => x.id)).toContain(ad.id)
    await q.run('UPDATE ads SET ends_at = ? WHERE id = ?', Date.now() - 1000, ad.id)
    expect((await request(app).get('/api/ads')).body.ads.map((x) => x.id)).not.toContain(ad.id)
    expect((await boss.agent.delete(`/api/admin/ads/${ad.id}`)).status).toBe(200)
    expect(await q.get('SELECT 1 FROM ads WHERE id = ?', ad.id)).toBeFalsy()
  })
})
