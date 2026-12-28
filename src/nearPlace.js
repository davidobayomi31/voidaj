// What counts as being "in" a place, for the rows that name one: "Happening
// in Kano", "News in Kano" (Nuel, Dec 25: Ontario showed an Abuja event, and
// choosing Kano still showed Abuja news). Anything we can't place isn't
// claimed to be there.
import { findCity } from './places.js'
import { countryName } from './countries.js'

const norm = (s) => String(s || '').trim().toLowerCase()
const NEAR_KM = 60

function km(a, b) {
  const r = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

// Two names for one place: the same words, or the same city once a small
// typo is corrected.
export function samePlace(a, b, country) {
  if (!norm(a) || !norm(b)) return false
  if (norm(a) === norm(b)) return true
  const x = findCity(a, country), y = findCity(b, country)
  return !!x && !!y && x.id === y.id
}

// An event is where its pin is. Without a pin, it's in the city it was made
// for. Online events aren't anywhere.
export function eventInCity(e, city, country) {
  if (!norm(city) || e.format === 'online') return false
  const at = findCity(city, country)
  if (at && Number.isFinite(e.lat) && Number.isFinite(e.lon)) return km(at, e) <= NEAR_KM
  return samePlace(e.city, city, country)
}

// A post is about a city when it was sent to that city, or posted from it.
export const postInCity = (p, city, country) => samePlace(p.city, city, country) || (!p.city && samePlace(p.location, city, country))

// The events row on Home: this city first; at home, the country next, named
// honestly; and for a city you went to look at, that there's nothing yet.
export function eventsRow(events, { city, country, away }) {
  const here = events.filter((e) => eventInCity(e, city, country))
  if (here.length) return { title: `Happening in ${city}`, events: here }
  if (away) return { title: `Happening in ${city}`, events: [], empty: `Nothing in ${city} yet.` }
  const near = events.filter((e) => e.format !== 'online' && (e.country || 'NG') === country)
  if (near.length) return { title: `Happening in ${countryName(country)}`, events: near }
  return { title: '', events: [] }
}
