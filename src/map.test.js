import { describe, it, expect } from 'vitest'
import { cluster, sameSpot, datesOf, startOf, startsIn } from './map.js'

describe('grouping markers', () => {
  const at = (i) => ({ x: i.lon, y: i.lat })
  it('joins what overlaps and leaves the rest', () => {
    const g = cluster([{ lon: 0, lat: 0 }, { lon: 10, lat: 10 }, { lon: 200, lat: 0 }], at)
    expect(g.map((x) => x.items.length)).toEqual([2, 1])
  })
  it('knows when zooming in can’t help', () => {
    expect(sameSpot([{ lat: 6.5, lon: 3.4 }, { lat: 6.5, lon: 3.4 }])).toBe(true)
    expect(sameSpot([{ lat: 6.5, lon: 3.4 }, { lat: 6.6, lon: 3.4 }])).toBe(false)
  })
})

describe('time filters', () => {
  const sun = new Date(2026, 11, 27), wed = new Date(2026, 11, 30), sat = new Date(2027, 0, 2)
  it('work out the days', () => {
    expect(datesOf('any', sun)).toEqual({})
    expect(datesOf('today', sun)).toEqual({ from: '2026-12-27', to: '2026-12-27' })
    expect(datesOf('tomorrow', wed)).toEqual({ from: '2026-12-31', to: '2026-12-31' })
    expect(datesOf('week', wed)).toEqual({ from: '2026-12-30', to: '2027-01-05' })
  })
  it('make the weekend Saturday and Sunday, or what’s left of it', () => {
    expect(datesOf('weekend', wed)).toEqual({ from: '2027-01-02', to: '2027-01-03' })
    expect(datesOf('weekend', sat)).toEqual({ from: '2027-01-02', to: '2027-01-03' })
    expect(datesOf('weekend', sun)).toEqual({ from: '2026-12-27', to: '2026-12-27' })
  })
})

describe('when an event starts', () => {
  const ev = { date: '2026-12-27', time: '18:00', timezone: 'Africa/Lagos' }
  it('uses the event’s own time zone', () => {
    expect(startOf(ev)).toBe(Date.UTC(2026, 11, 27, 17))
    expect(startOf({ ...ev, timezone: 'America/Toronto' })).toBe(Date.UTC(2026, 11, 27, 23))
    expect(startOf({ date: '2026-12-27', time: '' })).toBe(null)
  })
  it('says how long', () => {
    const t = Date.UTC(2026, 11, 27, 17)
    expect([30, 180, 3000, 20000, -20, -600].map((m) => startsIn(ev, t - m * 60000))).toEqual(['Starts in 30 min', 'Starts in 3 h', 'In 2 days', '', 'Started', ''])
  })
})
