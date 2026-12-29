// Making an account, signing in and out, forgotten passwords, and a session
// that the server ends while the page is still open (the "Sign in to do
// that" bug from Dec 22, which passed every older test).
import { test, expect, unique, PASSWORD, signUpInPage, quickAccount, signInInPage, signOutInPage, openComposer } from './helpers.js'

test('a new person signs up, gets through onboarding, and stays signed in', async ({ page }) => {
  const { name } = await signUpInPage(page)
  // Onboarding, step by step, the way a person taps through it.
  await page.locator('.ob-choice').first().click() // What brings you here
  await page.getByRole('button', { name: /^Next/ }).click()
  await page.getByRole('button', { name: /^Next/ }).click() // Which sounds like you (Just me)
  await expect(page.locator('#uname-note')).toContainText(/This is yours/) // the username made at sign-up
  await page.getByRole('button', { name: /^Next/ }).click()
  await page.getByPlaceholder('Your city').fill('Lagos')
  await page.getByRole('button', { name: /^Next/ }).click()
  await page.getByRole('button', { name: /^Next/ }).click() // interests are optional
  await page.locator('.ob-choice').first().click() // how to take part
  await page.getByRole('button', { name: /^Next/ }).click()
  await page.getByRole('button', { name: /^Finish/ }).click()
  await expect(page.getByRole('heading', { name: new RegExp(`You’re in, ${name.split(' ')[0]}`) })).toBeVisible()
  await page.getByRole('button', { name: /Enter VOIDAJ/ }).click()
  await expect(page).toHaveURL(/\/home/)
  await expect(page.getByRole('button', { name: /What.s happening in Lagos/ })).toBeVisible()

  // A reload (or coming back tomorrow) keeps them signed in and onboarded.
  await page.reload()
  await expect(page).toHaveURL(/\/home/)
  await expect(page.getByRole('button', { name: /What.s happening in Lagos/ })).toBeVisible()
})

test('sign out, then back in with the right password', async ({ page }) => {
  const { email } = await quickAccount(page)
  await page.goto('/home')
  await signOutInPage(page)
  await expect(page.getByRole('button', { name: 'Profile menu' })).toHaveCount(0)
  // Signed out for real: a reload doesn't bring the session back.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Profile menu' })).toHaveCount(0)

  await signInInPage(page, email, 'wrong-password')
  await expect(page.locator('.auth-error')).toHaveText(/Wrong email, username or password/)
  await page.getByPlaceholder('At least 6 characters').fill(PASSWORD)
  await page.locator('form.auth-form').getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/home/)
  await expect(page.getByRole('button', { name: /What.s happening in/ })).toBeVisible()
})

test('someone who left at the code step can finish by signing in', async ({ page }) => {
  const email = `e2e-left-${unique()}@example.com`
  await page.goto('/auth')
  await page.getByRole('checkbox', { name: /or older/ }).check()
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await page.getByPlaceholder('First and last name').fill('Left Early')
  await page.getByPlaceholder('you@example.com').fill(email)
  await page.getByPlaceholder('At least 6 characters').fill(PASSWORD)
  await page.getByPlaceholder('Type it again').fill(PASSWORD)
  await page.getByRole('button', { name: 'I Agree and Create Account' }).click()
  await expect(page.getByPlaceholder('123456')).toBeVisible()
  // The sentence with their email reads across the card, not in columns
  // (David, Dec 23: "the words are not arranged properly").
  const sent = page.locator('.auth-note', { hasText: 'We sent a 6-digit code' })
  const [words, card] = [await sent.locator('span').boundingBox(), await page.locator('.auth-form').boundingBox()]
  expect(words.width).toBeGreaterThan(card.width * 0.8)
  expect(words.height).toBeLessThan(90)
  // They close the page and come back later to sign in.
  await signInInPage(page, email)
  // They get a new code on the spot, and it lets them in.
  const note = page.getByText(/so your code is \d{6}/)
  await expect(note).toBeVisible()
  await page.getByPlaceholder('123456').fill((await note.textContent()).match(/(\d{6})/)[1])
  await page.getByRole('button', { name: 'Confirm and create account' }).click()
  await expect(page).toHaveURL(/\/welcome/)
})

test('a wrong sign-up code is refused, and a new code works', async ({ page }) => {
  const email = `e2e-code-${unique()}@example.com`
  await page.goto('/auth')
  await page.getByRole('checkbox', { name: /or older/ }).check()
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await page.getByPlaceholder('First and last name').fill('Code Person')
  await page.getByPlaceholder('you@example.com').fill(email)
  await page.getByPlaceholder('At least 6 characters').fill(PASSWORD)
  await page.getByPlaceholder('Type it again').fill(PASSWORD)
  await page.getByRole('button', { name: 'I Agree and Create Account' }).click()
  const note = page.getByText(/so your code is \d{6}/)
  await expect(note).toBeVisible()
  const first = (await note.textContent()).match(/(\d{6})/)[1]
  await page.getByPlaceholder('123456').fill('000000')
  await page.getByRole('button', { name: 'Confirm and create account' }).click()
  await expect(page.locator('.auth-error')).toBeVisible()
  await page.getByRole('button', { name: 'Send a new code' }).click()
  // Wait for the new code to replace the first one on the page.
  await expect(note).not.toContainText(first)
  const code = (await note.textContent()).match(/(\d{6})/)[1]
  await page.getByPlaceholder('123456').fill(code)
  await page.getByRole('button', { name: 'Confirm and create account' }).click()
  await expect(page).toHaveURL(/\/welcome/)
})

test('forgot password: a code, a new password, and the old one stops working', async ({ page, browser }) => {
  const { email } = await quickAccount(page)
  await page.context().clearCookies()
  await page.goto('/auth?mode=login')
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await page.getByPlaceholder('you@example.com').fill(email)
  await page.getByRole('button', { name: 'Send me a code' }).click()
  const note = page.getByText(/so your code is \d{6}/)
  await expect(note).toBeVisible()
  const code = (await note.textContent()).match(/(\d{6})/)[1]
  await page.getByPlaceholder('123456').fill(code)
  await page.getByPlaceholder('At least 6 characters').fill('a-brand-new-password')
  await page.getByPlaceholder('Type it again').fill('a-brand-new-password')
  await page.getByRole('button', { name: 'Set new password and sign in' }).click()
  await expect(page).toHaveURL(/\/home/)

  const other = await browser.newContext()
  const old = await other.request.post(`${new URL(page.url()).origin}/api/auth/login`, { data: { email, password: PASSWORD } })
  expect(old.status()).toBe(401)
  await other.close()
})

test('a session ended elsewhere shows the signed-out screens instead of failing to post', async ({ page, browser }) => {
  const { email } = await quickAccount(page)
  await page.goto('/home')
  const composer = await openComposer(page)
  await composer.locator('textarea').fill(`Typed before being signed out ${unique()}`)

  // Meanwhile, on another device: sign in and "Sign out other devices"
  // (a password change or a week away ends the session the same way).
  const other = await browser.newContext()
  const origin = new URL(page.url()).origin
  expect((await other.request.post(`${origin}/api/auth/login`, { data: { email, password: PASSWORD } })).ok()).toBeTruthy()
  expect((await other.request.post(`${origin}/api/auth/logout-others`)).ok()).toBeTruthy()
  await other.close()

  // Back on this phone, still showing the composer, they press Post. (The
  // app's own inbox check every 20 seconds may notice first and switch to
  // the signed-out screens before the tap lands; either way is right.)
  await composer.getByRole('button', { name: 'Post' }).click({ timeout: 5_000 }).catch(() => {})
  await expect(page.getByText(/You were signed out/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Profile menu' })).toHaveCount(0)

  // Signing in again puts them back where they can post.
  await signInInPage(page, email)
  await expect(page).toHaveURL(/\/home/)
  const again = await openComposer(page)
  const text = `Back after signing in ${unique()}`
  await again.locator('textarea').fill(text)
  await again.getByRole('button', { name: 'Post' }).click()
  await expect(page.locator('.feed-list article.feed-post', { hasText: text })).toBeVisible()
})

test('a slow server on first load does not show a signed-in person the sign-in page', async ({ page }) => {
  test.info().annotations.push({ type: 'expects-5xx' })
  await quickAccount(page)
  let failures = 1
  await page.route('**/api/auth/me', (route) => (failures-- > 0
    ? route.fulfill({ status: 503, contentType: 'text/html', body: '<html>Service Unavailable</html>' })
    : route.continue()))
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /What.s happening in/ })).toBeVisible()
})

// The sign-up card is dark in both themes, so its links, button and Country
// box must be too (David, Dec 23: the links were black on black in light).
test('the sign-up form can be read with VOIDAJ set to light', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.addInitScript(() => localStorage.setItem('voidaj-theme-choice', 'light'))
  await page.goto('/auth')
  await page.getByRole('checkbox', { name: /or older/ }).check()
  await page.getByRole('button', { name: 'Continue with email' }).click()
  const light = (el, prop) => el.evaluate((n, p) => { const [r, g, b] = getComputedStyle(n)[p].match(/[\d.]+/g).map(Number); return (r + g + b) / 3 }, prop)
  expect(await page.evaluate(() => document.documentElement.dataset.mode)).toBe('light')
  expect(await light(page.locator('.auth-accept a').first(), 'color')).toBeGreaterThan(200)
  expect(await light(page.getByRole('button', { name: /I Agree and Create Account/ }), 'backgroundColor')).toBeGreaterThan(200)
  expect(await light(page.locator('.auth-form select'), 'backgroundColor')).toBeLessThan(60)
})
