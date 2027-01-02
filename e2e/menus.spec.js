// Found by the QA robot (e2e/qa, Dec 28): on a phone, "Report" on a post
// opened half off the left side of the screen, and picking a longer
// reaction ("Insight", "Support") pushed the words out of the button.
import { test, expect, quickAccount, unique } from './helpers.js'

test('the Report menu and every reaction stay in their place', async ({ page }) => {
  await quickAccount(page)
  const { post } = await (await page.request.post('/api/posts', { data: { audience: 'public', body: `A post to press ${unique()}` } })).json()
  // Someone else reads it: nobody gets a Report button on their own post.
  await page.context().clearCookies()
  await quickAccount(page)
  for (const width of [page.viewportSize().width, 360]) {
    await page.setViewportSize({ width, height: page.viewportSize().height })
    await page.goto(`/post/${post.id}`)
    await page.getByRole('button', { name: 'Report', exact: true }).first().click()
    const menu = page.getByRole('menu')
    await expect(menu.getByText('Spam or self-promotion')).toBeVisible()
    const box = await menu.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y).toBeGreaterThanOrEqual(0)
    await page.getByRole('button', { name: 'Report', exact: true }).first().click()
    for (const kind of ['Insight', 'Support', 'Fire', 'Relate', 'Spark']) {
      await page.getByRole('button', { name: 'Choose a reaction' }).first().click()
      await page.getByRole('menuitem', { name: new RegExp(kind) }).click()
      await expect(page.locator('.eg-spark .eg-act').first()).toContainText(kind)
      const out = await page.locator('.eg-act').evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.innerText))
      expect(out, `${kind} at ${width}px`).toEqual([])
    }
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menus-${width}-${test.info().project.name}.png` })
  }
})
