import { describe, expect, it } from 'vitest'
import { eventInCity, eventsRow, postInCity } from './nearPlace.js'

const abuja = { id: 'a', city: 'Abuja', country: 'NG', lat: 9.06, lon: 7.49 }
const toronto = { id: 't', city: 'Toronto', country: 'CA' }

describe('what is in a place', () => {
  it('an Abuja event is not happening in Ontario', () => {
    expect(eventsRow([abuja], { city: 'Ontario', country: 'CA', away: false })).toEqual({ title: '', events: [] })
  })
  it('falls back to the country, and says so', () => {
    expect(eventsRow([abuja, toronto], { city: 'Ontario', country: 'CA', away: false })).toEqual({ title: 'Happening in Canada', events: [toronto] })
  })
  it('a chosen city with nothing on says so instead of showing another city', () => {
    expect(eventsRow([abuja], { city: 'Kano', country: 'NG', away: true })).toMatchObject({ events: [], empty: 'Nothing in Kano yet.' })
  })
  it('the pin wins over the city the host lives in', () => {
    expect(eventInCity({ ...abuja, city: 'Kano' }, 'Kano', 'NG')).toBe(false)
    expect(eventInCity({ ...abuja, city: 'Kano' }, 'Abuja', 'NG')).toBe(true)
  })
  it('online events are not in any city', () => {
    expect(eventInCity({ ...abuja, format: 'online' }, 'Abuja', 'NG')).toBe(false)
  })
  it('a post with no city is not claimed for one', () => {
    expect(postInCity({ city: 'Abuja' }, 'Kano', 'NG')).toBe(false)
    expect(postInCity({ city: '' }, 'Kano', 'NG')).toBe(false)
    expect(postInCity({ city: 'kano' }, 'Kano', 'NG')).toBe(true)
  })
})
