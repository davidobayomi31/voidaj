// Advert sizes in the form, the pop-up, and the founder's settings (Dec 27).
import { test, expect, quickAccount } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'
const shot = async (page, name, { over = false } = {}) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  if (!over) expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
const ad = (id, size) => ({ id, size, businessName: `${size || 'Plain'} Foods`, tagline: 'Fresh every day', details: size === 'basic' ? '' : 'Cakes, bread and small chops, delivered the same day across the city.', ctaLabel: 'Order now', accent: '#1F5FA8', reach: 'universal', status: 'live', active: true, city: 'Lagos', logo: '', cover: '', video: '', link: '' })
const sizes = [{ id: 'basic', name: 'Basic', times: 1, gets: 'A small banner with your logo, name and one line.' }, { id: 'standard', name: 'Standard', times: 2, gets: 'A larger advert with your picture and a description, also shown between posts.' }, { id: 'premium', name: 'Premium', times: 4, gets: 'A full banner shown first.' }]

test('the pop-up counts down, closes, and stays out of the way of typing', async ({ page }) => {
  await quickAccount(page)
  await page.route('**/api/ads', (r) => r.fulfill({ json: { ads: [ad('a1', 'premium'), ad('a2', 'standard'), ad('a3', 'basic')], popup: { seconds: 5, wait: 1, perDay: 2 } } }))
  await page.goto('/settings')
  await page.waitForTimeout(3500)
  await expect(page.locator('.ad-pop')).toHaveCount(0)
  await page.goto('/home')
  const pop = page.locator('.ad-pop')
  await expect(pop).toBeVisible({ timeout: 12_000 })
  await page.mouse.move(2, 2)
  await shot(page, 'ad-popup', { over: true })
  const width = () => pop.locator('.ad-pop-line i').evaluate((el) => el.getBoundingClientRect().width)
  const before = await width()
  await page.waitForTimeout(700)
  expect(await width()).toBeLessThan(before)
  await expect(pop).toHaveCount(0, { timeout: 8_000 })
  // The second one today, closed by hand; then no more today.
  // (Explore on a phone starts with the cursor in its search box, so it waits there.)
  await page.goto('/events')
  await expect(pop).toBeVisible({ timeout: 12_000 })
  await pop.getByRole('button', { name: 'Close advert' }).click()
  await expect(pop).toHaveCount(0)
  await page.goto('/home')
  await page.waitForTimeout(3500)
  await expect(pop).toHaveCount(0)
  await shot(page, 'ad-home')
})

test('an advertiser picks a size and sees its price', async ({ page }) => {
  await quickAccount(page)
  await page.route('**/api/prices*', async (r) => { const res = await r.fetch(); await r.fulfill({ json: { ...(await res.json()), currency: 'NGN', adSizes: sizes, prices: { ad_city_14: 450000 } } }) })
  await page.goto('/adverts')
  await page.getByRole('link', { name: 'New advert' }).click()
  await expect(page).toHaveURL(/\/adverts\/new$/)
  await page.getByLabel('Business name').fill('Mama Foods')
  await expect(page.locator('.adform-cost')).toContainText('₦4,500')
  await page.getByRole('button', { name: /^Premium/ }).click()
  await expect(page.locator('.adform-cost')).toContainText('₦18,000')
  await page.getByRole('textbox', { name: 'Description' }).fill('Small chops for every occasion.')
  await shot(page, 'ad-form', { over: true })
  await page.getByRole('button', { name: '30 days' }).click()
  await expect(page.locator('.adform-cost')).toContainText('isn’t on sale')
  await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled()
})
