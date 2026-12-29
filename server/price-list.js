// ── VOIDAJ's price list, in each country's own money (Dec 27) ─────────
// David: prices "in the currency of where the account is", shown as plain
// prices. These are fixed amounts, so they don't move with exchange rates.
// A founder can change any of them, currency by currency, in Admin → Prices
// & Plans; what they save there always wins over this list.
//
// The naira amounts are Nuel's (Dec 24), except the yearly ones and the
// extra profile. Everything here is in whole money (4.99 is CA$4.99);
// the database keeps hundredths.

// Pro month, Pro year, Prime month, Prime year.
const PLANS = {
  NGN: [1500, 15000, 5000, 50000], CAD: [4.99, 49.99, 14.99, 149.99], USD: [3.99, 39.99, 11.99, 119.99],
  GBP: [2.99, 29.99, 8.99, 89.99], EUR: [3.49, 34.99, 10.99, 109.99], AUD: [5.99, 59.99, 17.99, 179.99],
  SGD: [4.99, 49.99, 14.99, 149.99], JPY: [600, 6000, 1800, 18000], AED: [15, 150, 45, 450], SAR: [15, 150, 45, 450],
  GHS: [20, 200, 65, 650], KES: [200, 2000, 650, 6500], ZAR: [35, 350, 105, 1050], EGP: [85, 850, 270, 2700],
  RWF: [2500, 25000, 8000, 80000], UGX: [7000, 70000, 22000, 220000], TZS: [4500, 45000, 14000, 140000],
  XOF: [1000, 10000, 3500, 35000], XAF: [1000, 10000, 3500, 35000], ETB: [250, 2500, 800, 8000], MAD: [20, 200, 60, 600],
  INR: [149, 1490, 499, 4990], CNY: [13, 130, 40, 400], BRL: [9.9, 99, 29.9, 299], MXN: [39, 390, 119, 1190], JMD: [300, 3000, 950, 9500],
}
const PLAN_IDS = ['plan_pro_month', 'plan_pro_year', 'plan_business_month', 'plan_business_year']

// Everything else, for the three countries priced by hand.
const EXTRAS = {
  slot_events_month: [500, 1.99, 1.49],
  slot_communities_once: [1000, 3.99, 2.99], slot_businesses_once: [1000, 3.99, 2.99], slot_profiles_once: [1000, 3.99, 2.99],
  slot_jobs_month: [300, 1.49, 0.99], slot_services_month: [300, 1.49, 0.99],
  bump_job: [200, 0.99, 0.99], bump_service: [200, 0.99, 0.99],
  addon_cardStyles_month: [500, 1.99, 1.49], addon_profileStyles_month: [500, 1.99, 1.49], addon_eventInsights_month: [500, 1.99, 1.49], addon_decor_month: [300, 0.99, 0.99],
  promo_3: [500, 2.99, 1.99], promo_7: [1000, 4.99, 3.99], promo_14: [1800, 8.99, 6.99],
  ad_city_7: [2500, 9.99, 6.99], ad_city_14: [4500, 17.99, 12.99], ad_city_30: [8000, 29.99, 21.99],
  ad_region_7: [5000, 19.99, 13.99], ad_region_14: [9000, 34.99, 24.99], ad_region_30: [16000, 59.99, 43.99],
  ad_country_7: [10000, 39.99, 27.99], ad_country_14: [18000, 69.99, 49.99], ad_country_30: [32000, 119.99, 84.99],
  ad_universal_7: [20000, 79.99, 54.99], ad_universal_14: [36000, 139.99, 99.99], ad_universal_30: [64000, 239.99, 169.99],
}

// Elsewhere: the United States price, scaled by how that country's Pro price
// compares, and rounded the way prices there usually look.
const cents = (n) => Math.round(n * 100)
function likeLocal(n, pro) {
  const tail = Number((pro % 1).toFixed(2))
  if (tail > 0) return Math.max(1, Math.round(n)) - (tail >= 0.9 && tail < 0.95 ? 0.1 : 0.01) // 9.90 in Brazil, 2.99 and 3.49 elsewhere
  const step = n < 20 ? 1 : n < 100 ? 5 : n < 1000 ? 10 : n < 10000 ? 100 : 1000
  return Math.max(step, Math.round(n / step) * step)
}
export const PRICE_LIST = Object.fromEntries(Object.entries(PLANS).map(([currency, plan]) => {
  const col = { NGN: 0, CAD: 1, USD: 2 }[currency]
  const extras = Object.entries(EXTRAS).map(([id, row]) => [id, cents(col !== undefined ? row[col] : likeLocal((row[2] * plan[0]) / PLANS.USD[0], plan[0]))])
  return [currency, Object.fromEntries([...PLAN_IDS.map((id, i) => [id, cents(plan[i])]), ...extras])]
}))

// Adverts and promoted listings are free until a founder saves a price for
// them, and tickets have no commission until one is saved. So those stay
// suggestions in Admin and never start charging by themselves.
export const FREE_UNTIL_SAVED = /^(ad_|promo_|ticket_)/
