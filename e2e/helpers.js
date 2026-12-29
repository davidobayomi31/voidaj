// Shared steps for the browser tests. Everything here goes through the page
// the way a person would, except `quickAccount`, which makes a ready-to-use
// account through the API so tests about posting don't all repeat sign-up.
import { test as base, expect } from '@playwright/test'
import crypto from 'crypto'

export const unique = () => crypto.randomUUID().slice(0, 8)
export const PASSWORD = 'correct-horse-battery'

// Every test fails if the page throws an error nobody caught (a blank
// screen for the person) or if any /api call answers 500 or more.
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const problems = []
    page.on('pageerror', (e) => problems.push(`Page error: ${e.message} ${(e.stack || '').split('\n').slice(1, 3).join(' ').trim()}`))
    // Vercel Analytics loads /_vercel/insights/script.js, which only exists
    // on Vercel. The local server answers with the app's HTML instead, and
    // the browser reports that as a script error. Not a VOIDAJ problem.
    if (!process.env.E2E_BASE_URL) await page.route('**/_vercel/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }))
    page.on('response', (r) => {
      if (r.url().includes('/api/') && r.status() >= 500 && !testInfo.annotations.some((a) => a.type === 'expects-5xx')) {
        problems.push(`${r.request().method()} ${new URL(r.url()).pathname} answered ${r.status()}`)
      }
    })
    // The tour would cover the page on a first visit.
    await page.addInitScript(() => { try { localStorage.setItem('voidaj_tour_done', '1') } catch { /* private mode */ } })
    await use(page)
    // An answer a test was still changing when it ended isn't a failure.
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    expect(problems, 'errors while the test ran').toEqual([])
  },
})
export { expect }

// Sign up through the page: tick the age box, email, name, code step.
export async function signUpInPage(page, { name = `Ada Test${unique()}`, email = `e2e-${unique()}@example.com` } = {}) {
  await page.goto('/auth')
  await page.getByRole('checkbox', { name: /or older/ }).check()
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await page.getByPlaceholder('First and last name').fill(name)
  await page.getByPlaceholder('you@example.com').fill(email)
  await page.getByPlaceholder('At least 6 characters').fill(PASSWORD)
  // Both have to match, capitals included (Nuel, Dec 26).
  await page.getByPlaceholder('Type it again').fill(PASSWORD.toUpperCase())
  await page.getByRole('button', { name: 'I Agree and Create Account' }).click()
  await expect(page.locator('.auth-error')).toContainText('aren’t the same')
  await page.getByPlaceholder('Type it again').fill(PASSWORD)
  await page.getByRole('button', { name: 'I Agree and Create Account' }).click()
  // The code step: without email set up, the page shows the code.
  const note = page.getByText(/so your code is \d{6}/)
  await expect(note).toBeVisible()
  const code = (await note.textContent()).match(/(\d{6})/)[1]
  await page.getByPlaceholder('123456').fill(code)
  await page.getByRole('button', { name: 'Confirm and create account' }).click()
  await expect(page).toHaveURL(/\/welcome/)
  return { name, email }
}

// An account that has finished onboarding, signed in on this page.
export async function quickAccount(page, { city = 'Lagos', name = `Bola Test${unique()}` } = {}) {
  const email = `e2e-${unique()}@example.com`
  const req = page.request
  const first = await req.post('/api/auth/register', { data: { name, email, password: PASSWORD, over16: true, country: 'NG' } })
  expect(first.ok(), await first.text()).toBeTruthy()
  const b = await first.json()
  if (b.needsCode) {
    const done = await req.post('/api/auth/register', { data: { name, email, password: PASSWORD, over16: true, country: 'NG', code: b.devCode } })
    expect(done.ok(), await done.text()).toBeTruthy()
  }
  const patched = await req.patch('/api/auth/me', { data: { onboarded: true, city, country: 'NG' } })
  expect(patched.ok(), await patched.text()).toBeTruthy()
  return { email, name, password: PASSWORD }
}

export async function signInInPage(page, email, password = PASSWORD) {
  await page.goto('/auth?mode=login')
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await page.getByPlaceholder('you@example.com').fill(email)
  await page.getByPlaceholder('At least 6 characters').fill(password)
  await page.locator('form.auth-form').getByRole('button', { name: 'Sign in', exact: true }).click()
}

// The profile menu shows twice on some screens (side bar and top bar).
export async function signOutInPage(page) {
  await page.getByRole('button', { name: 'Profile menu' }).filter({ visible: true }).first().click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
}

export async function openComposer(page) {
  await page.getByRole('button', { name: /What.s happening in/ }).click()
  return page.locator('form.feed-composer')
}
