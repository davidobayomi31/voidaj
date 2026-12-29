// The adverts on a phone's Home change every five seconds. One used to be
// swapped out under a slow tap, which then did nothing (QA robot, Dec 28).
import { test, expect, quickAccount } from './helpers.js'

test('a slow tap opens the advert that was tapped', async ({ page }, info) => {
  test.skip(!info.project.name.includes('phone'), 'only phones have the bars')
  await quickAccount(page)
  await page.goto('/home')
  // Not the "Your business here" bar that stands in while they load.
  const bar = page.locator('.ad-bar:not(.ad-bar-empty)').first()
  await expect(bar).toBeVisible()
  await page.waitForLoadState('networkidle')
  await bar.scrollIntoViewIfNeeded()
  // Left alone, they do change.
  const before = await bar.locator('strong').innerText()
  await expect(bar.locator('strong')).not.toHaveText(before, { timeout: 8000 })
  // Held down for longer than a change takes.
  const tapped = await bar.locator('strong').innerText()
  const box = await bar.boundingBox()
  await page.mouse.move(box.x + 60, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(6000)
  await expect(bar.locator('strong')).toHaveText(tapped)
  await page.mouse.up()
  await expect(page.locator('.ad-full')).toContainText(tapped)
  await page.getByRole('button', { name: 'Close advert' }).click()
  await expect(page.locator('.ad-full')).toHaveCount(0)
})
