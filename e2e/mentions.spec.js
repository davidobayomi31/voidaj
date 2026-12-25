// Typing @ or # in a post or a take suggests people, places and hashtags
// (David, Dec 23: typing "@femi" showed nothing).
import { test, expect, unique, quickAccount, openComposer, PASSWORD } from './helpers.js'

// Another member to mention, made through the API with a known name.
async function member(browser, baseURL, first) {
  const ctx = await browser.newContext({ baseURL })
  const name = `${first} Tester${unique()}`
  const email = `e2e-m-${unique()}@example.com`
  const r = await ctx.request.post('/api/auth/register', { data: { name, email, password: PASSWORD, over16: true, country: 'NG' } })
  const b = await r.json()
  if (b.needsCode) await ctx.request.post('/api/auth/register', { data: { name, email, password: PASSWORD, over16: true, country: 'NG', code: b.devCode } })
  const me = await (await ctx.request.get('/api/auth/me')).json()
  return { ctx, name, handle: me.user.handle }
}

test('@ in a post suggests people, and picking one puts their username in', async ({ page, browser, baseURL }) => {
  const femi = await member(browser, baseURL, `Femi${unique().slice(0, 4)}`)
  await quickAccount(page)
  await page.goto('/home')
  const composer = await openComposer(page)
  const box = composer.getByLabel('What’s happening')
  await box.pressSequentially(`Great day with ${femi.handle.slice(0, 6)}`)
  const list = composer.getByRole('listbox')
  await expect(list).toBeVisible()
  await list.getByRole('option', { name: new RegExp(femi.name) }).click()
  await expect(box).toHaveValue(`Great day with ${femi.handle} `)
  await expect(list).toHaveCount(0)
  // Keep typing, post, and the mention is a link to their profile.
  const words = `at the park ${unique()}`
  await box.pressSequentially(words)
  // Typing straight after picking keeps the words in order.
  await expect(box).toHaveValue(`Great day with ${femi.handle} ${words}`)
  await composer.getByRole('button', { name: 'Post' }).click()
  const post = page.locator('.feed-list article.feed-post', { hasText: words }).first()
  await expect(post.locator('a.rt-mention')).toHaveText(femi.handle)
  await femi.ctx.close()
})

test('@ suggests places, and the keyboard can pick', async ({ page }) => {
  await quickAccount(page)
  await page.goto('/home')
  const composer = await openComposer(page)
  const box = composer.getByLabel('What’s happening')
  await box.pressSequentially('Heading to @Abu')
  const list = composer.getByRole('listbox')
  const abuja = list.getByRole('option', { name: /Abuja/ })
  await expect(abuja).toBeVisible()
  // Move down to Abuja with the arrow keys and press Enter.
  const options = list.getByRole('option')
  const n = await options.count()
  for (let i = 0; i < n && (await abuja.getAttribute('aria-selected')) !== 'true'; i++) await box.press('ArrowDown')
  await box.press('Enter')
  await expect(box).toHaveValue('Heading to #abuja ')
  // Escape closes the list without changing the words.
  await box.pressSequentially('@')
  await box.press('Escape')
  await expect(list).toHaveCount(0)
})

test('# suggests hashtags people are using, most used first', async ({ page }) => {
  // Letters only, so each run's tag is its own (#party plus six letters).
  const tag = `party${unique().slice(0, 6).replace(/[0-9]/g, (d) => 'ghijklmnop'[d])}`
  await quickAccount(page)
  // Two posts use the tag, so it's popular.
  for (const words of [`Saturday #${tag} at mine`, `Who's coming #${tag}`]) {
    expect((await page.request.post('/api/posts', { data: { audience: 'public', body: words } })).ok()).toBeTruthy()
  }
  await page.goto('/home')
  const composer = await openComposer(page)
  const box = composer.getByLabel('What’s happening')
  await box.pressSequentially(`Ready for #${tag.slice(0, 4)}`)
  const option = composer.getByRole('listbox').getByRole('option', { name: new RegExp(`#${tag}`) })
  await expect(option).toBeVisible()
  await expect(option).toContainText('2 posts')
  await option.click()
  await expect(box).toHaveValue(`Ready for #${tag} `)
})

test('@ works in a take on a post, and Enter picks instead of sending', async ({ page, browser, baseURL }) => {
  const ada = await member(browser, baseURL, `Ada${unique().slice(0, 4)}`)
  await quickAccount(page)
  const made = await (await page.request.post('/api/posts', { data: { audience: 'public', body: `Thoughts? ${unique()}` } })).json()
  await page.goto(`/post/${made.post.id}`)
  const box = page.getByLabel('Share your take')
  await box.pressSequentially(`Agree with ${ada.handle.slice(0, 5)}`)
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(ada.name) }).hover()
  await box.press('Enter')
  await expect(box).toHaveValue(new RegExp(`Agree with ${ada.handle.replace('.', '\\.')} $`))
  await expect(page.locator('.comment-text')).toHaveCount(0) // nothing sent yet
  await box.press('Enter')
  await expect(page.locator('.comment-text', { hasText: ada.handle })).toBeVisible()
  await ada.ctx.close()
})
