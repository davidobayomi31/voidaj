// With “reduce motion” on, the globe on Your Year stands still, so it isn't
// redrawn sixty times a second (that made the page crawl on a slow machine).
import { test, expect, quickAccount } from './helpers.js'

test('the globe on Your Year rests when motion is reduced', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    window.globeDraws = 0
    for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced']) {
        const real = C?.prototype[name]
        if (real) C.prototype[name] = function (...a) { if (this.canvas.classList?.contains('yr-canvas')) window.globeDraws++; return real.apply(this, a) }
      }
    }
  })
  await quickAccount(page)
  await page.goto('/year')
  await expect(page.locator('.yr-canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.globeDraws)).toBeGreaterThan(0)
  await page.waitForTimeout(1000)
  const before = await page.evaluate(() => window.globeDraws)
  await page.waitForTimeout(2000)
  const during = await page.evaluate(() => window.globeDraws) - before
  // Now and then, not every frame (which would be 100 or more in two seconds).
  expect(during).toBeLessThanOrEqual(12)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/year-still-${test.info().project.name}.png` })
})
