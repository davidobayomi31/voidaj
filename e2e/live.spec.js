// Signed-in checks that are safe on a deployed site (a Vercel preview, or
// voidaj.com): they sign in with an existing test account, look, and sign
// out. Nothing is posted. Skipped unless E2E_EMAIL and E2E_PASSWORD are set.
import { test, expect, signInInPage, signOutInPage } from './helpers.js'

const email = process.env.E2E_EMAIL
const password = process.env.E2E_PASSWORD

test.describe('signed in on a deployed site @live', () => {
  test.skip(!email || !password, 'E2E_EMAIL and E2E_PASSWORD are not set')
  // One sign-in at a time, so the account's own limits aren't tripped.
  test.describe.configure({ mode: 'serial' })

  test('sign in, the feed loads, sign out', async ({ page }) => {
    await signInInPage(page, email, password)
    await expect(page).toHaveURL(/\/(home|welcome)/)
    await page.goto('/home')
    await expect(page.getByRole('button', { name: /What.s happening in/ })).toBeVisible()
    await expect(page.locator('.feed-post.skeleton')).toHaveCount(0, { timeout: 20_000 })
    await expect(page.locator('.feed-error')).toHaveCount(0)
    await signOutInPage(page)
    await expect(page.getByRole('button', { name: 'Profile menu' })).toHaveCount(0)
  })
})
