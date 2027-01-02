// What the QA robot and the live check post on GitHub (scripts/qa-tell.mjs).
import { describe, expect, it } from 'vitest'
import { mark, message, tell } from '../scripts/qa-tell.mjs'

const bot = { login: 'github-actions[bot]' }
const setup = (had = []) => {
  const calls = []
  const gh = (args, input) => { if (args.includes('--paginate')) return JSON.stringify([had]); calls.push([args[args.indexOf('--method') + 1], args[1].replace('repos/a/b/', ''), JSON.parse(input)]); return '{}' }
  return { calls, go: (o) => tell({ name: 'QA robot', report: 'found it', repo: 'a/b', run: 'http://run', gh, ...o }) }
}
describe('telling GitHub what a check found', () => {
  it('writes one comment on a pull request, then rewrites it', () => {
    const a = setup(); expect(a.go({ pr: '7', passed: false })).toBe('comment')
    expect(a.calls[0].slice(0, 2)).toEqual(['POST', 'issues/7/comments'])
    const b = setup([{ id: 5, user: bot, body: mark('QA robot') }]); expect(b.go({ pr: '7', passed: true })).toBe('rewrite')
    expect(b.calls.map((c) => c.slice(0, 2))).toEqual([['PATCH', 'issues/comments/5']])
  })
  it('opens one issue, adds to it, and closes it when the check passes', () => {
    const had = [{ number: 9, user: bot, body: `${mark('QA robot')} x` }]
    const a = setup(); expect(a.go({ passed: false })).toBe('open'); expect(a.calls[0][2].labels).toEqual(['bug'])
    const b = setup(had); expect(b.go({ passed: false })).toBe('again'); expect(b.calls).toHaveLength(1)
    const c = setup(had); expect(c.go({ passed: true })).toBe('close'); expect(c.calls.at(-1)[2].state).toBe('closed')
    const d = setup(); expect(d.go({ passed: true })).toBe('nothing'); expect(d.calls).toEqual([])
  })
  it('leaves other people’s comments and other checks’ issues alone', () => {
    const a = setup([{ id: 1, user: { login: 'someone' }, body: mark('QA robot') }, { id: 2, user: bot, body: mark('Live site check') }])
    expect(a.go({ pr: '7', passed: false })).toBe('comment')
  })
  it('fits what GitHub takes, and says so when there is no report', () => {
    expect(message({ name: 'x', report: 'a'.repeat(200_000), passed: false }).length).toBeLessThan(65_000)
    expect(message({ name: 'x', report: '', passed: false })).toMatch(/stopped before/)
  })
})
