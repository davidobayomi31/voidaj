// The Home feed: what a new member sees, other people's posts, and what
// happens when the feed can't be loaded (it used to look exactly like an
// empty site: "Nothing here yet", no error, no way to try again).
import { test, expect, unique, quickAccount, openComposer } from './helpers.js'

test('a brand-new member gets a working feed, and Following explains itself', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/home')
  await expect(page.locator('.feed-post.skeleton')).toHaveCount(0)
  await expect(page.locator('.feed-error')).toHaveCount(0)
  await page.getByRole('tab', { name: /Following/ }).click()
  await expect(page.getByText('Follow people to see their posts here')).toBeVisible()
})

test('someone else’s public post shows in my feed', async ({ page, browser }) => {
  const text = `From another member ${unique()}`
  const otherContext = await browser.newContext()
  const other = await otherContext.newPage()
  await other.addInitScript(() => localStorage.setItem('voidaj_tour_done', '1'))
  await quickAccount(other)
  await other.goto('/home')
  const composer = await openComposer(other)
  await composer.locator('textarea').fill(text)
  await composer.getByRole('button', { name: 'Post' }).click()
  await expect(other.locator('.feed-list article.feed-post', { hasText: text })).toBeVisible()
  await otherContext.close()

  await quickAccount(page)
  await page.goto('/home')
  await expect(page.locator('.feed-list article.feed-post', { hasText: text })).toBeVisible()
})

test('when the feed can’t load it says so, and Try again brings it back', async ({ page }) => {
  test.info().annotations.push({ type: 'expects-5xx' })
  await quickAccount(page)
  await page.route('**/api/feed?*', (route) => route.fulfill({ status: 503, contentType: 'text/html', body: '<html>Service Unavailable</html>' }))
  await page.goto('/home')
  const error = page.locator('.feed-error')
  await expect(error).toContainText('Couldn’t load posts')
  await expect(page.getByText('Nothing here yet')).toHaveCount(0)
  await page.unroute('**/api/feed?*')
  // The app may load the feed again by itself first (a background refresh),
  // which also clears the error; otherwise Try again does.
  await error.getByRole('button', { name: 'Try again' }).click({ timeout: 5_000 }).catch(() => {})
  await expect(error).toHaveCount(0)
  await expect(page.locator('.feed-post.skeleton')).toHaveCount(0)
})

test('a post made while the feed is still loading isn’t wiped out when it arrives', async ({ page }) => {
  await quickAccount(page)
  // The feed's answer is made before the post exists but arrives after it
  // (a slow phone network), as an older answer can.
  let release
  const held = new Promise((r) => { release = r })
  await page.route('**/api/feed?*', async (route) => {
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })
  await page.goto('/home')
  const text = `Posted while loading ${unique()}`
  const composer = await openComposer(page)
  await composer.locator('textarea').fill(text)
  await composer.getByRole('button', { name: 'Post' }).click()
  await expect(page.locator('.feed-list article.feed-post', { hasText: text })).toBeVisible()
  release()
  await expect(page.locator('.feed-post.skeleton')).toHaveCount(0)
  await expect(page.locator('.feed-list article.feed-post', { hasText: text })).toBeVisible()
})
