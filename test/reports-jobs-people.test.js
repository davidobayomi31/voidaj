// Reporting jobs and people (Dec 3: "is there anything in place to flag ...
// scam job opportunities ... and identify impersonator accounts?"). These
// go to the VOIDAJ team, not a community's moderators.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'
import { q } from '../server/db.js'

describe('reporting jobs and people', () => {
  it('lets members report a listing or a person, once, and not themselves', async () => {
    const poster = await signUp('Poster')
    const member = await signUp('Member')
    const job = (await poster.agent.post('/api/jobs').send({ title: 'Easy money job', category: 'Moving' })).body.job
    expect((await member.agent.post('/api/reports').send({ targetType: 'job', targetId: job.id, reason: 'Scam or fraud' })).status).toBe(200)
    expect((await member.agent.post('/api/reports').send({ targetType: 'job', targetId: job.id, reason: 'Scam or fraud' })).status).toBe(200)
    expect((await member.agent.post('/api/reports').send({ targetType: 'user', targetId: poster.user.id, reason: 'Fake account or pretending to be someone' })).status).toBe(200)
    expect((await poster.agent.post('/api/reports').send({ targetType: 'job', targetId: job.id })).status).toBe(400)
    expect((await member.agent.post('/api/reports').send({ targetType: 'user', targetId: member.user.id })).status).toBe(400)
    expect((await member.agent.post('/api/reports').send({ targetType: 'user', targetId: 'nobody' })).status).toBe(404)
    const rows = await q.all("SELECT * FROM reports WHERE target_id = ? AND community_id = 'site'", job.id)
    expect(rows.length).toBe(1)
  })

  it('shows admins the reports, and taking a listing down hides it and closes them', async () => {
    const poster = await signUp('Poster2')
    const a = await signUp('Reporter A')
    const b = await signUp('Reporter B')
    const boss = await signUp('Boss')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', boss.user.id)
    const job = (await poster.agent.post('/api/jobs').send({ title: 'Send ₦5k to apply', category: 'Moving' })).body.job
    await a.agent.post('/api/reports').send({ targetType: 'job', targetId: job.id, reason: 'Asks for money up front' })
    await b.agent.post('/api/reports').send({ targetType: 'job', targetId: job.id, reason: 'Scam or fraud' })
    expect((await a.agent.get('/api/admin/reports')).status).toBe(403)
    const groups = (await boss.agent.get('/api/admin/reports')).body.groups
    const g = groups.find((x) => x.targetId === job.id)
    expect(g).toMatchObject({ targetType: 'job', open: true, count: 2 })
    expect(g.target.title).toBe('Send ₦5k to apply')
    expect((await boss.agent.get('/api/admin/overview')).body.waiting.reports).toBeGreaterThanOrEqual(1)
    expect((await boss.agent.post(`/api/admin/reports/${g.reports[0].id}`).send({ action: 'remove_job' })).status).toBe(200)
    const open = (await boss.agent.get('/api/jobs')).body.jobs || []
    expect(open.some((j) => j.id === job.id)).toBe(false)
    const after = (await boss.agent.get('/api/admin/reports')).body.groups.find((x) => x.targetId === job.id)
    expect(after.open).toBe(false)
  })
})
