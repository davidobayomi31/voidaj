// The Companion: ask where something is, and be taken there.
import { test, expect, quickAccount } from './helpers.js'

test('the Companion says where something is and takes you there', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/home')
  // A floating button on a phone, an entry in the side menu on a computer.
  await page.getByRole('button', { name: /Companion$/ }).filter({ visible: true }).first().click()
  const drawer = page.getByRole('dialog', { name: 'Companion' })
  await expect(drawer).toContainText('ask me where to find something')
  await drawer.getByLabel('Message the companion').fill('How do I change my password?')
  await drawer.getByRole('button', { name: 'Send' }).click()
  await expect(drawer).toContainText('Change my password or email')
  // Your own question can be read: not writing in the colour of its bubble.
  const own = await drawer.locator('.bubble.user').evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor])
  expect(own[0]).not.toBe(own[1])
  if (process.env.SHOTS) {
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${process.env.SHOTS}/companion-open-${test.info().project.name}.png` })
  }
  await drawer.getByRole('link', { name: 'Take me there' }).first().click()
  await expect(page).toHaveURL(/\/settings\/account/)
  await expect(drawer).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/companion-button-${test.info().project.name}.png` })
})

test('visitors aren’t shown a Companion they can’t use', async ({ page }) => {
  await page.goto('/explore')
  await expect(page.getByRole('heading').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /Companion/ })).toHaveCount(0)
})

// Found by the QA robot: with Larger text on, the drawer ran off a 390px phone.
test('the drawer stays on a small phone’s screen with Larger text on', async ({ page }) => {
  await quickAccount(page)
  await page.setViewportSize({ width: 390, height: 664 })
  await page.goto('/settings/preferences')
  await page.getByRole('switch', { name: /Larger text/ }).locator('xpath=ancestor::label').click()
  await expect(page.locator('html')).toHaveClass(/pref-large-text/)
  await page.getByRole('button', { name: /Companion$/ }).filter({ visible: true }).first().click()
  const drawer = page.getByRole('dialog', { name: 'Companion' })
  await expect(drawer).toBeVisible()
  await page.waitForTimeout(400) // it slides in
  const box = await drawer.boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
})
