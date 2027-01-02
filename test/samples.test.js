// Sample content is hidden, not deleted (David, Dec 19: "stop showing demo
// data instead of delete"; Nuel asked when the sample accounts, jobs and
// made-up community counts would go). The test database is seeded with the
// sample accounts (is_seed = 1), their posts and jobs, and the built-in
// communities. Every other test runs with SHOW_SAMPLES=on; these run with it
// off, the way the live site runs. See server/samples.js.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { request, app, signUp, createCommunity } from './helpers.js'
import q from '../server/db.js'

let sample
beforeAll(async () => {
  await request(app).get('/api/communities') // sets up and seeds the database
  process.env.SHOW_SAMPLES = 'off'
  sample = await q.get('SELECT id FROM users WHERE is_seed = 1 LIMIT 1')
})
afterAll(() => { process.env.SHOW_SAMPLES = 'on' })

describe('sample content is hidden on the live site', () => {
  it('the test database really has sample content to hide', async () => {
    expect(sample?.id).toBeTruthy()
    expect(Number((await q.get('SELECT COUNT(*) AS n FROM posts p JOIN users u ON u.id = p.author_id WHERE u.is_seed = 1')).n)).toBeGreaterThan(0)
  })

  it('no sample posts in the feed or the post list', async () => {
    const seeds = new Set((await q.all('SELECT id FROM users WHERE is_seed = 1')).map((r) => r.id))
    for (const path of ['/api/feed?tab=foryou', '/api/posts']) {
      const posts = (await request(app).get(path)).body.posts
      expect(posts.filter((p) => seeds.has(p.author?.id || p.authorId))).toEqual([])
    }
  })

  it('no sample posts on hashtag pages or in the hashtag suggestions', async () => {
    const tag = 'samplegap'
    await q.run("INSERT INTO posts (id, author_id, title, body, audience, created_at) VALUES ('p-samplegap', ?, '', ?, 'public', ?)", sample.id, `hello #${tag}`, Date.now())
    const page = async () => (await request(app).get(`/api/tags/${tag}`)).body.posts.length
    const offered = async () => (await request(app).get(`/api/hashtags?q=${tag}`)).body.tags.length
    expect([await page(), await offered()]).toEqual([0, 0])
    process.env.SHOW_SAMPLES = 'on'
    expect([await page(), await offered()]).toEqual([1, 1])
    // The hosted site ignores the setting.
    process.env.VERCEL = '1'
    try { expect([await page(), await offered()]).toEqual([0, 0]) } finally { delete process.env.VERCEL; process.env.SHOW_SAMPLES = 'off' }
  })

  it('no built-in communities, and opening one says not found', async () => {
    const list = (await request(app).get('/api/communities')).body.communities
    expect(list.filter((c) => !c.userMade)).toEqual([])
    const builtIn = await q.get('SELECT id FROM communities WHERE created_by IS NULL LIMIT 1')
    expect((await request(app).get(`/api/communities/${builtIn.id}`)).status).toBe(404)
  })

  it('member counts are real members only, not the stored made-up number', async () => {
    const { agent } = await signUp('Real Owner')
    const community = await createCommunity(agent)
    // A sample account in the community, and an inflated stored count.
    await q.run("INSERT INTO memberships (user_id, community_id, role, created_at) VALUES (?, ?, 'member', ?)", sample.id, community.id, Date.now())
    await q.run('UPDATE communities SET member_count = 18452 WHERE id = ?', community.id)
    const shown = (await request(app).get(`/api/communities/${community.id}`)).body.community
    expect(shown.memberCount).toBe(1)
  })

  it('no sample people in search, and no sample jobs, businesses or statuses', async () => {
    const seeds = new Set((await q.all('SELECT id FROM users WHERE is_seed = 1')).map((r) => r.id))
    const people = (await request(app).get('/api/people/search')).body.people
    expect(people.filter((p) => seeds.has(p.id))).toEqual([])
    const jobs = (await request(app).get('/api/jobs')).body.jobs
    expect(jobs.filter((j) => seeds.has(j.poster?.id || j.posterId))).toEqual([])
    const biz = (await request(app).get('/api/businesses')).body.businesses
    expect(biz.filter((b) => seeds.has(b.owner?.id || b.ownerId))).toEqual([])
    const owners = (await request(app).get('/api/statuses')).body.groups.map((g) => g.user.id)
    expect(owners.filter((id) => seeds.has(id))).toEqual([])
  })

  it('nothing was deleted: the sample rows are all still there', async () => {
    expect(Number((await q.get('SELECT COUNT(*) AS n FROM users WHERE is_seed = 1')).n)).toBeGreaterThan(0)
    expect(Number((await q.get('SELECT COUNT(*) AS n FROM communities WHERE created_by IS NULL')).n)).toBeGreaterThan(0)
  })

  it('SHOW_SAMPLES=on brings them back', async () => {
    process.env.SHOW_SAMPLES = 'on'
    const list = (await request(app).get('/api/communities')).body.communities
    expect(list.some((c) => !c.userMade)).toBe(true)
    process.env.SHOW_SAMPLES = 'off'
  })
})
