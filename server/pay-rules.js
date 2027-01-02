// ── Money rules, per currency ────────────────────────────────────────
// Everything is in the currency's smallest unit (kobo, cents). A paid job
// stays inside one country: its currency says which one, the worker needs a
// bank account there, and that decides who moves the money. Naira goes
// through Paystack; Canadian and US dollars go through Stripe.
export const STRIPE_COUNTRY = { CAD: 'CA', USD: 'US' }
export const COUNTRY_LABEL = { NG: 'Nigerian', CA: 'Canadian', US: 'US' }
export const countryFor = (currency) => STRIPE_COUNTRY[up(currency)] || 'NG'
export const bankLabel = (currency) => COUNTRY_LABEL[countryFor(currency)]
export const up = (c) => String(c || 'NGN').toUpperCase()

const env = (k, d) => { const v = Number((process.env[k] || '').trim()); return Number.isFinite(v) && v > 0 ? v : d }
const DOLLARS = {
  min: 500, max: 1_000_000, // $5 to $10,000
  jobCap: 20_000, weekCap: 60_000, // $200 a job and $600 a week while either side is new
  large: 50_000, // $500 is confirmed twice
  cancelMin: 500, cancelMax: 10_000,
}
export function rulesFor(currency) {
  if (STRIPE_COUNTRY[up(currency)]) return DOLLARS
  return {
    min: 10_000, max: 1_000_000_000, // ₦100 to ₦10,000,000
    jobCap: env('PAY_NEW_JOB_CAP', 5_000_000), weekCap: env('PAY_NEW_WEEK_CAP', 15_000_000),
    large: 10_000_000, cancelMin: 50_000, cancelMax: 1_000_000,
  }
}
// What to say when a price can't be read or is outside the limits.
export const priceHint = (what, currency, like = '15,000') => (STRIPE_COUNTRY[up(currency)]
  ? `Enter ${what} as a number between $${DOLLARS.min / 100} and $${(DOLLARS.max / 100).toLocaleString('en')}.`
  : `Enter ${what} as a number, like ${like}.`)
