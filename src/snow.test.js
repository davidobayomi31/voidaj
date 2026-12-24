import { describe, expect, it } from 'vitest'
import { isSnowSeason } from './snow.js'

describe('snow season', () => {
  it.each([
    [2026, 11, 24, 12, true], [2027, 0, 1, 0, true], [2027, 0, 21, 23, true], // the whole of 21 January
    [2027, 0, 22, 0, false], [2027, 5, 1, 12, false], [2027, 10, 30, 23, false], [2027, 11, 1, 0, true],
  ])('%i-%i-%i %i:00 → %s', (y, m, d, h, on) => expect(isSnowSeason(new Date(y, m, d, h))).toBe(on))
})
