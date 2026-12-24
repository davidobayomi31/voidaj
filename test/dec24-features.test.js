// Dec 24: followers-only posts, takes off, community chat settings, event
// extras, and chat replies, reactions, editing, mute and archive.
import { beforeAll, describe, expect, it } from 'vitest'
import { app, request, signUp, createCommunity } from './helpers.js'
import q from '../server/db.js'

const inTwoWeeks = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)

describe('followers-only posts', () => {
  let author, fan, stranger, post
  beforeAll(async () => {
    [author, fan, stranger] = [await signUp('Ada Author'), await signUp('Femi Fan'), await signUp('Sam Stranger')]
    await fan.agent.post(`/api/users/${author.user.id}/follow`).send({ follow: true })
    if (!(await q.get('SELECT 1 FROM follows WHERE follower_id = ?', fan.user.id))) await q.run('INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)', fan.user.id, author.user.id, Date.now())
    const res = await author.agent.post('/api/posts').send({ audience: 'followers', body: 'Only for you #innercircle', location: 'Yaba', category: 'music' })
    expect(res.status).toBe(200)
    post = res.body.post
    expect(post).toMatchObject({ audience: 'followers', location: 'Yaba' })
  })
  const has = (res) => res.body.posts.some((p) => p.id === post.id)

  it('opens for the author and followers, and for nobody else', async () => {
    expect((await author.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    expect((await fan.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    expect((await stranger.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
    expect((await request(app).get(`/api/posts/${post.id}`)).status).toBe(404)
  })
  it('stays out of every list a stranger can read', async () => {
    for (const url of [`/api/posts?author=${author.user.id}`, '/api/tags/innercircle', '/api/feed', '/api/feed?tab=following']) {
      expect(has(await stranger.agent.get(url)), url).toBe(false)
      expect(has(await request(app).get(url)), url).toBe(false)
    }
    expect(has(await fan.agent.get('/api/feed?tab=following'))).toBe(true)
    expect(has(await fan.agent.get('/api/tags/innercircle'))).toBe(true)
    expect(JSON.stringify((await stranger.agent.get('/api/hashtags?q=innerc')).body)).not.toContain('innercircle')
    expect(JSON.stringify((await stranger.agent.post('/api/companion').send({ message: 'music' })).body)).not.toContain('innercircle')
  })
  it('can’t be answered, sparked or loomed by a stranger, or loomed by anyone', async () => {
    expect((await stranger.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'hi' })).status).toBe(404)
    expect((await stranger.agent.post(`/api/posts/${post.id}/spark`).send({ kind: 'fire' })).status).toBe(404)
    expect((await fan.agent.post(`/api/posts/${post.id}/loom`).send({ to: 'public' })).status).toBe(403)
  })
  it('disappears for someone who stops following', async () => {
    await fan.agent.get(`/api/posts/${post.id}`)
    await q.run('DELETE FROM follows WHERE follower_id = ?', fan.user.id)
    expect((await fan.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
    expect(has(await fan.agent.get('/api/me/posts?kind=viewed'))).toBe(false)
  })
})

describe('post options', () => {
  it('turns takes off and on without marking the post edited', async () => {
    const [a, b] = [await signUp(), await signUp()]
    const { post } = (await a.agent.post('/api/posts').send({ audience: 'public', body: 'No takes please', takesOff: true })).body
    expect((await b.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'a take' })).status).toBe(403)
    const edited = await a.agent.patch(`/api/posts/${post.id}`).send({ takesOff: false })
    expect(edited.body.post).toMatchObject({ takesOff: false, editedAt: null })
    expect((await b.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'a take' })).status).toBe(200)
  })
})

describe('community settings', () => {
  it('lets only staff post, switches chat off, and previews only open communities', async () => {
    const [owner, member, visitor] = [await signUp('Olu Owner'), await signUp(), await signUp()]
    const c = await createCommunity(owner.agent)
    await member.agent.post(`/api/communities/${c.id}/join`)
    const { chat } = (await owner.agent.post('/api/chats').send({ name: 'Lounge', communityId: c.id })).body
    await owner.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'Welcome everyone' })
    const preview = async (who) => (await who.agent.get(`/api/communities/${c.id}/chat-preview`)).body.messages
    expect((await preview(visitor)).map((m) => m.text)).toEqual(['Welcome everyone'])
    expect((await request(app).get(`/api/communities/${c.id}/chat-preview`)).status).toBe(401)

    const set = (body) => owner.agent.patch(`/api/communities/${c.id}/settings`).send(body)
    expect((await set({ needsApproval: true })).body.community.chatPreview).toBe(false)
    expect(await preview(visitor)).toEqual([])
    // Opening it up again doesn't expose what was said while it was closed.
    await set({ needsApproval: false })
    expect(await preview(visitor)).toEqual([])

    expect((await member.agent.patch(`/api/communities/${c.id}/settings`).send({ staffPosts: true })).status).toBe(403)
    expect((await set({ staffPosts: true, chatOff: true })).body.community).toMatchObject({ staffPosts: true, chatOff: true })
    expect((await member.agent.post('/api/posts').send({ communityId: c.id, title: 'Hi', body: 'x' })).status).toBe(403)
    expect((await owner.agent.post('/api/posts').send({ communityId: c.id, title: 'News', body: 'y' })).status).toBe(200)
    expect((await owner.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'still here?' })).status).toBe(403)
    expect((await member.agent.post('/api/chats').send({ name: 'Another', communityId: c.id })).status).toBe(403)
  })
})

describe('event extras', () => {
  it('saves an end time and co-organisers, and refuses a username nobody has', async () => {
    const [host, helper] = [await signUp(), await signUp()]
    const base = { title: 'Rooftop evening', date: inTwoWeeks, time: '6:00 PM', endTime: '9:00 PM' }
    expect((await host.agent.post('/api/events').send({ ...base, cohosts: ['@nobody_at_all'] })).status).toBe(400)
    const { event } = (await host.agent.post('/api/events').send({ ...base, cohosts: [helper.user.handle] })).body
    expect(event).toMatchObject({ endTime: '9:00 PM', paid: false })
    expect((await helper.agent.get(`/api/events/${event.id}/manage`)).body.role).toBe('cohost')
    expect((await helper.agent.patch(`/api/events/${event.id}`).send({ endTime: '10:00 PM' })).body.event.endTime).toBe('10:00 PM')
  })
})

describe('chat extras', () => {
  let a, b, c
  const say = async (from, to, body, extra = {}) => (await from.agent.post(`/api/messages/${to.user.id}`).send({ body, ...extra })).body.message
  const thread = async (who, other) => (await who.agent.get(`/api/messages/${other.user.id}`)).body.messages
  beforeAll(async () => { [a, b, c] = [await signUp('Ada'), await signUp('Bayo'), await signUp('Chidi')] })

  it('replies to a message in the same chat, and ignores one from another', async () => {
    const first = await say(a, b, 'Lunch at one?')
    const reply = await say(b, a, 'Yes', { replyTo: first.id })
    expect(reply.replyTo).toMatchObject({ id: first.id, name: 'Ada', text: 'Lunch at one?' })
    const sneaky = await say(c, a, 'What did they say?', { replyTo: first.id })
    expect(sneaky.replyTo).toBe(null)
  })
  it('reacts once each, changes, and takes it back; outsiders can’t', async () => {
    const m = await say(a, b, 'We won')
    const put = (who, emoji) => who.agent.put(`/api/chat-messages/dm/${m.id}/reaction`).send({ emoji })
    expect((await put(b, '😂')).body.message.reactions).toEqual([{ emoji: '😂', count: 1, mine: true }])
    await put(b, '❤️')
    expect((await thread(a, b)).at(-1).reactions).toEqual([{ emoji: '❤️', count: 1, mine: false }])
    expect((await put(b, null)).body.message.reactions).toEqual([])
    expect((await put(b, '💣')).status).toBe(400)
    expect((await put(c, '😂')).status).toBe(404)
  })
  it('edits your own words for 15 minutes', async () => {
    const m = await say(a, b, 'See you at tne')
    const edit = (who, body) => who.agent.patch(`/api/chat-messages/dm/${m.id}`).send({ body })
    expect((await edit(b, 'hijacked')).status).toBe(403)
    expect((await edit(c, 'hijacked')).status).toBe(404)
    expect((await edit(a, '')).status).toBe(400)
    const done = (await edit(a, 'See you at ten')).body.message
    expect(done.body).toBe('See you at ten')
    expect(done.editedAt).toBeGreaterThan(0)
    await q.run('UPDATE dm_messages SET created_at = created_at - 1000000 WHERE id = ?', m.id)
    expect((await edit(a, 'too late')).status).toBe(400)
  })
  it('archives until a new message comes, and stays archived when muted', async () => {
    const row = async () => (await a.agent.get('/api/messages')).body.conversations.find((x) => x.other.id === b.user.id)
    const prefs = (body) => a.agent.put(`/api/chat-prefs/dm/${b.user.id}`).send(body)
    await prefs({ archived: true })
    expect(await row()).toMatchObject({ archived: true, muted: false })
    await new Promise((r) => setTimeout(r, 5))
    await say(b, a, 'Hello again')
    expect((await row()).archived).toBe(false)
    await prefs({ archived: true, muted: true })
    await new Promise((r) => setTimeout(r, 5))
    await say(b, a, 'And again')
    expect(await row()).toMatchObject({ archived: true, muted: true })
    // Nobody else is told.
    expect((await b.agent.get('/api/messages')).body.conversations.find((x) => x.other.id === a.user.id)).toMatchObject({ archived: false, muted: false })
  })
  it('works in groups, for the people in them', async () => {
    const { chat } = (await a.agent.post('/api/chats').send({ name: 'Trip' })).body
    const m = (await a.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'Who’s driving?' })).body.message
    expect((await a.agent.put(`/api/chat-messages/group/${m.id}/reaction`).send({ emoji: '🙏' })).status).toBe(200)
    expect((await c.agent.put(`/api/chat-messages/group/${m.id}/reaction`).send({ emoji: '🙏' })).status).toBe(404)
    expect((await c.agent.put(`/api/chat-prefs/group/${chat.id}`).send({ muted: true })).status).toBe(404)
    await a.agent.put(`/api/chat-prefs/group/${chat.id}`).send({ muted: true })
    expect((await a.agent.get('/api/chats')).body.chats.find((x) => x.id === chat.id).muted).toBe(true)
  })
  it('only offers people you know for a new message', async () => {
    const ids = (await c.agent.get('/api/people/known')).body.people.map((p) => p.id)
    expect(ids).toContain(a.user.id)
    expect(ids).not.toContain(b.user.id)
  })
})

describe('badge on the photo', () => {
  it('shows a level, nothing, or refuses a badge you don’t have', async () => {
    const { agent, user } = await signUp()
    expect((await agent.put('/api/me/photo-badge').send({ id: 'not-a-badge' })).status).toBe(400)
    expect((await agent.put('/api/me/photo-badge').send({ id: 'none' })).status).toBe(200)
    expect((await request(app).get(`/api/users/${user.id}`)).status).toBe(200)
  })
})

describe('member list as a spreadsheet', () => {
  it('downloads for an admin', async () => {
    const { agent, user } = await signUp('Csv Admin')
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', user.id)
    const res = await agent.get('/api/admin/users.csv')
    expect(res.status).toBe(200)
    expect(res.text).toContain('Csv Admin')
    expect(res.text.split('\r\n')[0]).toMatch(/Name,Username,Email/)
  })
})
