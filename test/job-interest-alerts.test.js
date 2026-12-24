// Whoever posted a job hears when someone wants to do it: the bell and an
// email (David, Dec 24).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signUp } from './helpers.js'

const limits = process.env.RATE_LIMITS
const realFetch = globalThis.fetch
const watchEmails = () => {
  const sent = []
  process.env.RESEND_API_KEY = 'test'
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
    if (!String(url).includes('api.resend.com')) return realFetch(url, opts)
    sent.push(JSON.parse(opts.body))
    return { ok: true, status: 200, json: async () => ({ id: 'x' }), text: async () => '' }
  })
  return sent
}
afterEach(() => { vi.restoreAllMocks(); delete process.env.RESEND_API_KEY; if (limits === undefined) delete process.env.RATE_LIMITS; else process.env.RATE_LIMITS = limits })
const postJob = async (who, over = {}) => (await who.agent.post('/api/jobs').send({ title: 'Fix a tap', category: 'plumbing', budget: '5,000', currency: 'NGN', ...over })).body.job
const bell = async (who) => (await who.agent.get('/api/notifications/count')).body.count
const alerts = async (who) => (await who.agent.get('/api/notifications')).body.jobInterest

describe('someone wants to do your job', () => {
  it('raises the bell and sends one email, however often they tap', async () => {
    const [poster, worker] = [await signUp('Pat Poster'), await signUp('Wale Worker')]
    const job = await postJob(poster)
    await poster.agent.post('/api/notifications/seen')
    process.env.RATE_LIMITS = 'on' // one email a day is a limit, and tests run without them
    const sent = watchEmails()
    const before = await bell(poster)
    const tap = () => worker.agent.post(`/api/jobs/${job.id}/interest`)
    await tap()
    expect(await bell(poster)).toBe(before + 1)
    expect(await alerts(poster)).toMatchObject([{ jobId: job.id, jobTitle: 'Fix a tap', offer: '', user: { id: worker.user.id } }])
    expect(sent).toHaveLength(1)
    expect([sent[0].to].flat()).toContain(poster.user.email)
    expect(sent[0].subject).toBe('Wale Worker wants to do your job: Fix a tap')
    await tap() // takes it back
    expect(await alerts(poster)).toEqual([])
    await tap()
    expect(sent).toHaveLength(1)
    expect(await alerts(worker)).toEqual([])
  })

  it('says how much an offer is', async () => {
    const [poster, worker] = [await signUp('Pat Poster'), await signUp('Olu Offer')]
    const job = await postJob(poster, { openToOffers: true })
    const sent = watchEmails()
    expect((await worker.agent.post(`/api/jobs/${job.id}/offer`).send({ offer: '₦4,500' })).status).toBe(200)
    expect((await alerts(poster))[0].offer).toBe('₦4,500')
    expect(sent[0].text).toContain('₦4,500')
  })

  it('stays quiet when job notifications are off', async () => {
    const [poster, worker] = [await signUp('Quiet Poster'), await signUp('Wale Worker')]
    const job = await postJob(poster)
    await poster.agent.patch('/api/auth/me').send({ settings: { notify: { jobs: false } } })
    const sent = watchEmails()
    await worker.agent.post(`/api/jobs/${job.id}/interest`)
    expect(await alerts(poster)).toEqual([])
    expect(sent).toHaveLength(0)
  })
})
