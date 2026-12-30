// "Posting as" on the service form (David, Dec 30).
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

test('a service can be offered as a business, and moved off it again', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/services/new')
  await expect(page.getByLabel('What do you do?')).toBeVisible()
  await expect(page.getByLabel('Posting as')).toHaveCount(0) // no business, no question

  const { business } = await (await page.request.post('/api/businesses', { data: { name: 'Sunrise Events', category: 'events', city: 'Abuja' } })).json()
  const title = `Event planning ${unique()}`
  await page.goto('/services/new')
  await expect(page.getByLabel('Posting as')).toHaveValue(business.id)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
  await page.getByLabel('What do you do?').fill(title)
  await page.getByRole('button', { name: 'Publish service' }).click()
  const card = page.locator('.svc-card', { hasText: title })
  await expect(card.getByRole('link', { name: 'Sunrise Events' })).toBeVisible()
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
  // Its tab keeps its name on one line (it was squashed and cut off on phones).
  const tab = page.getByRole('tab', { name: 'My services (1)' })
  await expect(tab).toBeVisible()
  expect(await tab.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true)

  await card.getByRole('link', { name: 'Sunrise Events' }).click()
  await page.getByRole('link', { name: new RegExp(title) }).click()
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Sunrise Events' })).toBeVisible()

  await page.goto('/services?view=mine')
  await card.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Posting as').selectOption('')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(card).toBeVisible()
  await expect(card.getByRole('link', { name: 'Sunrise Events' })).toHaveCount(0)
})
