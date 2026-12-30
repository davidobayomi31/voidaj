// Nuel, Dec 28 and 29: the job card on Explore, the scroll bar under Popular,
// and a business that said it had 0 listings.
import pg from 'pg'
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

test('the admin members list shows 50 at a time, and search covers everyone', async ({ page }) => {
  const url = process.env.DATABASE_URL || ''
  test.skip(!/@(127\.0\.0\.1|localhost)[:/]/.test(url), 'makes an admin straight in a local database')
  const { email } = await quickAccount(page)
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  try { await db.query('UPDATE users SET is_admin = 1 WHERE email = $1', [email]) } finally { await db.end() }
  const people = Array.from({ length: 3000 }, (_, i) => ({ id: `u-m${i}`, name: `Member ${i}`, handle: `@member${i}`, email: `m${i}@example.com`, onboarded: true, joinedAt: 1e12 - i, lastActiveAt: 1e12, communities: 0, posts: 0, jobsPosted: 0 }))
  await page.route('**/api/admin/users', (r) => r.fulfill({ json: { users: people } }))
  await page.goto('/admin?tab=users&tool=members')
  const more = page.getByRole('button', { name: /Show more/ })
  await expect(more).toHaveText('Show more (50 of 3000)')
  await expect(page.locator('.admin-table tbody tr')).toHaveCount(50)
  await more.click()
  await expect(page.locator('.admin-table tbody tr')).toHaveCount(150)
  await page.getByRole('searchbox', { name: 'Search accounts' }).fill('Member 2999')
  await expect(page.locator('.admin-table tbody tr')).toHaveCount(1)
  await expect(more).toHaveCount(0)
})
