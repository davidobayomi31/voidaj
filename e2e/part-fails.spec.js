// A file that won't load must not blank the whole app (Dec 28).
import { test, expect, quickAccount } from './helpers.js'

test('Home stays up when its map can’t load', async ({ page }) => {
  await quickAccount(page)
  await page.route(/assets\/HeroMap-.*\.js/, (r) => r.abort())
  await page.goto('/home')
  await expect(page.getByText(/^What’s happening in /)).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(page.getByText(/^What’s happening in /)).toBeVisible()
})

test('a page that can’t load says so, and the rest still works', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/home')
  await page.evaluate(() => sessionStorage.setItem('voidaj_reloaded_at', String(Date.now())))
  await page.route(/assets\/Drafts-.*\.js/, (r) => r.abort())
  await page.goto('/drafts')
  await expect(page.getByRole('alert')).toContainText('This page didn’t load.')
  await page.unroute(/assets\/Drafts-.*\.js/)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Drafts and scheduled posts' })).toBeVisible()
})
