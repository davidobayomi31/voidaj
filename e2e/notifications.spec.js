// A notification opens the exact thing it's about, wherever on the card you
// tap, and the face opens the person (David and Nuel, Dec 24).
import { test, expect, quickAccount } from './helpers.js'

test('tapping a notification opens the take, tapping the face opens the person', async ({ page, browser }, info) => {
  await quickAccount(page, { name: 'Ada Reader' })
  const made = await page.request.post('/api/posts', { data: { body: 'Hello Lagos', audience: 'public' } })
  expect(made.ok(), await made.text()).toBeTruthy()
  const d = await made.json()
  const other = await browser.newContext({ baseURL: info.project.use.baseURL })
  const them = await other.newPage()
  await quickAccount(them, { name: 'Bola Taker' })
  const take = await them.request.post(`/api/posts/${d.post?.id || d.id}/comments`, { data: { body: 'Nice one' } })
  expect(take.ok(), await take.text()).toBeTruthy()
  await other.close()

  await page.goto('/notifications')
  const card = page.locator('.notif3-item', { hasText: 'left a take' }).first()
  await card.waitFor()
  // The far corner of the card. The adverts column can load after the card is
  // measured and make it narrower, so measure again if the tap misses.
  await expect(async () => {
    const { width, height } = await card.boundingBox()
    await card.click({ position: { x: width - 14, y: height - 10 }, timeout: 3000 })
  }).toPass({ timeout: 20_000 })
  await expect(page).toHaveURL(/\/post\/.+take=/)
  await expect(page.locator('.comment.found')).toBeInViewport()

  await page.goto('/notifications')
  await card.locator('.notif2-face').click()
  await expect(page).toHaveURL(/\/(profile|u)\//)
})
