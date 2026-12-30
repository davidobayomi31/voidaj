// Nuel, Dec 28 and 29: the job card on Explore, the scroll bar under Popular,
// and a business that said it had 0 listings.
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

test('Explore and a business page show work the way it was posted', async ({ page }) => {
  await quickAccount(page)
  const title = `Deep residential cleaning ${unique()}`
  const { business } = await (await page.request.post('/api/businesses', { data: { name: 'F&J Enterprises', category: 'events', city: 'Abuja' } })).json()
  expect((await page.request.post('/api/jobs', { data: { title, category: 'cleaning', budget: 'Event coordination - 100,000 (negotiable)', kind: 'service', arrangement: 'remote' } })).ok()).toBe(true)

  await page.goto('/explore')
  const card = page.locator('.slider-row .job-row', { hasText: title }).first()
  await card.scrollIntoViewIfNeeded()
  const [row, main] = [await card.boundingBox(), await card.locator('.job-row-main').boundingBox()]
  expect(main.width).toBeGreaterThan(row.width * 0.5)
  const photos = page.locator('.photo-cards').first()
  await expect(photos).toBeVisible()
  expect(await photos.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none')
  expect(await page.evaluate(overlapProblems, {})).toEqual([])

  await page.goto(`/business/${business.id}`)
  const service = page.getByRole('link', { name: new RegExp(title) })
  await expect(service).toBeVisible()
  await service.click()
  await expect(page).toHaveURL(/\/jobs\?job=/)
  await expect(page.getByRole('dialog').getByText(title).first()).toBeVisible()
})
