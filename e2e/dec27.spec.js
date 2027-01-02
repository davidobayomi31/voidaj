// Nuel's bugs from Dec 24 to 27, the way a person meets them.
import { readFileSync } from 'fs'
import { test, expect, quickAccount, openComposer, unique } from './helpers.js'

const shot = (page, name, info) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${info.project.name}.png` }) : null)
const clip = readFileSync(new URL('./fixtures/clip.webm', import.meta.url))

test('a video whose type the phone left empty can be previewed and posted', async ({ page }, info) => {
  await quickAccount(page)
  await page.goto('/home')
  const composer = await openComposer(page)
  await composer.locator('textarea').first().fill(`Video ${unique()}`)
  await composer.locator('input[type="file"]').first().setInputFiles({ name: 'clip.webm', mimeType: '', buffer: clip })
  const preview = composer.locator('.media-chip.video video')
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((v) => v.readyState)).toBeGreaterThan(0)
  await expect(preview).toHaveAttribute('poster', /^blob:/)
  await shot(page, 'video-preview', info)
  await composer.getByRole('button', { name: /^Post/ }).click()
  await expect(page.locator('video.media-video').first()).toBeAttached({ timeout: 20_000 })
})

test('settings icons sit in the middle of their tiles', async ({ page }, info) => {
  await quickAccount(page)
  for (const mode of ['light', 'dark']) {
    await page.goto('/settings')
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; document.documentElement.dataset.theme = m }, mode)
    await expect(page.locator('.settings-nav .itile').first()).toBeVisible()
    const off = await page.locator('.settings-nav .itile').evaluateAll((els) => els.map((e) => {
      const a = e.getBoundingClientRect(), b = e.querySelector('svg').getBoundingClientRect()
      return Math.max(Math.abs(a.x + a.width / 2 - b.x - b.width / 2), Math.abs(a.y + a.height / 2 - b.y - b.height / 2))
    }))
    expect(Math.max(...off)).toBeLessThan(1)
    await shot(page, `settings-${mode}`, info)
  }
})

test('looking at Kano: says there is nothing yet, and a refresh stays in Kano', async ({ page }, info) => {
  await quickAccount(page, { city: 'Abuja' })
  await page.goto('/explore')
  await page.locator('.photo-cards').getByText('Kano', { exact: true }).click()
  await expect(page).toHaveURL(/\/home/)
  await expect(page.locator('.hero-x-eyebrow')).toContainText('Kano')
  await page.reload()
  await expect(page.locator('.hero-x-eyebrow')).toContainText('Kano')
  await page.goto('/explore')
  await expect(page.locator('.xp-news')).toContainText('News in Kano')
  await expect(page.locator('.xp-news')).toContainText('Nothing in Kano yet')
  await shot(page, 'kano', info)
})

test('a message pops up once, not again on refresh, and chats show photos', async ({ page, browser, baseURL }, info) => {
  const me = await quickAccount(page)
  const mine = (await (await page.request.get('/api/auth/me')).json()).user
  const ctx = await browser.newContext({ baseURL }); const other = await ctx.newPage()
  await quickAccount(other, { name: 'Photo Friend' })
  const photo = `data:image/jpeg;base64,${readFileSync(new URL('./fixtures/photo.jpg', import.meta.url)).toString('base64')}`
  const up = await other.request.post('/api/uploads', { data: { kind: 'avatar', image: photo } })
  expect(up.ok(), await up.text()).toBeTruthy()
  expect((await other.request.patch('/api/auth/me', { data: { photo: (await up.json()).url } })).ok()).toBeTruthy()
  expect((await other.request.post(`/api/messages/${mine.id}`, { data: { body: 'Waiting for you' } })).ok()).toBeTruthy()
  const inbox = () => page.waitForResponse((r) => r.url().endsWith('/api/messages') && r.ok())
  for (let i = 0; i < 2; i++) {
    const loaded = inbox()
    await (i ? page.reload() : page.goto('/home'))
    await loaded
    await page.waitForTimeout(500)
    await expect(page.locator('.msg-alert')).toHaveCount(0)
  }
  await other.request.post(`/api/messages/${mine.id}`, { data: { body: 'A new one' } })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.locator('.msg-alert')).toContainText('A new one')
  // Someone new waits under Requests until you write back (Nuel, Dec 28).
  const friend = (await (await other.request.get('/api/auth/me')).json()).user
  expect((await page.request.post(`/api/messages/${friend.id}`, { data: { body: 'Hi!' } })).ok()).toBeTruthy()
  await page.goto('/chats')
  await expect(page.locator('.dm-item .dm-face-photo')).toBeVisible()
  await shot(page, 'chats', info)
  await ctx.close()
  expect(me.email).toBeTruthy()
})
