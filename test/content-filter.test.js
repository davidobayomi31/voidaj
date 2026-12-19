// A professional-tone filter: plainly abusive or explicit words are refused
// in posts, takes and messages; ordinary words and names are not.
import { describe, expect, it } from 'vitest'
import { signUp } from './helpers.js'
import { findBlocked } from '../server/content-filter.js'

describe('content filter', () => {
  it('catches blocked words, including look-alikes, but not normal text', () => {
    expect(findBlocked('this is f*ck1ng bad')).toBe('fucking')
    expect(findBlocked('Send nudes')).toBe('nudes')
    expect(findBlocked('Hello! I do furniture in Abuja, please patronize')).toBeNull()
    expect(findBlocked('Dick is my cousin, a Scunthorpe classic')).toBeNull()
  })
  it('refuses a post and a take with blocked words, allows a clean one', async () => {
    const a = await signUp('Clean Poster')
    const bad = await a.agent.post('/api/posts').send({ audience: 'public', body: 'you are a stupid bitch' })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toMatch(/respectful/)
    const ok = await a.agent.post('/api/posts').send({ audience: 'public', body: 'Hiring a plumber in Lekki this weekend' })
    expect(ok.status).toBe(200)
    const take = await a.agent.post(`/api/posts/${ok.body.post.id}/comments`).send({ body: 'what a shit idea' })
    expect(take.status).toBe(400)
  })
  it('refuses a direct message with blocked words', async () => {
    const a = await signUp('Sender F')
    const b = await signUp('Receiver F')
    expect((await a.agent.post(`/api/messages/${b.user.id}`).send({ body: 'send nudes' })).status).toBe(400)
  })
})
