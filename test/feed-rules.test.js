// The live check's rules for a feed (scripts/feed-rules.mjs).
import { describe, expect, it } from 'vitest'
import { feedProblems } from '../scripts/feed-rules.mjs'

const post = (id, at, o = {}) => ({ id, createdAt: at, audience: 'public', author: { name: 'Ada' }, ...o })
const good = [post('b', '2027-01-02T10:00:00Z'), post('a', '2027-01-01T10:00:00Z')]
describe('what must be true of a feed', () => {
  it('passes a good one, and an empty one', () => { expect(feedProblems(good)).toBe(''); expect(feedProblems([])).toBe('') })
  it('catches a post twice, and posts out of order', () => {
    expect(feedProblems([good[0], good[0]])).toMatch(/twice/)
    expect(feedProblems([...good].reverse())).toMatch(/out of order/)
  })
  it('catches a followers-only post shown to a guest', () => {
    const list = [post('c', '2027-01-02T11:00:00Z', { audience: 'followers' }), ...good]
    expect(feedProblems(list, { guest: true })).toMatch(/shown to everyone/)
    expect(feedProblems(list)).toBe('')
  })
  it('never says whose post it is', () => expect(feedProblems([post('x', 'nonsense', { author: {} })])).not.toMatch(/Ada|x/))
})
