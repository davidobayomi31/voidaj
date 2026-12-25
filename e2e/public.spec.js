// Pages anyone can open, signed out. Tagged @live: they also run against
// Vercel previews, since they change nothing.
import { test, expect, unique } from './helpers.js'

test.describe('signed out @live', () => {
  test('the home page and sign-in page load without errors', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/home/)
    // Guests get the landing page, with a way in.
    await expect(page.locator('a[href^="/auth"]').filter({ visible: true }).first()).toBeVisible()
    await page.goto('/auth')
    await expect(page.getByRole('tab', { name: 'Create account' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Continue with email' })).toBeDisabled()
    await page.getByRole('checkbox', { name: /or older/ }).check()
    await expect(page.getByRole('button', { name: 'Continue with email' })).toBeEnabled()
  })

  test('the server and database answer', async ({ request }) => {
    const res = await request.get('/api/health')
    expect(res.status()).toBe(200)
    expect((await res.json()).status).toBe('ok')
    // Signed out is a normal answer, not an error.
    const me = await request.get('/api/auth/me')
    expect(me.status()).toBe(200)
    expect((await me.json()).user).toBeNull()
  })

  test('a wrong password says so plainly', async ({ page }) => {
    await page.goto('/auth?mode=login')
    await page.getByRole('button', { name: 'Continue with email' }).click()
    await page.getByPlaceholder('you@example.com').fill(`nobody-${unique()}@example.com`)
    await page.getByPlaceholder('At least 6 characters').fill('not-the-password')
    await page.locator('form.auth-form').getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.locator('.auth-error')).toHaveText(/Wrong email, username or password/)
  })

  test('legal pages and an unknown link open', async ({ page }) => {
    for (const path of ['/terms', '/privacy']) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
    }
    await page.goto(`/no-such-page-${unique()}`)
    await expect(page).toHaveURL(/\/home/)
  })
})
