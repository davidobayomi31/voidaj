// After a deploy, open the live site's pages in a real browser, signed in as
// the test account, on a phone and a desktop (David, Dec 23: "every time a
// pull request goes live, that test account checks everything again").
//   SMOKE_EMAIL=… SMOKE_PASSWORD=… node scripts/smoke-pages.mjs [https://voidaj.com]
// It only looks: once signed in, anything a page tries to send or change is
// stopped before it leaves the browser, so nothing is posted, sent or
// joined. The repo and its logs are public, so page text and addresses of
// people's things are never printed. Exits 1 if any page is broken.
import { chromium } from '@playwright/test'
import { overflowProblems, overlapProblems, squeezedProblems } from './layout-check.mjs'

const BASE = (process.argv[2] || 'https://voidaj.com').replace(/\/$/, '')
const { SMOKE_EMAIL: email, SMOKE_PASSWORD: password, SMOKE_CHANNEL: channel } = process.env
if (!email || !password) { console.log('skip  page checks (no test account set)'); process.exit(0) }

const PAGES = [
  ['Home', '/home'], ['Explore', '/explore'], ['For you', '/suggestions'], ['Events', '/events'],
  ['Quick Jobs', '/jobs'], ['Find people', '/jobs?view=people'], ['My jobs', '/jobs?view=mine'], ['Services', '/services'],
  ['Communities', '/communities'], ['Businesses', '/businesses'], ['Chat', '/chats'], ['Group chats', '/chats?tab=groups'],
  ['Notifications', '/notifications'], ['Your profile', '/profile/me'], ['Badges', '/badges'], ['VOIDAJ Journey', '/journey'], ['Inviting people', '/journey?tab=invite'], ['Saved', '/saved'],
  ['Add Hub', '/add'], ['Settings', '/settings'], ['Account settings', '/settings/account'], ['Privacy settings', '/settings/privacy'], ['Your year', '/year'],
]
// The newest of each kind of thing, opened too. Nothing there yet is fine.
const FIRST = [
  ['An event', '/api/events', 'events', (x) => `/event/${x.id}`],
  ['A job', '/api/jobs', 'jobs', (x) => `/jobs?job=${x.id}`],
  ['A community', '/api/communities', 'communities', (x) => `/community/${x.id}`],
  ['A business', '/api/businesses', 'businesses', (x) => `/business/${x.id}`],
  ['A post', '/api/feed', 'posts', (x) => `/post/${x.id}`],
]
// Pop-ups, opened but never sent (Nuel, Dec 24: the feed's tabs were drawn
// over "Edit post", and every release check was green).
const POPUPS = [
  ['Followers', '/profile/me', (page) => page.locator('.pf2-stats button', { hasText: 'Followers' }).click()],
  ['Edit profile', '/profile/me', (page) => page.getByRole('button', { name: 'Edit profile' }).click()],
  ['Loom a post', '/home', async (page) => { const b = page.locator('.feed-post').getByRole('button', { name: /^Loom/ }).first(); if (!(await b.count())) return false; await b.click() }],
]
const SIZES = [['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ['desktop', { viewport: { width: 1280, height: 800 } }]]

const browser = await chromium.launch({ channel: channel || undefined })
let failed = 0
const say = (ok, name, why = '') => { if (!ok) failed++; console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${why ? `: ${why}` : ''}`) }

// Sign in once and share the session between the two sizes.
const door = await browser.newContext()
const login = await door.request.post(`${BASE}/api/auth/login`, { data: { email, password } })
const me = login.ok() ? (await (await door.request.get(`${BASE}/api/auth/me`)).json()).user : null
say(!!me, 'test account signs in', me ? '' : `got ${login.status()}`)
if (me && !me.onboarded) say(false, 'test account is set up', 'it has not finished the welcome steps, so every page sends it there')

async function look(context, name, path, open) {
  const page = await context.newPage()
  const wrong = new Set()
  page.on('pageerror', (e) => wrong.add(`the page crashed (${String(e.message).slice(0, 120)})`))
  // Only the first two parts of an address: the rest can be someone's id.
  page.on('response', (r) => { const u = new URL(r.url()); if (u.origin === new URL(BASE).origin && u.pathname.startsWith('/api/') && r.status() >= 500) wrong.add(`${u.pathname.split('/').slice(0, 3).join('/')} answered ${r.status()}`) })
  try {
    await page.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 20_000 })
    await page.waitForFunction(() => !document.querySelector('.page-loading') && (document.querySelector('main')?.innerText.trim().length || 0) > 30, null, { timeout: 15_000 })
      .catch(() => wrong.add('the page stayed empty'))
    await page.waitForTimeout(1200) // late errors, and lists that load after the page
    const at = new URL(page.url())
    if (at.pathname !== path.split('?')[0] && !(path === '/profile/me' && /^\/(profile|u)\//.test(at.pathname))) wrong.add(`it opened /${at.pathname.split('/')[1]} instead`)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    if (over > 2) wrong.add(`it slides sideways by ${over}px`)
    if (open && await open(page) !== false) {
      await page.locator('.modal-backdrop').waitFor({ timeout: 8_000 }).catch(() => wrong.add('the pop-up did not open'))
      await page.waitForTimeout(500)
    }
    // Things drawn on top of each other, cut off, or squeezed to nothing. No
    // page text: these logs are public. The last two were added on Dec 28,
    // when Nuel found a squeezed job title and cut-off buttons on pages this
    // check had passed.
    for (const problems of [overlapProblems, overflowProblems, squeezedProblems]) for (const p of await page.evaluate(problems, { words: false })) wrong.add(p)
  } catch (e) { wrong.add(String(e.message).split('\n')[0].slice(0, 160)) }
  await page.close()
  return [...wrong].join('; ')
}

if (me?.onboarded) {
  const extra = []
  for (const [name, from, key, to] of FIRST) {
    const list = await door.request.get(BASE + from).then((r) => r.json()).catch(() => null)
    if (!Array.isArray(list?.[key])) say(false, `${name}: the list loads`)
    else if (list[key][0]?.id) extra.push([name, to(list[key][0])])
  }
  const session = await door.storageState()
  await Promise.all(SIZES.map(async ([size, options]) => {
    const context = await browser.newContext({ ...options, storageState: session })
    await context.addInitScript(() => { try { localStorage.setItem('voidaj_tour_done', '1') } catch { /* private mode */ } })
    await context.route('**/api/**', (route) => (['GET', 'HEAD'].includes(route.request().method()) ? route.continue() : route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })))
    // Vercel's analytics script only exists on Vercel.
    if (BASE.includes('localhost')) await context.route('**/_vercel/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }))
    for (const [name, path, open] of [...PAGES, ...extra, ...POPUPS]) {
      let why = await look(context, name, path, open)
      if (why) why = await look(context, name, path, open) // once more: a slow moment isn't a broken page
      say(!why, `${name} (${size})`, why)
    }
    await context.close()
  }))
  await door.request.post(`${BASE}/api/auth/logout`).catch(() => {})
}
await browser.close()
console.log(failed ? `\n${failed} page check(s) failed` : '\nAll pages opened')
process.exit(failed ? 1 : 0)
