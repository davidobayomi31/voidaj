// David, Jan 2: "Report a problem" is easy to find and reaches Admin, the
// admin's device is remembered, and sign-in marks the button used last.
import { spawn } from 'child_process'
import crypto from 'crypto'
import pg from 'pg'
import config from '../playwright.config.js'
import { test, expect, quickAccount, signInInPage, signOutInPage, unique } from './helpers.js'
import { overlapProblems } from '../scripts/layout-check.mjs'

test.use({ actionTimeout: 8000 })
const url = process.env.DATABASE_URL || ''
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url)
const sql = async (text, args) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await c.query(text, args) } finally { await c.end() } }
const makeAdmin = (email) => sql('UPDATE users SET is_admin = 1, is_founder = 1 WHERE email = $1', [email])
const shot = async (page, name) => {
  await page.waitForTimeout(process.env.SHOTS ? 900 : 200)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(overlapProblems, {})).toEqual([])
}
// Another person's phone or computer.
const anotherDevice = async (browser, baseURL) => {
  const context = await browser.newContext({ ...test.info().project.use, baseURL })
  await context.addInitScript(() => { try { localStorage.setItem('voidaj_tour_done', '1') } catch { /* private mode */ } })
  return { context, page: await context.newPage() }
}

test('a problem reported from Home shows up in Admin', async ({ page, browser, baseURL }) => {
  test.skip(!local, 'makes an admin straight in a local database')
  await quickAccount(page)
  const words = `The map stays grey ${unique()}`
  await page.goto('/home')
  await page.getByRole('link', { name: /Something not working/ }).click()
  await expect(page).toHaveURL(/\/report$/)
  await page.getByLabel('Details').fill(words)
  await shot(page, 'report-member')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText(/Sent\. Thank you/)).toBeVisible()
  await expect(page.locator('.tickets-mine')).toContainText(words)

  const boss = await anotherDevice(browser, baseURL)
  const { email } = await quickAccount(boss.page, { name: 'Report Reader' })
  await makeAdmin(email)
  await boss.page.goto('/admin')
  await boss.page.getByRole('button', { name: /problem reports? (or message|and messages) to answer/ }).click()
  const ticket = boss.page.locator('.admin-dispute', { hasText: words })
  await expect(ticket).toContainText('From: /home')
  await boss.context.close()
})

test('someone signed out can report a problem from the sign-in screen', async ({ page }) => {
  await page.goto('/auth?mode=login')
  await page.getByRole('link', { name: 'Something not working? Tell us' }).click()
  await page.getByLabel('Details').fill(`I never get the code ${unique()}`)
  await page.getByLabel('Your email, if you want an answer').fill('someone@example.com')
  await shot(page, 'report-visitor')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText(/Sent\. Thank you/)).toBeVisible()
})

test('the button used last is marked on the sign-in screen', async ({ page, context, baseURL }) => {
  await page.goto('/auth?mode=login')
  await expect(page.getByRole('button', { name: 'Continue with email' })).toBeVisible()
  await expect(page.getByText('Last used')).toHaveCount(0)

  const { email, password } = await quickAccount(page)
  await page.context().clearCookies()
  await signInInPage(page, email, password)
  await expect(page).toHaveURL(/\/home/)
  await signOutInPage(page)
  await page.goto('/auth?mode=login')
  await expect(page.getByRole('button', { name: /Continue with email/ })).toContainText('Last used')
  await expect(page.getByText('Last used')).toHaveCount(1)

  // Apple can't be signed in to from here (test/social.test.js covers what
  // the server remembers), so stand in for having used it.
  await page.route('**/api/auth/providers', (route) => route.fulfill({ json: { google: true, apple: true } }))
  await context.addCookies([{ name: 'voidaj_last_signin', value: 'apple', url: baseURL }])
  await page.reload()
  await expect(page.getByRole('link', { name: /Continue with Apple/ })).toContainText('Last used')
  await expect(page.getByText('Last used')).toHaveCount(1)
  await shot(page, 'last-used')
})

// The shared test server has the admin code switched off (no email to send it
// with), so this one starts its own with the code on.
test.describe('the admin code', () => {
  let server
  let on
  test.beforeAll(async () => {
    if (!local) return
    const port = 8900 + (test.info().workerIndex % 90)
    on = `http://localhost:${port}`
    server = spawn('node', ['server/index.js'], { env: { ...process.env, ...config.webServer.env, API_PORT: String(port), ADMIN_TWO_STEP: 'on' }, stdio: 'ignore' })
    await expect.poll(() => fetch(`${on}/api/health`).then((r) => r.ok, () => false), { timeout: 30_000 }).toBe(true)
  })
  test.afterAll(() => { server?.kill() })

  test('is asked once on a device, and again on a new one', async ({ browser }) => {
    test.skip(!local, 'starts its own server on a local database')
    const here = await anotherDevice(browser, on)
    const page = here.page
    const { email, password } = await quickAccount(page, { name: 'Once Admin' })
    await makeAdmin(email)
    const { rows } = await sql('SELECT id FROM users WHERE email = $1', [email])
    // No email here, so put a known code where the emailed one would go.
    const code = '246810'
    await page.route('**/api/admin/two-step/send', async (route) => {
      const hash = crypto.createHmac('sha256', config.webServer.env.JWT_SECRET).update(code).digest('hex')
      await sql(`INSERT INTO admin_codes (user_id, code_hash, expires_at, tries) VALUES ($1, $2, $3, 0)
        ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, tries = 0`, [rows[0].id, hash, Date.now() + 600_000])
      await route.fulfill({ json: { ok: true, to: 'o•••@example.com' } })
    })
    const gate = page.getByRole('heading', { name: 'Confirm it’s you' })
    const dashboard = page.getByRole('heading', { name: 'Needs you' })

    await page.goto('/admin')
    await expect(gate).toBeVisible()
    await page.getByRole('button', { name: 'Email me a code' }).click()
    await page.getByLabel('Code').fill(code)
    await page.getByRole('button', { name: 'Open the dashboard' }).click()
    await expect(dashboard).toBeVisible()

    await page.goto('/admin')
    await expect(dashboard).toBeVisible()
    // Signing out and back in on the same device doesn't ask again.
    await page.goto('/home')
    await signOutInPage(page)
    await signInInPage(page, email, password)
    await expect(page).toHaveURL(/\/home/)
    await page.goto('/admin')
    await expect(dashboard).toBeVisible()
    await expect(gate).toHaveCount(0)

    const other = await anotherDevice(browser, on)
    await signInInPage(other.page, email, password)
    await expect(other.page).toHaveURL(/\/home/)
    await other.page.goto('/admin')
    await expect(other.page.getByRole('heading', { name: 'Confirm it’s you' })).toBeVisible()
    await here.context.close()
    await other.context.close()
  })
})
