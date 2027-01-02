// The map (Nuel, Dec 25): find things, see the card, act on it.
import { test, expect, quickAccount, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

const shot = async (page, name) => {
  await page.waitForTimeout(1500)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, { ignore: '.mp-map' })).toEqual([])
}

test.use({ actionTimeout: 8000 })

test('the map: filters, a list, a card, saving, and another city', async ({ page, browser }) => {
  // Someone else posts a job; the member finds it.
  const other = await browser.newContext()
  const them = await other.newPage()
  await quickAccount(them, { name: 'Poster Person' })
  const name = `Paint ${unique()}`
  const job = await them.request.post('/api/jobs', { data: { title: name, category: 'other', description: 'Two rooms, white.', area: '', budget: '20000', timing: 'Flexible' } })
  expect(job.ok(), await job.text()).toBe(true)
  await other.close()

  await quickAccount(page, { name: 'Map Member' })
  await page.goto('/explore')
  await page.getByRole('link', { name: 'My City', exact: true }).click()
  await expect(page).toHaveURL(/\/map/)
  await expect(page.locator('.mp-count')).toContainText('in view')
  await expect(page.locator('.mp-pin').first()).toBeVisible()
  await shot(page, 'map')

  await page.getByRole('searchbox', { name: 'Search the map' }).fill(name)
  await page.keyboard.press('Enter')
  await expect(page.locator('.mp-count')).toContainText('1 thing in view')
  await page.getByRole('button', { name: `Job: ${name}` }).click()
  const card = page.locator('.mp-card')
  await expect(card).toContainText('not an exact spot')
  await expect(card.getByRole('link', { name: 'See and apply' })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Message' })).toBeVisible()
  await card.getByRole('button', { name: /Save/ }).click()
  await shot(page, 'map-card')
  await card.getByRole('button', { name: 'Tell a friend' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await card.getByRole('button', { name: 'Close' }).click()

  // Everything again: only what's saved, then as a list.
  await page.getByRole('searchbox', { name: 'Search the map' }).fill('')
  await page.getByRole('button', { name: 'Saved' }).click()
  await expect(page.locator('.mp-count')).toContainText('1 thing in view')
  await page.getByRole('button', { name: 'Saved' }).click()
  await page.getByRole('button', { name: 'See as a list' }).click()
  await expect(page.locator('.mp-list li').first()).toBeVisible()
  await shot(page, 'map-list')
  await page.locator('.mp-list button').first().click()
  await page.getByRole('button', { name: 'Back to the list' }).click()
  await page.getByRole('button', { name: 'Close' }).click()

  // A time filter shows events only; switching events off leaves nothing.
  await page.getByRole('combobox', { name: 'When' }).selectOption('week')
  await page.getByRole('button', { name: /^Events/ }).click()
  await expect(page.locator('.mp-count')).toContainText('Nothing here yet')

  // Somewhere else, without being there.
  const moved = page.waitForResponse((r) => r.url().includes('/api/map?') && /w=-79/.test(r.url()))
  await page.getByRole('searchbox', { name: 'Search the map' }).fill('Toronto')
  await page.keyboard.press('Enter')
  await moved
})

test('searching a city still moves the map when its drawing can’t load', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort())
  await quickAccount(page, { name: 'Map Member' })
  await page.goto('/map')
  await expect(page.locator('.mp-count')).toBeVisible()
  const moved = page.waitForResponse((r) => r.url().includes('/api/map?') && /w=-79/.test(r.url()))
  await page.getByRole('searchbox', { name: 'Search the map' }).fill('Toronto')
  await page.keyboard.press('Enter')
  await moved
})
