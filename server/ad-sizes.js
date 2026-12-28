// ── Advert sizes (Nuel's voice note, Dec 27) ─────────────────────────
// Three sizes on top of the price for how long an advert runs and who sees
// it. A bigger one costs so many times that price. Founders set how many
// times in Admin → Prices & Plans; until they do, only one size exists and
// adverts work as they did before. Shared with the app, so no imports here.
export const AD_SIZES = [
  { id: 'basic', name: 'Basic', gets: 'A small banner with your logo, name and one line.' },
  { id: 'standard', name: 'Standard', gets: 'A larger advert with your picture and a description, also shown between posts.' },
  { id: 'premium', name: 'Premium', gets: 'A full banner shown first, with your description, between posts, and a short pop-up.' },
]
export const AD_SETTINGS = { names: {}, times: { standard: null, premium: null }, popup: { on: true, seconds: 8, wait: 30, perDay: 1 } }
export const DETAILS_MAX = 400

// What a size costs, from the price of a basic one. Null: not on sale.
export function sizePrice(base, size, times, currency) {
  if (size === 'basic') return base ?? null
  if (!base || !times?.[size]) return null
  const whole = currency === 'NGN' ? 100 : 1
  return Math.round((base * times[size]) / whole) * whole
}

// What a founder typed, checked. Throws with words they can act on.
export function cleanAdSettings(input = {}, was = AD_SETTINGS) {
  const out = { names: { ...was.names }, times: { ...was.times }, popup: { ...was.popup } }
  for (const { id } of AD_SIZES) if (input.names?.[id] !== undefined) out.names[id] = String(input.names[id] || '').replace(/\s+/g, ' ').trim().slice(0, 24)
  for (const id of ['standard', 'premium']) {
    if (input.times?.[id] === undefined) continue
    const text = String(input.times[id] ?? '').trim()
    if (!text) { out.times[id] = null; continue }
    const n = Number(text)
    if (!Number.isFinite(n) || n <= 1 || n > 50) throw new Error('A bigger size costs more than 1 and up to 50 times the basic price.')
    out.times[id] = Math.round(n * 100) / 100
  }
  if (out.times.standard && out.times.premium && out.times.premium <= out.times.standard) throw new Error('The biggest size has to cost more than the middle one.')
  const whole = (v, min, max, what) => {
    const n = Number(v)
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${what}: a whole number from ${min} to ${max}.`)
    return n
  }
  const p = input.popup || {}
  if (p.on !== undefined) out.popup.on = !!p.on
  if (p.seconds !== undefined) out.popup.seconds = whole(p.seconds, 3, 30, 'Seconds on screen')
  if (p.wait !== undefined) out.popup.wait = whole(p.wait, 10, 600, 'Seconds before it shows')
  if (p.perDay !== undefined) out.popup.perDay = whole(p.perDay, 1, 10, 'Times a day')
  return out
}
