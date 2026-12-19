// The Founder Dashboard (Nuel's spec, Dec 3): admins see the numbers,
// only founders see or change the money, and money changes are audited.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'
import { q } from '../server/db.js'
import { financeSummary, cleanFinanceEntry, periodOf } from '../server/founder.js'

async function admin(name, founder = false) {
  const a = await signUp(name)
  await q.run('UPDATE users SET is_admin = 1, is_founder = ? WHERE id = ?', founder ? 1 : 0, a.user.id)
  return a
}

describe('Founder Dashboard', () => {
  it('lets the developer see the money but not change it (Dec 18)', async () => {
    const f = await admin('Money Founder', true)
    const dev = await admin('The Developer')
    expect((await dev.agent.get('/api/admin/finance')).status).toBe(403)
    expect((await dev.agent.post(`/api/admin/access/${f.user.id}/dev`).send({ dev: true })).status).toBe(403) // only founders grant it
    expect((await f.agent.post(`/api/admin/access/${dev.user.id}/dev`).send({ dev: true })).body.dev).toBe(true)
    const r = (await dev.agent.get('/api/admin/founder?days=30')).body
    expect(r.founder).toBe(false)
    expect(r.seesMoney).toBe(true)
    expect(r.money).not.toBeNull()
    expect((await dev.agent.get('/api/admin/finance?days=30')).status).toBe(200)
    expect((await dev.agent.get('/api/admin/finance.csv')).status).toBe(200)
    expect((await dev.agent.post('/api/admin/finance').send({ kind: 'expense', category: 'hosting', amount: 5000 })).status).toBe(403)
    const access = (await f.agent.get('/api/admin/access')).body
    expect(access.admins.find((a) => a.id === dev.user.id).dev).toBe(true)
    expect(access.audit.map((a) => a.action)).toContain('access.grant_dev')
  })

  it('is admins only, and counts real activity in the period', async () => {
    const someone = await signUp('Member')
    expect((await someone.agent.get('/api/admin/founder')).status).toBe(403)
    await someone.agent.post('/api/posts').send({ audience: 'public', body: 'Hello VOIDAJ' })
    const boss = await admin('Boss')
    const r = await boss.agent.get('/api/admin/founder?days=7')
    expect(r.status).toBe(200)
    expect(r.body.period.label).toBe('Last 7 days')
    expect(r.body.overview.totalUsers).toBeGreaterThan(0)
    expect(r.body.engagement.posts.value).toBeGreaterThan(0)
    expect(r.body.users.monthlyActive).toBeGreaterThan(0)
    // Not a founder: no money on the overview, and no finance records.
    expect(r.body.founder).toBe(false)
    expect(r.body.money).toBeNull()
    expect((await boss.agent.get('/api/admin/finance')).status).toBe(403)
    expect((await boss.agent.post('/api/admin/finance').send({ kind: 'expense', category: 'hosting', amount: 5000 })).status).toBe(403)
  })

  it('lets a founder record money, keeps profit apart from cash, and audits it', async () => {
    const f = await admin('Founder', true)
    const add = (b) => f.agent.post('/api/admin/finance').send({ date: new Date().toISOString().slice(0, 10), ...b })
    expect((await add({ kind: 'revenue', category: 'advertising', amount: '150,000' })).status).toBe(200)
    expect((await add({ kind: 'revenue', category: 'promotions', amount: 20000, settled: false })).status).toBe(200)
    expect((await add({ kind: 'expense', category: 'hosting', amount: 30000 })).status).toBe(200)
    expect((await add({ kind: 'expense', category: 'developers', amount: 50000, settled: false })).status).toBe(200)
    expect((await add({ kind: 'expense', category: 'hosting', amount: -4 })).status).toBe(400)
    const fin = (await f.agent.get('/api/admin/finance?days=30')).body
    expect(fin.summary.grossRevenue).toBe(170000)
    expect(fin.summary.totalExpenses).toBe(80000)
    expect(fin.summary.operatingResult).toBe(90000)
    // Cash: only what actually came in and went out.
    expect(fin.summary.cashReceived).toBe(150000)
    expect(fin.summary.cashPaid).toBe(30000)
    expect(fin.summary.availableFunds).toBe(120000)
    expect(fin.summary.outstandingObligations).toBe(50000)
    const over = (await f.agent.get('/api/admin/founder?days=30')).body
    expect(over.founder).toBe(true)
    expect(over.money.adRevenue.value).toBe(150000)
    const csv = await f.agent.get('/api/admin/finance.csv')
    expect(csv.status).toBe(200)
    expect(csv.text).toContain('Hosting and servers')
    const access = (await f.agent.get('/api/admin/access')).body
    expect(access.audit.map((a) => a.action)).toEqual(expect.arrayContaining(['finance.add', 'export.finance']))
  })

  it('only a founder can give founder access, and not to themselves', async () => {
    const f = await admin('Founder2', true)
    const other = await admin('Admin2')
    expect((await other.agent.post(`/api/admin/access/${f.user.id}`).send({ founder: false })).status).toBe(403)
    expect((await f.agent.post(`/api/admin/access/${f.user.id}`).send({ founder: false })).status).toBe(400)
    expect((await f.agent.post(`/api/admin/access/${other.user.id}`).send({ founder: true })).body.founder).toBe(true)
    expect((await other.agent.get('/api/admin/finance')).status).toBe(200)
  })

  it('records meaningful actions, never content', async () => {
    const a = await signUp('Tracker')
    await a.agent.post('/api/posts').send({ audience: 'public', body: 'secret words here' })
    await new Promise((r) => setTimeout(r, 50))
    const rows = await q.all("SELECT * FROM analytics_events WHERE user_id = ? AND name = 'post_published'", a.user.id)
    expect(rows.length).toBe(1)
    expect(JSON.stringify(rows)).not.toContain('secret')
    expect((await a.agent.post('/api/track').send({ name: 'stash_created' })).status).toBe(200)
    expect((await a.agent.post('/api/track').send({ name: 'drop_tables' })).status).toBe(400)
  })

  it('works out money and periods correctly', () => {
    const s = financeSummary([
      { kind: 'revenue', category: 'advertising', amount: 10000, currency: 'NGN', settled: 1 },
      { kind: 'refund', category: 'refund', amount: 1000, currency: 'NGN', settled: 1 },
      { kind: 'funding', category: 'funding', amount: 50000, currency: 'NGN', settled: 1 },
      { kind: 'revenue', category: 'advertising', amount: 999, currency: 'USD', settled: 1 },
    ])
    expect(s.netRevenue).toBe(9000)
    expect(s.operatingResult).toBe(9000)
    expect(s.availableFunds).toBe(59000)
    expect(cleanFinanceEntry({ kind: 'expense', category: 'nope', amount: '1,250.50' })).toMatchObject({ category: 'hosting', amount: 125050 })
    const p = periodOf({ from: '2026-01-01', to: '2026-01-31' })
    expect(p.days).toBe(31)
    expect(p.prevEnd).toBe(p.start)
  })
})
