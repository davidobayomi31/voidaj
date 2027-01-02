// The feed, used the way people use it, with the result checked each time:
// what you post is there once and says what you typed, counts are right after
// a reload, and people you block or posts meant for others stay out of it
// (David, Jan 2). posting.spec.js and together.spec.js cover the basics.
import { test, expect, openComposer, quickAccount, unique } from '../helpers.js'
import { local, record } from './robot.js'

test.skip(!local, 'only on a throwaway site')
test.setTimeout(120_000)
test.afterEach(({}, info) => record(info)) // eslint-disable-line no-empty-pattern

const card = (page, text) => page.locator('.feed-list article.feed-post', { hasText: text })
const ready = (page) => expect(page.locator('.feed-post.skeleton')).toHaveCount(0, { timeout: 30_000 })
const home = async (page) => { await page.goto('/home'); await ready(page) }
const tab = (page, name) => page.getByRole('tab', { name })
async function api(page, method, url, data) {
  const r = await page.request[method](url, data ? { data } : undefined)
  expect(r.ok(), `${method} ${url} answered ${r.status()}`).toBeTruthy()
  return r.json()
}
const make = async (page, body, more = {}) => (await api(page, 'post', '/api/posts', { audience: 'public', body, ...more })).post
const idOf = async (page) => (await api(page, 'get', '/api/auth/me')).user.id
async function other(browser, info, o) {
  const ctx = await browser.newContext(info.project.use)
  const page = await ctx.newPage()
  const me = await quickAccount(page, o)
  return { ctx, page, ...me, id: await idOf(page) }
}
// How many times some words show on a page, once it has stopped changing.
async function shown(page, path, words, arrived) {
  await page.goto(path)
  if (path === '/home') await ready(page)
  await page.waitForLoadState('networkidle').catch(() => {})
  if (arrived) await expect(arrived).toBeVisible()
  return page.getByText(words).count()
}

test('a post: only spaces won’t go, a double tap makes one, and it says what was typed', async ({ page }) => {
  await quickAccount(page); await home(page)
  const u = unique(); const odd = `<b>bold?</b> &amp; https://example.com/a?x=1&y=2#z ${u}`
  const form = await openComposer(page)
  const send = form.getByRole('button', { name: 'Post', exact: true })
  await form.locator('textarea').fill('   \n\n  ')
  await expect(send, 'only spaces can’t be posted').toBeDisabled()
  await form.locator('textarea').fill(`🎉 ${odd}\nsecond line مرحبا`)
  await send.dblclick()
  await expect(card(page, u)).toHaveCount(1)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.reload(); await ready(page)
  await expect(card(page, u), 'a double tap posts once').toHaveCount(1)
  await expect(card(page, u).locator('.fp-text')).toContainText(odd)
  await expect(card(page, u).locator('.fp-text')).toContainText('مرحبا')
})

test('Sparks and takes: the counts are right after fast taps and a reload', async ({ page, browser }, info) => {
  const o = await other(browser, info); const u = unique(); const p = await make(o.page, `Count me ${u}`)
  await quickAccount(page); await home(page)
  const spark = card(page, u).locator('.eg-spark .eg-act')
  const now = async () => [(await card(page, u).locator('.eg-counts span').first().textContent()).replace(/\D/g, ''), await spark.getAttribute('aria-pressed')]
  for (let i = 0; i < 5; i++) await spark.click()
  await expect.poll(now, { message: 'five quick taps leave it on' }).toEqual(['1', 'true'])
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.reload(); await ready(page)
  await expect.poll(now, { message: 'and it’s the same after a reload' }).toEqual(['1', 'true'])
  await page.goto(`/post/${p.id}`)
  const box = page.getByRole('textbox', { name: 'Share your take' })
  await box.fill('   '); await expect(page.getByRole('button', { name: 'Post take' })).toBeDisabled()
  await box.fill('First take here'); await page.getByRole('button', { name: 'Post take' }).dblclick()
  await expect(page.locator('.comment-text', { hasText: 'First take here' })).toHaveCount(1)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.reload()
  await expect(page.locator('.comments-head'), 'a double tap adds one take').toContainText('Takes (1)')
  await o.ctx.close()
})

test('editing and deleting: the change is kept, and deleted stays deleted', async ({ page }) => {
  await quickAccount(page); const u = unique(); await make(page, `before ${u}`); await home(page)
  const mine = card(page, u)
  await mine.getByRole('button', { name: 'Post actions' }).click()
  await page.getByRole('button', { name: 'Edit post' }).click()
  const box = page.getByRole('dialog', { name: 'Edit post' })
  await box.locator('textarea').fill(`after ${u}`); await box.getByRole('button', { name: /save/i }).click()
  await expect(mine).toContainText(`after ${u}`)
  await page.reload(); await ready(page)
  await expect(mine).toContainText(`after ${u}`)
  await mine.getByRole('button', { name: 'Post actions' }).click()
  await mine.getByRole('button', { name: 'Delete post' }).click()
  await mine.getByRole('button', { name: 'Yes, delete it' }).click()
  await expect(mine).toHaveCount(0)
  await page.reload(); await ready(page)
  await expect(mine).toHaveCount(0)
})

test('someone you block is gone from the feed, tags, their post and your takes', async ({ page, browser }, info) => {
  await quickAccount(page); const u = unique(); const o = await other(browser, info)
  const mine = await make(page, `my own ${u}`); const theirs = await make(o.page, `their post ${u} #q${u}`)
  await api(o.page, 'post', `/api/posts/${mine.id}/comments`, { body: `their take ${u}` })
  const look = async () => ({
    feed: await shown(page, '/home', `their post ${u}`, card(page, `my own ${u}`)),
    tag: await shown(page, `/tag/q${u}`, `their post ${u}`),
    post: await shown(page, `/post/${theirs.id}`, `their post ${u}`),
    take: await shown(page, `/post/${mine.id}`, `their take ${u}`, page.getByText(`my own ${u}`).first()),
  })
  const before = await look()
  for (const [where, n] of Object.entries(before)) expect(n, `it shows on ${where} before the block`).toBeGreaterThan(0)
  await page.goto(`/profile/${o.id}`)
  page.on('dialog', (d) => d.accept().catch(() => {}))
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: /^Block / }).click()
  await expect.poll(async () => (await api(page, 'get', '/api/me/blocks')).people.length).toBe(1)
  expect(await look(), 'nothing of theirs shows after the block').toEqual({ feed: 0, tag: 0, post: 0, take: 0 })
  await o.ctx.close()
})

test('a post for followers reaches followers and nobody else', async ({ page, browser }, info) => {
  const o = await other(browser, info); const u = unique()
  const p = await make(o.page, `secret ${u} #f${u}`, { audience: 'followers' })
  await quickAccount(page)
  for (const path of ['/home', `/tag/f${u}`, `/post/${p.id}`]) expect(await shown(page, path, `secret ${u}`), `${path.split('/')[1]} keeps it from a stranger`).toBe(0)
  await api(page, 'post', `/api/users/${o.id}/follow`)
  await home(page)
  await expect(card(page, `secret ${u}`), 'a follower sees it').toHaveCount(1)
  await o.ctx.close()
})

test('a long feed: each post once, newest first, and your place in it is kept', async ({ page, browser }, info) => {
  // In a city of their own, or these 35 would push other tests' posts off Home.
  const u = unique(); const city = `Testville ${u}`
  const o = await other(browser, info, { city })
  for (let i = 1; i <= 35; i++) await make(o.page, `n${String(i).padStart(2, '0')} ${u}`, { audience: 'city' })
  await quickAccount(page, { city }); await home(page)
  const words = (await page.locator('.feed-list article.feed-post').allTextContents()).map((t) => t.match(new RegExp(`n(\\d\\d) ${u}`))?.[1]).filter(Boolean)
  expect(words.length).toBeGreaterThan(10)
  expect(words, 'once each, newest first').toEqual([...new Set(words)].sort().reverse())
  const some = card(page, `n20 ${u}`)
  await some.scrollIntoViewIfNeeded(); await page.waitForTimeout(600)
  await some.getByRole('link', { name: 'Take', exact: true }).click()
  await expect(page).toHaveURL(/\/post\//)
  await page.goBack(); await ready(page)
  await expect(some).toBeInViewport({ timeout: 8000 })
  const bottom = async () => { for (let i = 0; i < 40 && !(await card(page, `n03 ${u}`).count()); i++) { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(150) } }
  await bottom()
  await expect(card(page, `n03 ${u}`), 'older posts load as you reach the end').toHaveCount(1)
  const all = (await page.locator('.feed-list article.feed-post').allTextContents()).map((t) => t.match(new RegExp(`n(\\d\\d) ${u}`))?.[1]).filter(Boolean)
  expect(all.length, 'every one of the 35').toBe(35)
  expect(new Set(all).size, 'and each of them once').toBe(35)
  // Your place is kept down there too, and a Spark given on the post shows.
  const deep = card(page, `n03 ${u}`)
  await deep.scrollIntoViewIfNeeded(); await page.waitForTimeout(600)
  await deep.getByRole('link', { name: 'Take', exact: true }).click()
  await expect(page).toHaveURL(/\/post\//)
  await page.locator('.thread-post .eg-spark .eg-act').click()
  await expect(page.locator('.thread-post .eg-spark .eg-act')).toHaveAttribute('aria-pressed', 'true')
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.goBack()
  await expect(deep).toBeInViewport({ timeout: 8000 })
  await expect(deep.locator('.eg-spark .eg-act')).toHaveAttribute('aria-pressed', 'true')
  await o.ctx.close()
})

test('a slow change of tab doesn’t show the old tab’s posts under the new name', async ({ page, browser }, info) => {
  const o = await other(browser, info); const u = unique(); await make(o.page, `stranger ${u}`)
  await quickAccount(page); await home(page)
  await expect(card(page, u)).toHaveCount(1)
  await page.getByRole('link', { name: /^Home$/ }).filter({ visible: true }).first().click()
  await page.waitForTimeout(1000)
  await page.route('**/api/feed?tab=following', async (r) => { await new Promise((s) => setTimeout(s, 4000)); await r.fallback().catch(() => {}) })
  await tab(page, /Following/).click()
  await expect(tab(page, /Following/)).toHaveAttribute('aria-selected', 'true')
  await expect(card(page, u)).toHaveCount(0, { timeout: 1500 })
  await o.ctx.close()
})

test('a line marks where posts you’ve already seen start', async ({ page, browser }, info) => {
  const u = unique(); const city = `Lineville ${u}`; const o = await other(browser, info, { city })
  await make(o.page, `seen one ${u}`, { audience: 'city' })
  await quickAccount(page, { city }); await home(page)
  const line = page.getByRole('separator', { name: 'Posts you’ve already seen' })
  await expect(card(page, `seen one ${u}`)).toHaveCount(1)
  await card(page, `seen one ${u}`).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.waitForTimeout(2200)
  for (const name of ['For You', 'Nearby']) {
    await home(page); await tab(page, name).click(); await ready(page)
    // Made after the page opened and brought in by tapping Home. One already on
    // screen counts as seen after a second, so a slow run would see it too soon.
    await make(o.page, `new on ${name} ${u}`, { audience: 'city' })
    await page.getByRole('link', { name: /^Home$/ }).filter({ visible: true }).first().click()
    await expect(card(page, `new on ${name} ${u}`)).toHaveCount(1)
    await expect(line).toHaveCount(1)
    const order = await page.locator('.feed-list').evaluate((list, want) => [...list.children].map((el) => want.find((w) => el.textContent.includes(w))).filter(Boolean), [`new on ${name} ${u}`, 'Posts you’ve already seen', `seen one ${u}`])
    expect(order, 'new, then the line, then seen').toEqual([`new on ${name} ${u}`, 'Posts you’ve already seen', `seen one ${u}`])
  }
  await o.ctx.close()
})

test('hidden and muted posts stay off tag pages too', async ({ page, browser }, info) => {
  const o = await other(browser, info); const u = unique()
  const h = await make(o.page, `to hide ${u} #h${u}`); await make(o.page, `to mute ${u} #m${u}`)
  await quickAccount(page)
  expect(await shown(page, `/tag/h${u}`, `to hide ${u}`), 'it’s on the tag page to begin with').toBeGreaterThan(0)
  await api(page, 'post', `/api/posts/${h.id}/hide`)
  const hidden = await shown(page, `/tag/h${u}`, `to hide ${u}`)
  await expect(hidden).toBe(0)
  await api(page, 'put', `/api/users/${o.id}/mute`, { kind: 'mute' })
  const muted = await shown(page, `/tag/m${u}`, `to mute ${u}`)
  await expect(muted).toBe(0)
  await o.ctx.close()
})

test('a poll: a vote counts once, can be changed, and shows on the post’s own page', async ({ page }, info) => {
  await quickAccount(page); const u = unique()
  const p = await make(page, `Where to ${u}?`, { poll: ['Yaba', 'Ikeja'] })
  await home(page)
  await card(page, u).getByRole('button', { name: /Yaba/ }).click()
  await expect(card(page, u).locator('.poll')).toContainText('1 vote')
  await card(page, u).getByRole('button', { name: /Ikeja/ }).dblclick()
  await expect(card(page, u).getByRole('button', { name: /Ikeja/ })).toContainText('100%')
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.reload(); await ready(page)
  await expect(card(page, u).locator('.poll')).toContainText('1 vote')
  await expect(card(page, u).getByRole('button', { name: /Ikeja/ })).toHaveAttribute('aria-pressed', 'true')
  await page.goto(`/post/${p.id}`)
  await expect(page.locator('.thread-post')).toContainText(u)
  await expect(page.getByRole('button', { name: /Yaba/ })).toBeVisible({ timeout: 3000 })
})
