// A service is someone offering work, not hiring. Nuel, Dec 28, about a
// service in "Matches for you": "It's under jobs".
import { describe, it, expect } from 'vitest'
import { signUp } from './helpers.js'

describe('services stay out of lists that promise jobs', () => {
  it('in job matches and in For you', async () => {
    const me = await signUp('Job Seeker')
    const other = await signUp('Someone Else')
    await me.agent.patch('/api/auth/me').send({ jobSkills: ['tutoring'], city: 'Jos' }).expect(200)
    const tag = Date.now()
    const make = async (kind) => (await other.agent.post('/api/jobs').send({ kind, title: `${kind} ${tag}`, category: 'tutoring', city: 'Jos', budget: '5,000' })).body.job.id
    const [job, service] = [await make('job'), await make('service')]
    const matches = (await me.agent.get('/api/jobs?matchMine=1')).body.jobs
    expect(matches.map((j) => j.id)).toContain(job)
    expect(matches.filter((j) => j.kind === 'service')).toEqual([])
    const forYou = (await me.agent.get('/api/suggestions')).body.jobs
    expect(forYou.length).toBeGreaterThan(0)
    expect(forYou.filter((j) => j.kind === 'service')).toEqual([])
    // Still in the whole list, marked as a service.
    expect((await me.agent.get('/api/jobs')).body.jobs.find((j) => j.id === service).kind).toBe('service')
  })
})
