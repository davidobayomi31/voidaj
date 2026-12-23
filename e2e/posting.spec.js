// Posting from Home: words, a photo, a video, a take on a post, a Spark,
// and what happens when the connection drops halfway.
import path from 'path'
import { fileURLToPath } from 'url'
import { test, expect, unique, quickAccount, openComposer } from './helpers.js'

const fixture = (name) => path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', name)
const postIn = (page, text) => page.locator('.feed-list article.feed-post', { hasText: text })

test.beforeEach(async ({ page }) => {
  await quickAccount(page)
  await page.goto('/home')
})

test('a text post shows at once and is still there after a reload', async ({ page }) => {
  const text = `Hello Lagos from a test ${unique()}`
  const composer = await openComposer(page)
  await composer.locator('textarea').fill(text)
  await composer.getByRole('button', { name: 'Post' }).click()
  await expect(postIn(page, text)).toBeVisible()
  await expect(page.locator('form.feed-composer')).toHaveCount(0)
  await page.reload()
  await expect(postIn(page, text)).toBeVisible()
})

test('a photo post uploads and shows the photo in the feed', async ({ page }) => {
  const text = `Photo test ${unique()}`
  const composer = await openComposer(page)
  await composer.locator('input[type="file"]').setInputFiles(fixture('photo.jpg'))
  await expect(composer.locator('.media-note.error')).toHaveCount(0)
  await expect(composer.getByRole('button', { name: 'Post' })).toBeEnabled()
  await composer.locator('textarea').fill(text)
  await composer.getByRole('button', { name: 'Post' }).click()
  const post = postIn(page, text)
  await expect(post).toBeVisible({ timeout: 20_000 })
  const img = post.locator('img').last()
  await expect(img).toBeVisible()
  // The photo really loads (not a broken image).
  await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(true)
  await page.reload()
  await expect(postIn(page, text).locator('img').last()).toBeVisible()
})

test('a short video post uploads and shows in the feed', async ({ page }) => {
  const text = `Video test ${unique()}`
  const composer = await openComposer(page)
  await composer.locator('input[type="file"]').setInputFiles(fixture('clip.webm'))
  await expect(composer.locator('.media-note.error')).toHaveCount(0)
  await expect(composer.getByRole('button', { name: 'Post' })).toBeEnabled({ timeout: 15_000 })
  await composer.locator('textarea').fill(text)
  await composer.getByRole('button', { name: 'Post' }).click()
  const post = postIn(page, text)
  await expect(post).toBeVisible({ timeout: 30_000 })
  await expect(post.locator('video.media-video')).toBeAttached()
})

test('a file that isn’t a photo or video gets a clear message', async ({ page }) => {
  const composer = await openComposer(page)
  await composer.locator('input[type="file"]').setInputFiles({ name: 'clip.mkv', mimeType: 'video/x-matroska', buffer: Buffer.from('not really a video') })
  await expect(composer.locator('.media-note.error')).toHaveText(/MP4, MOV or WebM/)
})

test('posting with no connection says so and keeps the words, then works', async ({ page }) => {
  const text = `Offline then online ${unique()}`
  const composer = await openComposer(page)
  await composer.locator('textarea').fill(text)
  await page.route('**/api/posts', (route) => route.abort('internetdisconnected'))
  await composer.getByRole('button', { name: 'Post' }).click()
  await expect(composer.locator('.auth-error')).toHaveText(/offline/i)
  await expect(composer.locator('textarea')).toHaveValue(text)
  await page.unroute('**/api/posts')
  await composer.getByRole('button', { name: 'Post' }).click()
  await expect(postIn(page, text)).toBeVisible()
})

test('a server error page while posting reads as plain words, not "Failed to fetch"', async ({ page }) => {
  test.info().annotations.push({ type: 'expects-5xx' })
  const composer = await openComposer(page)
  await composer.locator('textarea').fill(`Timed out ${unique()}`)
  await page.route('**/api/posts', (route) => route.fulfill({ status: 504, contentType: 'text/html', body: '<html>Gateway Timeout</html>' }))
  await composer.getByRole('button', { name: 'Post' }).click()
  await expect(composer.locator('.auth-error')).toHaveText(/took too long/)
})

test('a take on a post shows under it, and errors are shown', async ({ page }) => {
  const text = `Discuss this ${unique()}`
  const composer = await openComposer(page)
  await composer.locator('textarea').fill(text)
  await composer.getByRole('button', { name: 'Post' }).click()
  const id = await postIn(page, text).getAttribute('data-post-id')
  await page.goto(`/post/${id}`)
  const take = `My take ${unique()}`
  await page.getByLabel('Share your take').fill(take)
  await page.getByRole('button', { name: 'Post take' }).click()
  await expect(page.locator('.comment-text', { hasText: take })).toBeVisible()
  await expect(page.getByLabel('Share your take')).toHaveValue('')

  // A refused take says why instead of quietly doing nothing.
  await page.route(`**/api/posts/${id}/comments`, (route) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'You’re posting very fast. Take a breather and try again in a minute.' }) }))
  await page.getByLabel('Share your take').fill('Another one')
  await page.getByRole('button', { name: 'Post take' }).click()
  await expect(page.locator('.thread-composer .auth-error')).toHaveText(/posting very fast/)
})

test('a Spark sticks after a reload, and a failed one is undone', async ({ page }) => {
  const text = `Spark me ${unique()}`
  const composer = await openComposer(page)
  await composer.locator('textarea').fill(text)
  await composer.getByRole('button', { name: 'Post' }).click()
  const post = postIn(page, text)
  await post.locator('.eg-spark .eg-act').click()
  await expect(post.locator('.eg-spark .eg-act[aria-pressed="true"]')).toBeVisible()
  await page.reload()
  await expect(postIn(page, text).locator('.eg-spark .eg-act[aria-pressed="true"]')).toBeVisible()

  // Take it back while the connection is down: the Spark comes back on.
  await page.route('**/api/posts/*/spark', (route) => route.abort('internetdisconnected'))
  await postIn(page, text).locator('.eg-spark .eg-act').click()
  await expect(postIn(page, text).locator('.eg-spark .eg-act[aria-pressed="true"]')).toBeVisible()
  await expect(page.getByText(/offline/i).first()).toBeVisible()
})
