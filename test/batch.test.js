// Look-ups asked for together go to the database once (server/batch.js).
import { describe, it, expect } from 'vitest'
import { batch, byId, listsById } from '../server/batch.js'

describe('batch', () => {
  it('sends one question, and everyone gets their own answer', async () => {
    const asked = []
    const get = batch(async (ids) => { asked.push(ids); return new Map(ids.map((id) => [id, `row ${id}`])) })
    expect(await Promise.all([get('a'), get('b'), get('a')])).toEqual(['row a', 'row b', 'row a'])
    expect(asked).toEqual([['a', 'b']])
  })
  it('never mixes two viewers', async () => {
    const asked = []
    const get = batch(async (ids, viewer) => { asked.push([viewer, ids]); return new Map(ids.map((id) => [id, `${viewer} sees ${id}`])) })
    expect(await Promise.all([get('p1', 'ada'), get('p1', 'obi')])).toEqual(['ada sees p1', 'obi sees p1'])
    expect(asked).toHaveLength(2)
  })
  it('keeps nothing: asking again looks again', async () => {
    let n = 0
    const get = batch(async () => new Map([['a', ++n]]))
    expect([await get('a'), await get('a')]).toEqual([1, 2])
  })
  it('gives the fallback when there is no row, and passes a failure to everyone', async () => {
    expect(await batch(async () => new Map(), () => 0)('x')).toBe(0)
    const broken = batch(async () => { throw new Error('down') })
    const got = await Promise.allSettled([broken('a'), broken('b')])
    expect(got.map((r) => r.reason?.message)).toEqual(['down', 'down'])
  })
  it('shapes rows', () => {
    expect(byId([{ id: 'a' }]).get('a')).toEqual({ id: 'a' })
    expect(listsById(['a', 'b'], [{ k: 'a' }], 'k').get('b')).toEqual([])
  })
})
