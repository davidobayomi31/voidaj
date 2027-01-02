import { describe, it, expect, vi, beforeAll } from 'vitest'
import fs from 'fs'
import { TOPICS, matchTopics } from '../src/guide-topics.js'

// Pretend a Claude API key is configured, and replace the SDK with a fake
// whose reply we control, so the test can see what's sent and check what the
// server does with the answer without calling a real model.
const fake = vi.hoisted(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key'
  return { reply: null, fail: false, sent: [] }
})

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = {
      create: async (request) => {
        fake.sent.push(request)
        if (fake.fail) throw new Error('upstream outage')
        return { content: [{ type: 'text', text: typeof fake.reply === 'string' ? fake.reply : JSON.stringify(fake.reply) }] }
      },
    }
  },
}))

const { app, request, signUp } = await import('./helpers.js')

const number = (title) => TOPICS.findIndex((t) => t.title === title) + 1

describe('the Companion', () => {
  let me
  const ask = (message, who = me) => who.agent.post('/api/companion').send({ message })

  beforeAll(async () => { me = await signUp('Quintessa Wanderer') })

  it('is for members', async () => {
    expect((await request(app).post('/api/companion').send({ message: 'tickets' })).status).toBe(401)
    expect((await ask('   ')).status).toBe(400)
  })

  it('shows the places Claude picked from the list, and nothing it made up', async () => {
    fake.fail = false
    fake.reply = { message: 'They’re under Tickets.', places: [number('See my tickets'), 999, 0, 'x', number('See my tickets')] }
    const res = await ask('where are my tickets')
    expect(res.status).toBe(200)
    expect(res.body.source).toBe('llm')
    expect(res.body.reply).toBe('They’re under Tickets.')
    expect(res.body.places).toEqual([{ title: 'See my tickets', how: TOPICS[number('See my tickets') - 1].how, to: '/tickets', tour: false }])
  })

  it('sends the question and the list of places, and nothing about the member', async () => {
    fake.sent.length = 0
    fake.reply = { message: 'Here.', places: [] }
    await ask('how do I change my password?')
    const [sent] = fake.sent
    expect(sent.messages).toEqual([{ role: 'user', content: 'how do I change my password?' }])
    expect(JSON.stringify(sent)).not.toContain('Quintessa')
    expect(JSON.stringify(sent)).not.toContain(me.user.id)
  })

  it('cuts a very long question short', async () => {
    fake.sent.length = 0
    await ask('a'.repeat(5000))
    expect(fake.sent[0].messages[0].content).toHaveLength(1000)
  })

  it('matches the words instead when Claude fails or answers badly', async () => {
    for (const [fail, reply] of [[true, null], [false, 'no braces here']]) {
      fake.fail = fail; fake.reply = reply
      const res = await ask('how do I change my password?')
      expect(res.body.source).toBe('rules')
      expect(res.body.places[0].to).toBe('/settings/account')
    }
    fake.fail = true
    const lost = await ask('zzqx')
    expect(lost.body.places.map((p) => p.to)).toEqual(['/report'])
  })
})

describe('the list of places', () => {
  it('only points at pages the site has', () => {
    const routes = new Set([...fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8').matchAll(/path="\/([^"/:]*)/g)].map((m) => m[1]))
    for (const t of TOPICS.filter((x) => !x.tour)) expect(routes, t.title).toContain(t.to.slice(1).split(/[/?]/)[0])
  })

  it('finds the right place for the questions it suggests', () => {
    const first = (q) => matchTopics(q)[0]?.title
    expect(first('How do I change my password?')).toBe('Change my password or email')
    expect(first('Where are my tickets?')).toBe('See my tickets')
    expect(first('How do I post a job?')).toBe('Find a job or hire someone')
    expect(first('How do I get verified?')).toBe('Get verified (VOIDAJ ID)')
    expect(first('Something isn’t working')).toBe('Report a problem with the site')
  })
})

describe('the daily limit', () => {
  it('answers 20 questions a day from one member, even sent all at once, and not a 21st', async () => {
    const was = process.env.RATE_LIMITS
    const asker = await signUp('Many Questions')
    const other = await signUp('Few Questions')
    process.env.RATE_LIMITS = 'on'
    try {
      fake.fail = false
      fake.reply = { message: 'Here you go', places: [] }
      const ask = (who) => who.agent.post('/api/companion').send({ message: 'Where are my tickets?' })
      const answers = await Promise.all(Array.from({ length: 30 }, () => ask(asker)))
      expect(answers.filter((r) => r.status === 200).length).toBeLessThanOrEqual(20)
      let last = await ask(asker)
      for (let i = 0; i < 20 && last.status === 200; i++) last = await ask(asker)
      expect(last.status).toBe(429)
      expect(last.body.error).toContain('20 questions')
      expect((await ask(other)).status).toBe(200)
    } finally { if (was === undefined) delete process.env.RATE_LIMITS; else process.env.RATE_LIMITS = was }
  })
})
