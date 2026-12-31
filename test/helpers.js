import crypto from 'crypto'
import request from 'supertest'
import app from '../server/index.js'
import { transaction } from '../server/db.js'

export { app, request }

const unique = () => crypto.randomUUID().slice(0, 8)

// A signed-in user. The Supertest agent keeps the session cookie, so every
// request made through `agent` is made as this user.
export async function signUp(name = 'Test User') {
  const agent = request.agent(app)
  const email = `user-${unique()}@example.com`
  const password = 'correct-horse-battery'
  const res = await agent.post('/api/auth/register').send({ name, email, password, birthDate: '2000-01-01' })
  if (res.status !== 200) throw new Error(`sign-up failed: ${res.status} ${JSON.stringify(res.body)}`)
  return { agent, user: res.body.user, email, password }
}

export async function createCommunity(agent, name = `Community ${unique()}`) {
  const res = await agent.post('/api/communities').send({ name, tags: ['testing'] })
  if (res.status !== 200) throw new Error(`create community failed: ${res.status} ${JSON.stringify(res.body)}`)
  return res.body.community
}

export async function createPost(agent, communityId, title = 'A test discussion') {
  const res = await agent.post('/api/posts').send({ communityId, title, body: 'Body text' })
  if (res.status !== 200) throw new Error(`create post failed: ${res.status} ${JSON.stringify(res.body)}`)
  return res.body.post
}

// Sends `n` requests that all reach the same database row before any of them
// can change it: `lock` holds the row until every one is waiting for it.
export async function allAtOnce(n, lock, id, send) {
  let sent
  await transaction(async (t) => {
    await t.get(lock, id)
    sent = Promise.all(Array.from({ length: n }, () => send()))
    for (let i = 0; i < 200; i++) {
      const { waiting } = await t.get("SELECT COUNT(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")
      if (waiting >= n) return
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error('the requests never lined up')
  })
  return sent
}
