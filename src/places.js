// ── Where things are, beyond Nigeria ────────────────────────────────
// My City used to know eight Nigerian cities. VOIDAJ is for everyone, so
// this adds well-known cities in the other countries on the sign-up list,
// each with its coordinates, so a member in Toronto or Accra gets a map of
// their own city, not Nigeria's. Anywhere not listed falls back to the
// country (a pin is only drawn for cities we can place).
//
// Coordinates are approximate city centres (two decimals), enough to put a
// pin in the right spot and fly the map there.
import { findCity } from '../server/cities.js'
import { countryName } from './countries.js'
export { KNOWN_CITIES, findCity, cities, countryView } from '../server/cities.js'

// "Toronto, Canada" — the country is the city's own where we know the city,
// otherwise the member's.
export function placeLabel(city, country) {
  const known = findCity(city, country)
  const cc = known?.country || country
  const name = countryName(cc)
  return [city, name].filter(Boolean).join(', ')
}
