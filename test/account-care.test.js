// Pausing and deleting an account, Recently deleted, warnings and feature
// blocks, and which emails someone gets (Nuel, Dec 27).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { app, request, signUp, createCommunity, createPost } from './helpers.js'
import q from '../server/db.js'
import { purgeDue } from '../server/account-care.js'
import { offLink } from '../server/email-choices.js'

let admin, founder
beforeAll(async () => {
  admin = await signUp('Team Admin'); founder = await signUp('The Founder')
  await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', admin.user.id)
  await q.run('UPDATE users SET is_admin = 1, is_founder = 1 WHERE id = ?', founder.user.id)
})
const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch; delete process.env.RESEND_API_KEY; delete process.env.ADMIN_TWO_STEP })
const mailbox = () => {
  const sent = []
  process.env.RESEND_API_KEY = 'test'
  globalThis.fetch = vi.fn(async (url, o) => { if (String(url).includes('resend')) sent.push(JSON.parse(o.body)); return new Response('{}', { status: 200 }) })
  return sent
}
const signIn = (m) => { const agent = request.agent(app); return agent.post('/api/auth/login').send({ email: m.email, password: m.password }).then((r) => ({ agent, status: r.status, body: r.body })) }
const publicPost = async (m, body = 'Hello Lagos') => (await m.agent.post('/api/posts').send({ body, audience: 'public' })).body.post
const deletedOf = async (m) => (await m.agent.get('/api/me/deleted')).body.items
const business = async (m, name = 'Mama Put') => (await m.agent.post('/api/businesses').send({ name, category: 'other', city: 'Lagos' })).body.business

describe('pausing an account', () => {
  it('hides everything, and signing in brings back exactly that', async () => {
    const me = await signUp('Pat Pause'); const other = await signUp('Onlooker')
    const post = await publicPost(me); const b = await business(me)
    const down = await publicPost(me, 'Taken down'); await q.run('UPDATE posts SET hidden = 1 WHERE id = ?', down.id)
    await other.agent.post(`/api/users/${me.user.id}/follow`)
    expect((await request(app).get(`/api/link-preview?path=/post/${post.id}`)).body.preview.title).toBe('Hello Lagos')
    expect((await me.agent.post('/api/me/pause').send({ password: 'nope' })).status).toBe(401)
    expect((await me.agent.post('/api/me/pause').send({ password: me.password })).status).toBe(200)
    expect((await me.agent.get('/api/auth/me')).body.user).toBeNull()
    expect((await other.agent.get(`/api/users/${me.user.id}`)).status).toBe(404)
    expect((await other.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
    expect((await other.agent.get(`/api/businesses/${b.id}`)).status).toBe(404)
    expect((await other.agent.get('/api/businesses?q=mama put')).body.businesses.map((x) => x.id)).not.toContain(b.id)
    // Nor in lists of people, or the previews other apps show for a link.
    expect((await other.agent.get(`/api/users/${other.user.id}/people?list=following`)).body.people).toEqual([])
    for (const path of [`/post/${post.id}`, `/profile/${me.user.id}`, `/post/${down.id}`]) expect((await request(app).get(`/api/link-preview?path=${path}`)).body.preview).toBeNull()
    // It isn't a suspension to the team.
    const row = (await admin.agent.get('/api/admin/users')).body.users.find((u) => u.id === me.user.id)
    expect([row.suspended, row.paused]).toEqual([false, true])
    expect((await admin.agent.get('/api/admin/bans')).body.suspended.map((u) => u.id)).not.toContain(me.user.id)
    expect((await admin.agent.post(`/api/admin/users/${me.user.id}/unsuspend`)).status).toBe(400)
    expect((await signIn({ ...me, password: 'wrong-one' })).status).toBe(401)
    expect((await other.agent.get(`/api/users/${me.user.id}`)).status).toBe(404)
    const back = await signIn(me)
    expect([back.status, back.body.back]).toEqual([200, 'paused'])
    expect((await back.agent.get('/api/auth/me')).body.user.id).toBe(me.user.id)
    expect((await other.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    expect((await other.agent.get(`/api/businesses/${b.id}`)).status).toBe(200)
    expect((await other.agent.get(`/api/posts/${down.id}`)).status).toBe(404)
  })
  it('waits for a paid job, and Google accounts type the word', async () => {
    const me = await signUp('Owes Someone')
    await q.run("INSERT INTO job_payments (id, job_id, payer_id, payee_id, amount, fee, currency, status, created_at) VALUES (?, 'j-x', ?, 'u-x', 5000, 0, 'NGN', 'awaiting', ?)", `jp-${me.user.id}`, me.user.id, Date.now())
    expect((await me.agent.post('/api/me/pause').send({ password: me.password })).status).toBe(400)
    const g = await signUp('Google Person'); await q.run('UPDATE users SET password_hash = NULL WHERE id = ?', g.user.id)
    expect((await g.agent.post('/api/me/pause').send({})).status).toBe(400)
    expect((await g.agent.post('/api/me/pause').send({ confirm: 'PAUSE' })).status).toBe(200)
  })
  it('a suspension on top isn’t lifted by signing in', async () => {
    const me = await signUp('Sneaky'); await me.agent.post('/api/me/pause').send({ password: me.password })
    expect((await admin.agent.post(`/api/admin/users/${me.user.id}/suspend`).send({ reason: 'Spam' })).status).toBe(200)
    const r = await signIn(me)
    expect(r.status).toBe(403); expect(r.body.error).toContain('Reason: Spam')
  })
})

describe('deleting an account with time to change your mind', () => {
  it('signing in keeps it; when the time is up it is gone', async () => {
    const me = await signUp('Leaving Soon'); const post = await publicPost(me)
    const { body } = await me.agent.post('/api/me/delete-later').send({ password: me.password })
    expect(Math.round((body.until - Date.now()) / 86400000)).toBe(30)
    expect((await request(app).get(`/api/users/${me.user.id}`)).status).toBe(404)
    await purgeDue()
    const back = await signIn(me)
    expect(back.body.back).toBe('deleting')
    expect((await back.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    // The old record can't delete it later.
    await q.run("UPDATE recently_deleted SET purge_at = 1 WHERE item_id = ?", me.user.id); await purgeDue()
    expect((await q.get('SELECT deleted_at FROM users WHERE id = ?', me.user.id)).deleted_at).toBeNull()

    const sent = mailbox()
    await back.agent.post('/api/me/delete-later').send({ password: me.password })
    await q.run("UPDATE recently_deleted SET purge_at = 1 WHERE item_id = ? AND state = 'waiting'", me.user.id); await purgeDue()
    const row = await q.get('SELECT email, name, deleted_at FROM users WHERE id = ?', me.user.id)
    expect([row.email, row.name, !!row.deleted_at]).toEqual([null, 'Former member', true])
    expect(sent.map((m) => m.subject)).toEqual(['Your VOIDAJ account will be deleted', 'Your VOIDAJ account has been deleted'])
    expect((await signIn(me)).status).toBe(401)
  })
})

describe('recently deleted', () => {
  it('a post and a take come back, but not one that was taken down', async () => {
    const me = await signUp('Oops'); const post = await publicPost(me)
    const [comment] = (await me.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'My take' })).body.comments
    expect((await me.agent.delete(`/api/comments/${comment.id}`)).body.days).toBe(7)
    expect((await me.agent.delete(`/api/posts/${post.id}`)).body.days).toBe(7)
    expect((await me.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
    const items = await deletedOf(me)
    expect(items.map((i) => i.kind).sort()).toEqual(['post', 'take'])
    const stranger = await signUp('Stranger')
    expect((await stranger.agent.post(`/api/me/deleted/${items[0].id}/restore`)).status).toBe(404)
    for (const i of items) expect((await me.agent.post(`/api/me/deleted/${i.id}/restore`)).status).toBe(200)
    expect((await me.agent.post(`/api/me/deleted/${items[0].id}/restore`)).status).toBe(404)
    expect((await me.agent.get(`/api/posts/${post.id}`)).status).toBe(200)

    await admin.agent.post(`/api/admin/posts/${post.id}/remove`)
    await me.agent.delete(`/api/posts/${post.id}`)
    expect(await deletedOf(me)).toEqual([])
    // Taken down while it was waiting: no way back either.
    const two = await publicPost(me, 'Second'); await me.agent.delete(`/api/posts/${two.id}`)
    await admin.agent.post(`/api/admin/posts/${two.id}/remove`)
    expect((await me.agent.post(`/api/me/deleted/${(await deletedOf(me))[0].id}/restore`)).status).toBe(400)
  })
  it('a community comes back with its members, chat, events and posts', async () => {
    const me = await signUp('Keeper'); const member = await signUp('Member'); const left = await signUp('Left Since')
    const c = await createCommunity(me.agent)
    for (const m of [member, left]) await m.agent.post(`/api/communities/${c.id}/join`)
    const post = await createPost(me.agent, c.id); const removed = await createPost(me.agent, c.id, 'Removed'); const theirs = await createPost(left.agent, c.id, 'From someone leaving')
    await q.run('UPDATE posts SET hidden = 1 WHERE id = ?', removed.id)
    const ev = (await me.agent.post(`/api/communities/${c.id}/events`).send({ title: 'Meet up', date: '2030-01-05', time: '18:00', venue: 'Yaba' })).body.event
    await q.run("INSERT INTO chats (id, community_id, name, creator_id, created_at) VALUES (?, ?, 'General', ?, ?)", `ch-${c.id}`, c.id, me.user.id, Date.now())
    await q.run("INSERT INTO chat_messages (id, chat_id, sender_id, body, created_at) VALUES (?, ?, ?, 'It''s “quoted” {json}', ?)", `cm-${c.id}`, `ch-${c.id}`, me.user.id, Date.now())
    const before = await q.get('SELECT * FROM communities WHERE id = ?', c.id)
    expect((await member.agent.delete(`/api/communities/${c.id}`)).status).toBe(403)
    expect((await me.agent.delete(`/api/communities/${c.id}`)).body.days).toBe(14)
    expect((await me.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
    await left.agent.delete('/api/auth/me').send({ password: left.password })
    const [item] = await deletedOf(me)
    expect((await me.agent.post(`/api/me/deleted/${item.id}/restore`)).body.link).toBe(`/community/${c.id}`)
    expect(await q.get('SELECT * FROM communities WHERE id = ?', c.id)).toEqual(before)
    const people = await q.all('SELECT user_id, role FROM memberships WHERE community_id = ? ORDER BY role', c.id)
    expect(people).toEqual([{ user_id: member.user.id, role: 'member' }, { user_id: me.user.id, role: 'owner' }])
    expect((await q.get('SELECT body FROM chat_messages WHERE id = ?', `cm-${c.id}`)).body).toBe('It\'s “quoted” {json}')
    expect((await q.get('SELECT title FROM events WHERE id = ?', ev.id)).title).toBe('Meet up')
    expect((await me.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    expect((await q.all('SELECT hidden FROM posts WHERE id IN (?, ?)', removed.id, theirs.id)).map((p) => p.hidden)).toEqual([1, 1])
  })
  it('one the team deleted can only be put back by the team', async () => {
    const me = await signUp('Deleted By Team'); const c = await createCommunity(me.agent)
    await admin.agent.delete(`/api/communities/${c.id}`).send({ reason: 'Test' })
    expect(await deletedOf(me)).toEqual([])
    const item = (await admin.agent.get('/api/admin/deleted')).body.items.find((i) => i.title === c.name)
    expect([item.byTeam, item.owner]).toEqual([true, 'Deleted By Team'])
    expect((await me.agent.post(`/api/admin/deleted/${item.id}/restore`)).status).toBe(403)
    expect((await admin.agent.post(`/api/admin/deleted/${item.id}/restore`)).status).toBe(200)
    expect((await me.agent.get(`/api/communities/${c.id}/requests`)).status).toBe(200)
  })
  it('sold tickets stop a community being deleted', async () => {
    const me = await signUp('Ticket Seller'); const c = await createCommunity(me.agent)
    const ev = (await me.agent.post(`/api/communities/${c.id}/events`).send({ title: 'Gig', date: '2030-01-05', time: '18:00', venue: 'Yaba' })).body.event
    await q.run("INSERT INTO purchases (id, reference, user_id, payee_id, kind, item_id, amount, currency, status, created_at) VALUES (?, ?, 'u-b', ?, 'ticket', ?, 5000, 'NGN', 'paid', ?)", `p-${ev.id}`, `r-${ev.id}`, me.user.id, ev.id, Date.now())
    expect((await me.agent.delete(`/api/communities/${c.id}`)).status).toBe(400)
  })
  it('a business and an extra profile come back, unless the username went', async () => {
    const me = await signUp('Two Things'); const b = await business(me, 'Back Again Ltd')
    await me.agent.delete(`/api/businesses/${b.id}`)
    expect((await me.agent.get(`/api/businesses/${b.id}`)).status).toBe(404)
    await me.agent.post(`/api/me/deleted/${(await deletedOf(me))[0].id}/restore`)
    expect((await me.agent.get(`/api/businesses/${b.id}`)).body.business.name).toBe('Back Again Ltd')
    const handle = `v${Date.now().toString(36)}`
    const made = await me.agent.post('/api/voices').send({ name: 'Work me', handle, headline: 'Plumber', sections: ['skills'] })
    expect(made.body.error).toBeUndefined()
    const { voice } = made.body
    expect((await me.agent.delete(`/api/voices/${voice.id}`)).body.days).toBe(30)
    await q.run("INSERT INTO voices (id, user_id, name, handle, created_at) VALUES (?, 'u-z', 'Other', ?, 1)", `v-${handle}`, handle)
    const [item] = await deletedOf(me)
    expect((await me.agent.post(`/api/me/deleted/${item.id}/restore`)).body.error).toContain('taken')
    await q.run('DELETE FROM voices WHERE id = ?', `v-${handle}`)
    expect((await me.agent.post(`/api/me/deleted/${item.id}/restore`)).status).toBe(200)
  })
  it('clears for good on time, but keeps something reported until it is looked at', async () => {
    const me = await signUp('Clear Me'); const post = await publicPost(me, 'Secret words')
    await q.run("INSERT INTO reports (id, reporter_id, target_type, target_id, status, created_at) VALUES (?, 'u-r', 'post', ?, 'open', 1)", `r-${post.id}`, post.id)
    await me.agent.delete(`/api/posts/${post.id}`)
    const [item] = await deletedOf(me)
    expect((await me.agent.delete(`/api/me/deleted/${item.id}`)).status).toBe(400)
    await q.run('UPDATE recently_deleted SET purge_at = 1 WHERE id = ?', item.id); await purgeDue()
    expect((await q.get('SELECT body FROM posts WHERE id = ?', post.id)).body).toBe('Secret words')
    await q.run("UPDATE reports SET status = 'dismissed' WHERE target_id = ?", post.id); await purgeDue()
    expect((await q.get('SELECT body, hidden FROM posts WHERE id = ?', post.id))).toEqual({ body: '', hidden: 1 })
    expect(await q.get('SELECT state, title, data FROM recently_deleted WHERE id = ?', item.id)).toEqual({ state: 'cleared', title: '', data: '' })
  })
  it('only founders set how long things wait, from 1 to 30 days', async () => {
    expect((await admin.agent.put('/api/admin/deleted/days').send({ post: 3 })).status).toBe(403)
    expect((await founder.agent.put('/api/admin/deleted/days').send({ post: 31 })).status).toBe(400)
    expect((await founder.agent.put('/api/admin/deleted/days').send({ post: 3 })).body.days).toMatchObject({ post: 3, community: 14 })
    const me = await signUp('Three Days'); const post = await publicPost(me)
    expect((await me.agent.delete(`/api/posts/${post.id}`)).body.days).toBe(3)
    await founder.agent.put('/api/admin/deleted/days').send({ post: 7 })
  })
})

describe('warnings and blocks', () => {
  const enforce = (m, body) => admin.agent.post(`/api/admin/users/${m.user.id}/enforce`).send(body)
  it('a warning says why and stops nothing', async () => {
    const me = await signUp('Warned'); process.env.ADMIN_TWO_STEP = 'off'; const sent = mailbox()
    expect((await enforce(me, { kind: 'warning', reason: 'no' })).status).toBe(400)
    expect((await enforce(me, { kind: 'warning', reason: 'Rude takes', note: 'Third time' })).status).toBe(200)
    const { items } = (await me.agent.get('/api/me/standing')).body
    expect(items[0]).toMatchObject({ kind: 'warning', reason: 'Rude takes.', state: 'warning' })
    expect(JSON.stringify(items)).not.toContain('Third time')
    expect(JSON.stringify(items)).not.toContain('Team Admin')
    expect(sent.some((m) => m.subject === 'A warning about your account' && m.text.includes('Rude takes'))).toBe(true)
    expect(await publicPost(me)).toBeTruthy()
  })
  it('a block stops only what it names, however the address is typed, until it ends or is lifted', async () => {
    const me = await signUp('Blocked'); const pal = await signUp('Pal')
    const mine = await publicPost(me)
    await enforce(me, { kind: 'block', features: ['posting', 'nonsense'], days: 7, reason: 'Spam posts' })
    for (const path of ['/api/posts', '/api/posts/', '/API/Posts']) {
      const r = await me.agent.post(path).send({ body: 'More spam', audience: 'public' })
      expect([r.status, r.body.code]).toEqual([403, 'restricted'])
      expect(r.body.error).toContain('Spam posts')
    }
    expect((await me.agent.post(`/api/posts/${mine.id}/comments`).send({ body: 'x' })).status).toBe(403)
    expect((await me.agent.post(`/api/messages/${pal.user.id}`).send({ body: 'Still fine' })).status).toBe(200)
    expect((await me.agent.delete(`/api/posts/${mine.id}`)).status).toBe(200)
    // A plan doesn't change it, and neither does a new username.
    await q.run("UPDATE users SET plan = 'business', plan_until = ?, handle = ? WHERE id = ?", Date.now() + 1e9, `@n${Date.now()}`, me.user.id)
    expect((await me.agent.post('/api/posts').send({ body: 'x', audience: 'public' })).status).toBe(403)
    const [r] = (await admin.agent.get(`/api/admin/users/${me.user.id}/standing`)).body.items
    expect((await me.agent.post(`/api/admin/enforcement/${r.id}/lift`)).status).toBe(403)
    expect((await admin.agent.post(`/api/admin/enforcement/${r.id}/lift`)).body.items[0].state).toBe('lifted')
    expect(await publicPost(me)).toBeTruthy()
    await enforce(me, { kind: 'block', features: ['posting'], days: 1, reason: 'Again' })
    await q.run('UPDATE enforcement SET ends_at = 1 WHERE user_id = ? AND lifted_at IS NULL', me.user.id)
    expect(await publicPost(me)).toBeTruthy()
  })
  it('a scheduled post doesn’t get round it', async () => {
    const me = await signUp('Scheduler'); await q.run("UPDATE users SET plan = 'pro', plan_until = ? WHERE id = ?", Date.now() + 86400000, me.user.id)
    const { draft } = (await me.agent.post('/api/drafts').send({ body: 'Later', audience: 'public', publishAt: Date.now() + 3600000 })).body
    await enforce(me, { kind: 'block', features: ['posting'], reason: 'Spam posts' })
    await q.run('UPDATE post_drafts SET publish_at = 1 WHERE id = ?', draft.id)
    const { drafts } = (await me.agent.get('/api/drafts')).body
    expect(drafts[0].problem).toContain('Spam posts')
    expect(await q.get('SELECT 1 FROM posts WHERE author_id = ?', me.user.id)).toBeUndefined()
  })
  it('follows the email address to a new account', async () => {
    const me = await signUp('Starts Again')
    await enforce(me, { kind: 'block', features: ['jobs'], reason: 'Fake jobs' })
    await me.agent.delete('/api/auth/me').send({ password: me.password })
    const agent = request.agent(app)
    await agent.post('/api/auth/register').send({ name: 'Starts Again', email: me.email, password: me.password, birthDate: '2000-01-01' })
    const r = await agent.post('/api/jobs').send({ title: 'Job', category: 'other', description: 'x' })
    expect([r.status, r.body.code]).toEqual([403, 'restricted'])
  })
  it('a suspension can have an end, and says so', async () => {
    const me = await signUp('Time Out'); const post = await publicPost(me)
    await admin.agent.post(`/api/admin/users/${me.user.id}/suspend`).send({ reason: 'Threats', days: 3 })
    const no = await signIn(me)
    expect(no.status).toBe(403); expect(no.body.error).toMatch(/until .*Reason: Threats/)
    await q.run('UPDATE users SET suspended_until = 1 WHERE id = ?', me.user.id)
    const back = await signIn(me)
    expect([back.status, back.body.back]).toEqual([200, ''])
    expect((await back.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    expect((await enforce({ user: founder.user }, { kind: 'warning', reason: 'Nope nope' })).status).toBe(400)
  })
})

describe('email choices', () => {
  const wants = async (me, who) => {
    const sent = mailbox()
    const { job } = (await me.agent.post('/api/jobs').send({ title: `Fix a tap ${Math.random()}`, category: 'plumbing', description: 'It drips', budget: '5000' })).body
    await who.agent.post(`/api/jobs/${job.id}/interest`).send({})
    await new Promise((r) => setTimeout(r, 60))
    return sent.filter((m) => /wants to do your job/.test(m.subject))
  }
  it('job emails stop from Settings or the link in the email, without signing in', async () => {
    const me = await signUp('Poster'); const who = await signUp('Worker')
    await q.run('UPDATE users SET email_confirmed_at = 1 WHERE id IN (?, ?)', me.user.id, who.user.id)
    const [mail] = await wants(me, who)
    const link = new URL(offLink(me.user.id, 'jobs'))
    expect(mail.text).toContain(link.href)
    expect(mail.headers['List-Unsubscribe']).toBe(`<${link.href}>`)
    const path = link.pathname + link.search
    // Only opening it changes nothing.
    expect((await request(app).get(path)).text).toContain('Stop these emails')
    expect((await me.agent.get('/api/auth/me')).body.user.settings.email.jobs).toBe(true)
    expect((await request(app).post(path.replace(/t=.*/, 't=00000000000000000000000000000000'))).status).toBe(400)
    expect((await request(app).post(path).type('form').send('List-Unsubscribe=One-Click')).status).toBe(200)
    expect((await me.agent.get('/api/auth/me')).body.user.settings.email).toEqual({ jobs: false, posts: true, news: false, summary: false })
    expect(await wants(me, who)).toEqual([])
    await me.agent.patch('/api/auth/me').send({ settings: { email: { jobs: true, receipts: false } } })
    expect((await me.agent.get('/api/auth/me')).body.user.settings.email).toEqual({ jobs: true, posts: true, news: false, summary: false })
  })
})
