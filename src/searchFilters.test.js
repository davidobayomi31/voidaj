import { describe, expect, it } from 'vitest'
import { filterResults, inUse, readFilters } from './searchFilters.js'

const f = (q) => readFilters(new URLSearchParams(q))
const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const now = Date.now()
const all = {
  people: [{ id: 'ada', name: 'Ada', city: 'Lagos', idVerified: true, joinedAt: 2 }, { id: 'ben', name: 'Ben', city: 'Abuja', joinedAt: 3 }],
  events: [{ id: 'today', title: 'B', date: iso(0), city: 'Lagos', category: 'music' }, { id: 'later', title: 'A', date: iso(20), city: 'Lagos', paid: true }, { id: 'online', title: 'C', date: iso(3), city: 'Lagos', format: 'online' }],
  posts: [{ id: 'new', body: 'x', city: 'Lagos', createdAt: now, media: [{ kind: 'image' }] }, { id: 'old', body: 'y', createdAt: now - 20 * 86400000 }],
  jobs: [{ id: 'job', title: 'Paint', city: 'Ikeja', verified: true, createdAt: now }], businesses: [], communities: [], places: [{ name: 'Lagos' }],
}
const ids = (q, kind = 'all') => Object.fromEntries(Object.entries(filterResults(all, f(q), kind, 'NG')).map(([k, l]) => [k, l.map((x) => x.id)]).filter(([, l]) => l.length))

describe('search filters', () => {
  it('ignore made-up values and change nothing when unused', () => {
    expect(f('when=9&price=cheap&checked=yes&sort=me')).toMatchObject({ when: '', price: '', checked: '', sort: '' })
    expect(filterResults(all, f(''), 'all', 'NG')).toEqual(all)
  })
  it('leave out kinds a filter can’t be asked about', () => {
    expect(ids('price=paid')).toEqual({ events: ['later'] })
    expect(ids('checked=1')).toEqual({ people: ['ada'], jobs: ['job'] })
    expect(ids('photos=1')).toEqual({ posts: ['new'] })
  })
  it('on one tab, skip filters that belong to another', () => {
    expect(inUse(f('price=paid&city=Lagos'), 'people')).toEqual(['city'])
    expect(ids('price=paid&city=lagos', 'people').people).toEqual(['ada'])
  })
  it('look ahead for events and back for posts', () => {
    expect(ids('when=7')).toEqual({ events: ['today', 'online'], posts: ['new'], jobs: ['job'] })
    expect(ids('when=1').events).toEqual(['today'])
  })
  it('an online event isn’t in a city, and orders work', () => {
    expect(ids('city=Lagos', 'events').events).toEqual(['today', 'later'])
    expect(ids('sort=az', 'events').events).toEqual(['later', 'today', 'online'])
    expect(ids('sort=new', 'people').people).toEqual(['ben', 'ada'])
    expect(ids('sort=old', 'people').people).toEqual(['ada', 'ben'])
  })
})
