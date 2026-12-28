// Advanced search on Explore (a plan tool, Nuel, Dec 27): which filters fit
// which kind of result, and what each one keeps. Kept apart from the page so
// it can be tested. The filters live in the address, so a search can be
// come back to.
import { samePlace, eventInCity, postInCity } from './nearPlace.js'
import { categoryOf } from './categories.js'

export const FITS = {
  people: ['city', 'checked'],
  businesses: ['city', 'checked'],
  events: ['city', 'cat', 'when', 'price'],
  jobs: ['city', 'when', 'checked'],
  communities: ['city', 'cat'],
  posts: ['city', 'cat', 'when', 'photos'],
  places: [],
}
export const WHEN = [['1', 'Today'], ['7', 'Within a week'], ['30', 'Within a month']]
export const PRICE = [['free', 'Free'], ['paid', 'Paid']]
export const SORT = [['new', 'Newest first'], ['old', 'Oldest first'], ['az', 'A to Z']]
const KEYS = ['city', 'cat', 'when', 'price', 'checked', 'photos', 'sort']

export function readFilters(params) {
  const f = Object.fromEntries(KEYS.map((k) => [k, (params.get(k) || '').slice(0, 60)]))
  const only = (k, list) => { if (!list.some(([v]) => v === f[k])) f[k] = '' }
  only('when', WHEN); only('price', PRICE); only('sort', SORT)
  for (const k of ['checked', 'photos']) f[k] = f[k] === '1' ? '1' : ''
  return f
}
// The ones to show for a tab. On All, everything that fits anything.
export const filtersFor = (kind) => (kind === 'all' ? KEYS.filter((k) => k !== 'sort') : FITS[kind] || [])
// The ones in use on a tab, apart from the order.
export const inUse = (f, kind) => filtersFor(kind).filter((k) => f[k])

const DAY = 86400000
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const nameOf = (x) => String(x.name || x.title || x.body || '').trim().toLowerCase()
const madeAt = (x) => Number(x.createdAt ?? x.joinedAt) || 0

const KEEPS = {
  city: (x, f, kind, country) => (kind === 'events' ? eventInCity(x, f.city, country) : kind === 'posts' ? postInCity(x, f.city, country) : samePlace(x.city, f.city, country)),
  cat: (x, f) => categoryOf(x) === f.cat,
  // Events look ahead; posts and jobs look back at when they were put up.
  when: (x, f, kind) => (kind === 'events'
    ? x.date >= dayOf(Date.now()) && x.date <= dayOf(Date.now() + (Number(f.when) - 1) * DAY)
    : madeAt(x) >= new Date(new Date().setHours(0, 0, 0, 0)).getTime() - (Number(f.when) - 1) * DAY),
  price: (x, f) => !!x.paid === (f.price === 'paid'),
  checked: (x, f, kind) => (kind === 'people' ? !!x.idVerified : !!x.verified),
  photos: (x) => (x.media || []).some((m) => m.kind === 'image' || m.kind === 'video'),
}

// On All, a kind that one of the filters can't be asked about is left out:
// "Free" means free events, not free events and everybody's posts.
export function filterResults(results, f, kind, country) {
  const used = inUse(f, kind)
  return Object.fromEntries(Object.entries(results).map(([k, list]) => {
    const fits = FITS[k] || []
    if (kind === 'all' && used.some((x) => !fits.includes(x))) return [k, []]
    const mine = used.filter((x) => fits.includes(x))
    const kept = list.filter((x) => mine.every((m) => KEEPS[m](x, f, k, country)))
    if (f.sort === 'az') kept.sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
    else if (f.sort) kept.sort((a, b) => (madeAt(b) - madeAt(a)) * (f.sort === 'old' ? -1 : 1))
    return [k, kept]
  }))
}
