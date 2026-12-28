// The monthly extras (Dec 25): buying one, choosing a card design, theme and
// badge, event analytics, and who is ID checked on a verified pros job.
// Payments are off in these tests, so what was bought is faked.
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

const DAY = 86400000
const change = (page, url, edit) => page.route(url, async (route) => {
  const res = await route.fetch()
  const body = await res.json()
  edit(body)
  await route.fulfill({ response: res, json: body })
})
async function tidy(page, name) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
const ADDONS = [
  { id: 'cardStyles', name: 'Digital card design', about: 'Pick the colour of your VOIDAJ digital card.', price: 50000, days: 30, again: 'any' },
  { id: 'decor', name: 'Decorative badge', about: 'A little picture beside your name. It isn’t a verification.', price: 30000, days: 30, again: 'any' },
  { id: 'eventInsights', name: 'Event analytics', about: 'Sign-ups by day, where people are from, who came back and how tickets sold, for every event you host.', price: 50000, days: 30, again: 'any' },
]

test('buy one extra for a month', async ({ page }) => {
  await quickAccount(page)
  let addons = {}
  await change(page, '**/api/prices', (b) => { b.addons = ADDONS; b.canPay = true })
  await change(page, '**/api/me/plan', (b) => { b.addons = addons })
  await page.route('**/api/addons/checkout', (r) => r.fulfill({ json: { url: '/settings/plan?paystack=addon&reference=vjb-x', total: 30000 } }))
  await page.route('**/api/payments/verify', (r) => { addons = { decor: Date.now() + 30 * DAY }; return r.fulfill({ json: { ok: true, kind: 'addon' } }) })
  await page.goto('/settings/plan')
  await page.getByRole('button', { name: 'Decorative badge: ₦300 for a month' }).click()
  await page.getByRole('dialog', { name: 'Decorative badge' }).getByRole('button', { name: 'Pay ₦300' }).click()
  await expect(page.getByText('Payment received. Thank you!')).toBeVisible()
  await expect(page.getByText(/^You have it until /)).toBeVisible()
  await page.getByRole('heading', { name: 'Just want one extra?' }).scrollIntoViewIfNeeded()
  await tidy(page, 'extras-buy')
})

test('choose a card design, a theme and a badge', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/id')
  await expect(page.getByRole('radio', { name: 'Fire' })).toBeDisabled()
  const picked = {}
  const mine = (u) => { if (u) Object.assign(u, picked, { planGives: { ...u.planGives, cardStyles: true, profileStyles: true, decor: true } }) }
  const me = (await (await page.request.get('/api/auth/me')).json()).user
  await change(page, '**/api/auth/me', (b) => mine(b.user))
  await page.route('**/api/me/look', (r) => { Object.assign(picked, r.request().postDataJSON()); const user = { ...me }; mine(user); return r.fulfill({ json: { user } }) })
  await page.reload()
  await page.getByRole('radiogroup', { name: 'Card colour' }).getByRole('radio', { name: 'Ocean' }).click()
  await expect(page.locator('.id-card')).toHaveAttribute('data-look', 'ocean')
  await page.getByRole('radiogroup', { name: 'Profile theme' }).getByRole('radio', { name: 'Rose' }).click()
  await page.getByRole('radio', { name: 'Fire' }).click()
  await expect(page.getByRole('radio', { name: 'Fire' })).toBeChecked()
  expect(picked).toEqual({ look: 'ocean', profileLook: 'rose', decor: 'fire' })
  await page.getByRole('heading', { name: 'Profile theme' }).scrollIntoViewIfNeeded()
  await tidy(page, 'extras-looks')
  await page.goto('/profile/me')
  await expect(page.locator('.pf2-cover')).toHaveAttribute('data-look', 'rose')
  await expect(page.locator('h1').getByRole('img', { name: 'Decorative badge: Fire' })).toBeVisible()
  await tidy(page, 'extras-profile')
})

test('event analytics on Manage event', async ({ page }) => {
  await quickAccount(page)
  const made = await page.request.post('/api/events', { data: { title: `Party ${unique()}`, date: '2035-12-30', time: '18:00', endTime: '20:00', venue: 'Yaba', category: 'music', audience: 'everyone' } })
  expect(made.ok(), await made.text()).toBeTruthy()
  const { event } = await made.json()
  await page.goto(`/event/${event.id}/manage`)
  await expect(page.getByRole('link', { name: 'Get event analytics' })).toBeVisible()
  const today = Math.floor(Date.now() / DAY)
  await page.route('**/api/events/*/insights', (r) => r.fulfill({ json: {
    going: 31, interested: 4, waitlist: 0, thisWeek: 20, weekBefore: 11, full: 62, returning: 9, firstTime: 22,
    days: [0, 1, 3, 2, 0, 4, 1, 2, 5, 3, 0, 6, 1, 3].map((n, i) => ({ day: (today - 13 + i) * DAY, n })),
    cities: [{ name: 'Lagos', n: 18 }, { name: 'Ibadan', n: 5 }], other: 8,
    tickets: { sold: 31, checkedIn: 0, turnout: 0, types: [{ name: 'Regular', sold: 25, of: 40, value: 12500000 }, { name: 'VIP', sold: 6, of: 10, value: 9000000 }] },
  } }))
  await page.reload()
  await expect(page.getByText('₦125,000')).toBeVisible()
  await page.getByRole('heading', { name: 'Event analytics' }).scrollIntoViewIfNeeded()
  await tidy(page, 'extras-event')
})

test('a poster sees who is ID checked', async ({ page }) => {
  const poster = await quickAccount(page)
  const { job } = await (await page.request.post('/api/jobs', { data: { title: `Rewire ${unique()}`, category: 'electrical', budget: '5,000', verifiedOnly: true } })).json()
  const me = (await (await page.request.get('/api/auth/me')).json()).user
  const person = (id, name, idVerified) => ({ user: { ...me, id, name, idVerified }, status: 'applied', offer: '', note: '', ago: '2h', record: { asWorker: { done: 3, rating: null, reviews: 0 }, asPoster: { done: 0 } } })
  await change(page, new RegExp(`/api/jobs/${job.id}$`), (b) => { b.applicants = [person('u-1', 'Tunde Bello', true), person('u-2', 'Ngozi Eze', false)] })
  await page.goto(`/jobs?job=${job.id}`)
  await expect(page.getByText('ID-checked people only', { exact: true })).toBeVisible()
  await expect(page.getByText('ID checked by VOIDAJ')).toBeVisible()
  await expect(page.getByText('ID not checked')).toBeVisible()
  await page.getByText('ID not checked').scrollIntoViewIfNeeded()
  await tidy(page, 'extras-job')
  expect(poster.name).toBeTruthy()
})
