// The sums behind the map page: grouping markers that sit on top of each
// other, the time filters, and "starts in…". No map library here, so it can
// be tested on its own (src/map.test.js).

// Markers closer than `size` pixels become one. `at` turns an item into its
// { x, y } on screen. Each group keeps the place of its first item.
export function cluster(items, at, size = 54) {
  const groups = []
  for (const item of items) {
    const p = at(item)
    const near = groups.find((g) => Math.abs(g.x - p.x) < size && Math.abs(g.y - p.y) < size)
    if (near) near.items.push(item)
    else groups.push({ x: p.x, y: p.y, lat: item.lat, lon: item.lon, items: [item] })
  }
  return groups
}
// Zooming in can't pull these apart: they share one spot.
export const sameSpot = (items) => items.every((i) => Math.abs(i.lat - items[0].lat) < 0.0005 && Math.abs(i.lon - items[0].lon) < 0.0005)

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
export const TIMES = [['any', 'Any time'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['weekend', 'This weekend'], ['week', 'Next 7 days']]
// The first and last day of a time filter, in the member's own day.
export function datesOf(id, now = new Date()) {
  if (id === 'today') return { from: iso(now), to: iso(now) }
  if (id === 'tomorrow') return { from: iso(plus(now, 1)), to: iso(plus(now, 1)) }
  if (id === 'week') return { from: iso(now), to: iso(plus(now, 6)) }
  if (id === 'weekend') {
    const day = now.getDay() // Sunday is 0: today is the rest of the weekend
    return day === 0 ? { from: iso(now), to: iso(now) } : { from: iso(plus(now, 6 - day)), to: iso(plus(now, 7 - day)) }
  }
  return {}
}

// When an event starts, as a moment, from its own time zone.
export function startOf({ date, time, timezone }) {
  if (!date || !/^\d{1,2}:\d{2}/.test(time || '')) return null
  const [h, m] = time.split(':').map(Number)
  const asIf = Date.UTC(...date.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0)), h, m)
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: timezone || 'UTC', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(asIf)).map((p) => [p.type, Number(p.value)]))
    return asIf - (Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - asIf)
  } catch { return asIf }
}
export function startsIn(ev, now = Date.now()) {
  const at = startOf(ev)
  if (at === null) return ''
  const min = Math.round((at - now) / 60000)
  if (min <= 0) return min > -180 ? 'Started' : ''
  if (min < 60) return `Starts in ${min} min`
  if (min < 24 * 60) return `Starts in ${Math.round(min / 60)} h`
  const days = Math.round(min / 1440)
  return days <= 7 ? `In ${days} ${days === 1 ? 'day' : 'days'}` : ''
}
