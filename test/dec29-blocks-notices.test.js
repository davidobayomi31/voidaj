// Blocks, notifications, My Stash and reports (Dec 29): what someone can see
// and do on either side of a block, nothing left behind by a deleted post,
// one report per person, and a member count that's right after joining.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { app, createCommunity, createPost, request, signUp } from './helpers.js'
import q from '../server/db.js'

const say = async (who, body, more = {}) => {
  const r = await who.agent.post('/api/posts').send({ audience: 'public', body, ...more })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return r.body.post
}
const block = async (who, other) => expect((await who.agent.post(`/api/users/${other.user.id}/block`)).body.blocked).toBe(true)
const bell = async (who) => (await who.agent.get('/api/notifications')).body
const take = (who, post, body) => who.agent.post(`/api/posts/${post.id}/comments`).send({ body })
const ids = (r) => r.body.posts.map((p) => p.id)

describe('a block works both ways', () => {
  let chi, emeka, dayo, group, post, inGroup
  beforeAll(async () => {
    chi = await signUp('Chi'); emeka = await signUp('Emeka'); dayo = await signUp('Dayo')
    group = await createCommunity(dayo.agent)
    for (const who of [chi, emeka]) await who.agent.post(`/api/communities/${group.id}/join`)
    post = await say(chi, 'Rooftop dinner #blockcheck')
    inGroup = await createPost(chi.agent, group.id, 'Rooftop plans')
    await block(chi, emeka)
  })

  it('leaves their posts out of lists, tags, the profile and direct links', async () => {
    const theirs = await say(emeka, 'Beach day #blockcheck')
    for (const [who, hidden] of [[emeka, post], [chi, theirs]]) {
      expect((await who.agent.get(`/api/posts/${hidden.id}`)).status).toBe(404)
      expect(ids(await who.agent.get('/api/tags/blockcheck'))).not.toContain(hidden.id)
      expect(ids(await who.agent.get('/api/feed'))).not.toContain(hidden.id)
      expect(ids(await who.agent.get(`/api/posts?author=${hidden.author.id}`))).toEqual([])
    }
    expect(ids(await emeka.agent.get(`/api/posts?community=${group.id}`))).toEqual([])
    expect((await emeka.agent.get(`/api/users/${chi.user.id}`)).body.user.stats.posts).toBe(0)
  })

  it('refuses sparks, looms, takes and votes, including through someone else’s loom', async () => {
    for (const p of [post, inGroup]) {
      expect((await emeka.agent.post(`/api/posts/${p.id}/spark`).send({ kind: 'spark' })).status).toBe(404)
      expect((await emeka.agent.post(`/api/posts/${p.id}/loom`).send({ to: 'public' })).status).toBe(404)
      expect((await take(emeka, p, 'Hello there')).status).toBe(404)
      expect((await emeka.agent.post('/api/vote').send({ targetType: 'post', targetId: p.id, value: 1 })).status).toBe(404)
    }
    const loom = (await dayo.agent.post(`/api/posts/${post.id}/loom`).send({ to: 'public', note: 'Nice one' })).body.post
    const seen = (await emeka.agent.get(`/api/posts/${loom.id}`)).body.post
    expect(seen.loomOf).toEqual({ missing: true })
    const named = (await dayo.agent.post(`/api/posts/${inGroup.id}/loom`).send({ to: 'community', communityId: group.id })).body.post
    expect(named.title).toBe('Loomed: Rooftop plans')
    expect((await emeka.agent.get(`/api/posts/${named.id}`)).body.post.title).toBe('Loomed post')
    expect((await emeka.agent.post(`/api/posts/${loom.id}/loom`).send({ to: 'public' })).status).toBe(403)
    expect(await q.get('SELECT 1 FROM posts WHERE author_id = ? AND loom_of = ?', emeka.user.id, post.id)).toBeFalsy()
  })

  it('changes nothing for other members and signed-out visitors', async () => {
    expect((await dayo.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    expect((await request(app).get(`/api/posts/${post.id}`)).status).toBe(200)
    expect(ids(await request(app).get('/api/tags/blockcheck'))).toContain(post.id)
  })

  it('still lets either of them report the other, or a post', async () => {
    const send = (who, targetType, targetId) => who.agent.post('/api/reports').send({ targetType, targetId, reason: 'Spam' })
    expect((await send(emeka, 'post', post.id)).status).toBe(200)
    expect((await send(emeka, 'user', chi.user.id)).status).toBe(200)
    expect((await send(chi, 'user', emeka.user.id)).status).toBe(200)
  })

  it('hides nothing from the people who look after a community, or from admins', async () => {
    await block(chi, dayo)
    expect((await dayo.agent.get(`/api/posts/${inGroup.id}`)).status).toBe(200)
    expect(ids(await dayo.agent.get(`/api/posts?community=${group.id}`))).toContain(inGroup.id)
    // Only the posts they look after, and only to look after them.
    expect((await dayo.agent.get(`/api/posts/${post.id}`)).status).toBe(404)
    expect((await take(dayo, inGroup, 'Hi')).status).toBe(403)
    const report = (await dayo.agent.get('/api/mod/reports')).body.reports
    expect(Array.isArray(report)).toBe(true)
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', emeka.user.id)
    expect((await emeka.agent.get(`/api/posts/${post.id}`)).status).toBe(200)
    await q.run('UPDATE users SET is_admin = 0 WHERE id = ?', emeka.user.id)
  })
})

describe('notifications', () => {
  let me, other
  beforeEach(async () => { me = await signUp('Ada'); other = await signUp('Bola') })

  it('has nothing from someone they blocked, even from before', async () => {
    const post = await say(me, 'Market run on Saturday')
    await take(other, post, 'Count me in')
    await other.agent.post(`/api/posts/${post.id}/spark`).send({ kind: 'spark' })
    await other.agent.post(`/api/posts/${post.id}/loom`).send({ to: 'public' })
    await me.agent.post(`/api/users/${other.user.id}/bell`)
    await say(other, 'Something new from me')
    const before = await bell(me)
    for (const k of ['comments', 'sparks', 'looms', 'bellPosts']) expect(before[k], k).toHaveLength(1)
    await block(me, other)
    expect(JSON.stringify(await bell(me))).not.toContain(other.user.id)
    expect((await me.agent.get('/api/notifications/count')).body.count).toBe(0)
  })

  it('forgets a post once it’s deleted, for its author and everyone else', async () => {
    const third = await signUp('Chidi')
    const post = await say(me, 'Lost keys near the bridge')
    await take(other, post, 'I saw them')
    await take(third, post, 'Me too')
    await third.agent.post(`/api/posts/${post.id}/spark`).send({ kind: 'spark' })
    await third.agent.post(`/api/posts/${post.id}/loom`).send({ to: 'public' })
    expect(JSON.stringify(await bell(me))).toContain('Lost keys')
    expect((await bell(other)).threads).toHaveLength(1)
    await me.agent.delete(`/api/posts/${post.id}`)
    for (const who of [me, other]) {
      const list = await bell(who)
      expect(JSON.stringify(list)).not.toMatch(/Lost keys|I saw them|Me too/)
    }
  })
})

describe('My Stash', () => {
  it('names only the saved posts someone can still open', async () => {
    const author = await signUp('Author')
    const reader = await signUp('Reader')
    const kept = await say(author, 'Still here')
    const gone = await say(author, 'Soon deleted')
    await reader.agent.post(`/api/users/${author.user.id}/follow`)
    const followers = await say(author, 'For followers', { audience: 'followers' })
    const ask = async (who = reader.agent) => (await who.get(`/api/stash/posts?ids=${[kept, gone, followers].map((p) => p.id)},nothing`)).body.posts.map((p) => p.title).sort()
    expect(await ask()).toEqual(['For followers', 'Soon deleted', 'Still here'])
    const loom = (await reader.agent.post(`/api/posts/${gone.id}/loom`).send({ to: 'public' })).body.post
    const loomName = async () => (await reader.agent.get(`/api/stash/posts?ids=${loom.id}`)).body.posts[0].title
    expect(await loomName()).toBe('Soon deleted')
    await author.agent.delete(`/api/posts/${gone.id}`)
    expect(await loomName()).toBe('Post')
    await reader.agent.post(`/api/users/${author.user.id}/follow`)
    expect(await ask()).toEqual(['Still here'])
    expect(await ask(request(app))).toEqual(['Still here'])
    await block(author, reader)
    expect(await ask()).toEqual([])
    expect((await reader.agent.get('/api/stash/posts')).body.posts).toEqual([])
  })
})

describe('reporting a post or a take', () => {
  it('keeps one open report per person, and takes a new one once it’s dealt with', async () => {
    const owner = await signUp('Owner'), a = await signUp('A'), b = await signUp('B')
    const group = await createCommunity(owner.agent)
    const post = await createPost(owner.agent, group.id)
    const c = (await take(owner, post, 'A take')).body.comments[0]
    const count = async (id) => (await q.get('SELECT COUNT(*)::int AS n FROM reports WHERE target_id = ?', id)).n
    for (const [targetType, targetId] of [['post', post.id], ['comment', c.id]]) {
      const send = (who) => who.agent.post('/api/reports').send({ targetType, targetId, reason: 'Spam' })
      for (const who of [a, a, b]) expect((await send(who)).status).toBe(200)
      expect(await count(targetId)).toBe(2)
      await q.run("UPDATE reports SET status = 'resolved' WHERE target_id = ?", targetId)
      await send(a)
      expect(await count(targetId)).toBe(3)
    }
  })
})

describe('joining and leaving', () => {
  it('answers with the new member count', async () => {
    const owner = await signUp('Owner2'), member = await signUp('Member2')
    const group = await createCommunity(owner.agent)
    expect((await member.agent.post(`/api/communities/${group.id}/join`)).body.community.memberCount).toBe(2)
    expect((await member.agent.post(`/api/communities/${group.id}/leave`)).body.community.memberCount).toBe(1)
  })
})

describe('the words a loom borrows from the post it spreads', () => {
  let ada, bola, chidi, group, post, loom
  const send = (who, to, p) => who.agent.post(`/api/messages/${to.user.id}`).send({ body: 'See this', context: { kind: 'post', id: p.id } })
  const card = async (who, other) => (await who.agent.get(`/api/messages/${other.user.id}`)).body.messages.at(-1).context
  const listed = async (who, other) => (await who.agent.get('/api/messages')).body.conversations.find((c) => c.other.id === other.user.id).context
  const stashed = async (who) => (await who.agent.get(`/api/stash/posts?ids=${loom.id}`)).body.posts[0].title
  beforeEach(async () => {
    ada = await signUp('Ada'); bola = await signUp('Bola'); chidi = await signUp('Chidi')
    group = await createCommunity(ada.agent)
    for (const who of [bola, chidi]) await who.agent.post(`/api/communities/${group.id}/join`)
    post = await createPost(ada.agent, group.id, 'Borrowed ladder')
    loom = (await bola.agent.post(`/api/posts/${post.id}/loom`).send({ to: 'community', communityId: group.id })).body.post
  })

  it('are kept everywhere while the reader can see that post', async () => {
    await chidi.agent.post(`/api/posts/${loom.id}/spark`).send({ kind: 'spark' })
    await bola.agent.patch('/api/me').send({ settings: { activityPublic: true } })
    expect((await bell(bola)).sparks[0].postTitle).toBe('Loomed: Borrowed ladder')
    expect(await stashed(chidi)).toBe('Loomed: Borrowed ladder')
    expect(JSON.stringify((await bola.agent.get(`/api/users/${bola.user.id}`)).body.user.activity)).toContain('Loomed: Borrowed ladder')
    expect((await send(bola, chidi, loom)).body.message.context.title).toBe('Loomed: Borrowed ladder')
    expect((await card(chidi, bola)).title).toBe('Loomed: Borrowed ladder')
  })

  it('go everywhere once that post is deleted, in messages sent before and after', async () => {
    await chidi.agent.post(`/api/posts/${loom.id}/spark`).send({ kind: 'spark' })
    await send(bola, chidi, loom)
    await ada.agent.delete(`/api/posts/${post.id}`)
    expect((await card(chidi, bola)).title).toBe('Loomed post')
    expect((await listed(chidi, bola)).title).toBe('Loomed post')
    expect((await send(bola, chidi, loom)).body.message.context.title).toBe('Loomed post')
    expect((await q.get('SELECT context FROM dm_messages WHERE from_id = ? ORDER BY created_at DESC LIMIT 1', bola.user.id)).context).not.toContain('ladder')
    expect((await bell(bola)).sparks[0].postTitle).toBe('Loomed post')
    expect(await stashed(chidi)).toBe('Loomed post')
    const again = (await chidi.agent.post(`/api/posts/${loom.id}/loom`).send({ to: 'community', communityId: group.id })).body.post
    expect(again.title).not.toContain('ladder')
    for (const path of ['/api/mod/dashboard', '/api/me/export']) expect(JSON.stringify((await bola.agent.get(path)).body.posts ?? (await ada.agent.get(path)).body.activity), path).not.toContain('Loomed: Borrowed')
  })

  it('aren’t shown in a message to someone across a block from its author', async () => {
    await send(bola, chidi, loom)
    await block(chidi, ada)
    expect((await card(chidi, bola)).title).toBe('Loomed post')
    expect((await card(bola, chidi)).title).toBe('Loomed: Borrowed ladder')
  })

  it('and a card about a post that’s gone says only that', async () => {
    await send(bola, chidi, post)
    expect(await card(chidi, bola)).toMatchObject({ title: 'Borrowed ladder', link: `/post/${post.id}` })
    await ada.agent.delete(`/api/posts/${post.id}`)
    for (const c of [await card(chidi, bola), await listed(chidi, bola)]) expect(c).toMatchObject({ title: 'a post that isn’t available', image: '', link: '', expired: true })
  })
})

describe('odd requests', () => {
  it('several reports at once leave one open', async () => {
    const owner = await signUp('Owner3'), member = await signUp('Member3')
    const post = await say(owner, 'Report me once')
    const job = (await owner.agent.post('/api/jobs').send({ title: 'Paint a fence', category: 'Moving' })).body.job
    for (const [targetType, targetId] of [['post', post.id], ['job', job.id], ['user', owner.user.id]]) {
      const all = await Promise.all(Array.from({ length: 6 }, () => member.agent.post('/api/reports').send({ targetType, targetId, reason: 'Spam' })))
      expect(all.map((r) => r.status)).toEqual(Array(6).fill(200))
      expect((await q.get('SELECT COUNT(*)::int AS n FROM reports WHERE target_id = ?', targetId)).n, targetType).toBe(1)
    }
  })

  it('My Stash skips ids that can’t be a post’s', async () => {
    const who = await signUp('Reader2')
    const post = await say(who, 'A real one')
    const r = await who.agent.get(`/api/stash/posts?ids=%00,${post.id},%27`)
    expect(r.status).toBe(200)
    expect(r.body.posts.map((p) => p.id)).toEqual([post.id])
    expect((await who.agent.get('/api/stash/posts?ids=%00')).body.posts).toEqual([])
  })
})
