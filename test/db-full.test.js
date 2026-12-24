// A full database (the pooler's connection limit) is waited out, not passed
// on to people as an error (Dec 24, found by the live page check).
import { afterEach, describe, expect, it, vi } from 'vitest'
import q, { pool, transaction, whenFree } from '../server/db.js'

const full = () => Object.assign(new Error('(EMAXCONN) max client connections reached, limit: 200'))
afterEach(() => vi.restoreAllMocks())

describe('when the database is full for a moment', () => {
  it('a query waits and tries again', async () => {
    vi.spyOn(pool, 'query').mockRejectedValueOnce(full()).mockRejectedValueOnce(full())
    expect((await q.get('SELECT 1 AS n')).n).toBe(1)
  })
  it('so does anything that needs its own connection (a new copy starting up, a transaction)', async () => {
    const connect = vi.spyOn(pool, 'connect').mockRejectedValueOnce(full())
    expect(await transaction(async (t) => (await t.get('SELECT 2 AS n')).n)).toBe(2)
    expect(connect).toHaveBeenCalledTimes(2)
  })
  it('any other error is passed on straight away', async () => {
    const work = vi.fn().mockRejectedValue(new Error('syntax error'))
    await expect(whenFree(work)).rejects.toThrow('syntax error')
    expect(work).toHaveBeenCalledTimes(1)
  })
})
