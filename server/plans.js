// The paid plans and what each one gives, as numbers the site enforces.
// Selling them is in server/pricing.js.
export const PLANS = [
  { id: 'pro', name: 'Pro', blurb: 'For people who post a lot.', postDays: 365, photos: 10, freePromos: 0,
    benefits: ['Public posts stay up for a year instead of 90 days', 'Up to 10 photos on a post instead of 5', 'A Plus badge by your name'] },
  { id: 'business', name: 'Business Pro', blurb: 'For businesses on VOIDAJ.', postDays: 365, photos: 10, freePromos: 1,
    benefits: ['Everything in Pro', 'One promoted listing free every month, up to 7 days'] },
]
export const FREE_LIMITS = { postDays: 90, photos: 5, freePromos: 0 }
export const planOf = (row) => (row?.plan && Number(row.plan_until) > Date.now() ? PLANS.find((p) => p.id === row.plan) || null : null)
export const limitsFor = (row) => planOf(row) || FREE_LIMITS
