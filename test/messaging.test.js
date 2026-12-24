// Direct messages, "who can message me", and group chats. These guard the
// privacy rules: a member who only takes messages from connections (or
// from nobody) can't be messaged cold, and group chats are members-only.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'

const setMessages = (agent, messages) => agent.patch('/api/auth/me').send({ settings: { messages } })

describe('direct messages', () => {
  it('delivers a message and marks it read when the other person opens the thread', async () => {
    const ada = await signUp('Ada Sender')
    const bo = await signUp('Bo Receiver')
    const sent = await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: 'Hi Bo' })
    expect(sent.status).toBe(200)
    expect(sent.body.message.body).toBe('Hi Bo')

    const inbox = (await bo.agent.get('/api/messages')).body.conversations
    const convo = inbox.find((c) => c.other.id === ada.user.id)
    expect(convo).toMatchObject({ lastMessage: 'Hi Bo', unread: 1, request: true })

    const thread = await bo.agent.get(`/api/messages/${ada.user.id}`)
    expect(thread.body.messages.map((m) => m.body)).toEqual(['Hi Bo'])
    const after = (await bo.agent.get('/api/messages')).body.conversations.find((c) => c.other.id === ada.user.id)
    expect(after.unread).toBe(0)
  })

  it('refuses an empty message and an unknown recipient', async () => {
    const ada = await signUp()
    const bo = await signUp()
    expect((await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: '   ' })).status).toBe(400)
    expect((await ada.agent.post('/api/messages/u-does-not-exist').send({ body: 'hi' })).status).toBe(404)
  })

  it('needs you to be signed in', async () => {
    const bo = await signUp()
    const { request, app } = await import('./helpers.js')
    expect((await request(app).post(`/api/messages/${bo.user.id}`).send({ body: 'hi' })).status).toBe(401)
  })

  it('respects "nobody": no new conversations', async () => {
    const ada = await signUp()
    const bo = await signUp('Bo Private')
    await setMessages(bo.agent, 'nobody')
    const res = await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: 'hello?' })
    expect(res.status).toBe(403)
    expect(res.body.error).toMatch(/isn’t taking new messages/)
  })

  it('respects "connections only" until you are connected', async () => {
    const ada = await signUp()
    const bo = await signUp('Bo Connections')
    await setMessages(bo.agent, 'connections')
    expect((await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: 'cold' })).status).toBe(403)
    await ada.agent.post(`/api/users/${bo.user.id}/connect`)
    expect((await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: 'now connected' })).status).toBe(200)
  })

  it('keeps an existing conversation open after the recipient tightens their setting', async () => {
    const ada = await signUp()
    const bo = await signUp()
    await bo.agent.post(`/api/messages/${ada.user.id}`).send({ body: 'Bo wrote first' })
    await setMessages(bo.agent, 'nobody')
    expect((await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: 'reply' })).status).toBe(200)
  })

  it('takes a job as context from the database, not from the client', async () => {
    const poster = await signUp('Job Poster')
    const asker = await signUp()
    const job = (await poster.agent.post('/api/jobs').send({ title: 'Fix a gate', category: 'Repairs', budget: '₦8,000' })).body.job
    const res = await asker.agent.post(`/api/messages/${poster.user.id}`)
      .send({ body: 'Is this still open?', context: { kind: 'job', id: job.id, title: 'FAKE TITLE' } })
    expect(res.status).toBe(200)
    expect(res.body.message.context).toMatchObject({ kind: 'job', id: job.id, title: 'Fix a gate' })
  })

  it('drops a context that points at nothing', async () => {
    const ada = await signUp()
    const bo = await signUp()
    const res = await ada.agent.post(`/api/messages/${bo.user.id}`).send({ body: 'hi', context: { kind: 'job', id: 'j-missing' } })
    expect(res.status).toBe(200)
    expect(res.body.message.context ?? null).toBeNull()
  })
})

describe('group chats', () => {
  it('is invite-only: strangers can’t see, join or read it until someone in it adds them', async () => {
    const owner = await signUp('Chat Owner')
    const other = await signUp('Chat Visitor')
    const chat = (await owner.agent.post('/api/chats').send({ name: 'Yaba builders' })).body.chat
    expect(chat.name).toBe('Yaba builders')

    expect((await owner.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'Welcome' })).status).toBe(200)
    expect((await other.agent.get(`/api/chats/${chat.id}/messages`)).status).toBe(403)
    expect((await other.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'let me in' })).status).toBe(403)

    expect((await other.agent.post(`/api/chats/${chat.id}/join`)).status).toBe(403)
    expect((await other.agent.get('/api/chats')).body.chats.some((c) => c.id === chat.id)).toBe(false)
    expect((await other.agent.get(`/api/chats/${chat.id}/members`)).status).toBe(403)
    // Nor can they add themselves.
    expect((await other.agent.post(`/api/chats/${chat.id}/members`).send({ userId: other.user.id })).status).toBe(403)

    expect((await owner.agent.post(`/api/chats/${chat.id}/members`).send({ userId: other.user.id })).body.chat.memberCount).toBe(2)
    expect((await other.agent.get('/api/chats')).body.chats.some((c) => c.id === chat.id)).toBe(true)
    const told = (await other.agent.get('/api/notifications')).body.groupAdds
    expect(told).toHaveLength(1)
    expect(told[0]).toMatchObject({ chatId: chat.id, chatName: 'Yaba builders' })
    const msgs = (await other.agent.get(`/api/chats/${chat.id}/messages`)).body.messages
    expect(msgs.map((m) => m.body)).toEqual(['Welcome'])
  })

  it('adding someone respects blocks and who they let message them', async () => {
    const owner = await signUp('Group Maker')
    const shy = await signUp('Shy Person')
    const wary = await signUp('Wary Person')
    const chat = (await owner.agent.post('/api/chats').send({ name: 'Quiet ones' })).body.chat
    const add = (id) => owner.agent.post(`/api/chats/${chat.id}/members`).send({ userId: id })
    await setMessages(shy.agent, 'nobody')
    expect((await add(shy.user.id)).status).toBe(403)
    await wary.agent.post(`/api/users/${owner.user.id}/block`)
    expect((await add(wary.user.id)).status).toBe(403)
    expect((await add('u-does-not-exist')).status).toBe(404)
    expect((await owner.agent.get(`/api/chats/${chat.id}/members`)).body.members).toHaveLength(1)
  })

  it('lets the owner remove people, anyone leave, and passes the owner’s job on', async () => {
    const [owner, bo, cy] = [await signUp('First Owner'), await signUp('Bo Member'), await signUp('Cy Member')]
    const chat = (await owner.agent.post('/api/chats').send({ name: 'Trip' })).body.chat
    const url = `/api/chats/${chat.id}/members`
    await owner.agent.post(url).send({ userId: bo.user.id })
    // Any member can add; only the owner can remove.
    expect((await bo.agent.post(url).send({ userId: cy.user.id })).status).toBe(200)
    expect((await bo.agent.delete(`${url}/${cy.user.id}`)).status).toBe(403)
    expect((await owner.agent.delete(`${url}/${cy.user.id}`)).status).toBe(200)
    expect((await cy.agent.get(`/api/chats/${chat.id}/messages`)).status).toBe(403)
    expect((await cy.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'still here?' })).status).toBe(403)

    expect((await owner.agent.delete(`${url}/${owner.user.id}`)).status).toBe(200)
    expect((await owner.agent.get(`/api/chats/${chat.id}/messages`)).status).toBe(403)
    expect((await bo.agent.get(url)).body).toMatchObject({ ownerId: bo.user.id, canRemove: true })
  })

  it('keeps a community’s chats to that community’s members', async () => {
    const [host, member, stranger] = [await signUp('Room Host'), await signUp('Room Member'), await signUp('Room Stranger')]
    const made = await host.agent.post('/api/communities').send({ name: `Rooms ${Date.now()}`, description: 'A place to test community chats.', category: 'Tech', city: 'Lagos' })
    const community = made.body.community
    expect(community?.id).toBeTruthy()
    expect((await stranger.agent.post('/api/chats').send({ name: 'Sneaky', communityId: community.id })).status).toBe(403)
    const chat = (await host.agent.post('/api/chats').send({ name: 'Weekend', communityId: community.id })).body.chat
    await host.agent.post(`/api/chats/${chat.id}/messages`).send({ body: 'Members only' })

    const rooms = async (who) => (await who.agent.get(`/api/chats?community=${community.id}`)).body.chats
    expect(await rooms(stranger)).toEqual([])
    expect((await stranger.agent.post(`/api/chats/${chat.id}/join`)).status).toBe(403)

    await member.agent.post(`/api/communities/${community.id}/join`)
    // Listed, but what's said stays hidden until they join the room.
    expect(await rooms(member)).toMatchObject([{ id: chat.id, joined: false, lastMessage: null }])
    expect((await member.agent.get(`/api/chats/${chat.id}/messages`)).status).toBe(403)
    expect((await member.agent.post(`/api/chats/${chat.id}/join`)).status).toBe(200)
    expect((await rooms(member))[0].lastMessage).toBe('Members only')
    // Leaving the community closes its rooms too.
    await member.agent.post(`/api/communities/${community.id}/leave`)
    expect((await member.agent.get(`/api/chats/${chat.id}/messages`)).status).toBe(403)
    expect((await member.agent.get('/api/chats')).body.chats.some((c) => c.id === chat.id)).toBe(false)
  })

  it('joining a chat you are already in is harmless', async () => {
    const owner = await signUp()
    const chat = (await owner.agent.post('/api/chats').send({ name: 'Twice' })).body.chat
    const again = await owner.agent.post(`/api/chats/${chat.id}/join`)
    expect(again.status).toBe(200)
  })

  it('needs a name, and 404s for a chat that does not exist', async () => {
    const owner = await signUp()
    expect((await owner.agent.post('/api/chats').send({ name: '  ' })).status).toBe(400)
    expect((await owner.agent.post('/api/chats/gc-missing/join')).status).toBe(404)
  })
})

describe('notifications', () => {
  it('lists new followers and replies to your posts, not your own replies', async () => {
    const author = await signUp('Post Author')
    const fan = await signUp('Fan')
    const post = (await author.agent.post('/api/posts').send({ audience: 'public', body: 'Hello Lagos' })).body.post
    await fan.agent.post(`/api/users/${author.user.id}/follow`)
    await fan.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'Welcome!' })
    await author.agent.post(`/api/posts/${post.id}/comments`).send({ body: 'Thanks' })

    const n = (await author.agent.get('/api/notifications')).body
    expect(n.followers.map((f) => f.user.id)).toContain(fan.user.id)
    expect(n.comments.map((c) => c.text)).toEqual(['Welcome!'])
  })
})
