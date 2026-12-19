// Pre-release check: the feed must not have things overlapping (David, Dec 19:
// "make sure there's no overlapping features so the feed stops acting up").
//
//   npm run test:feed                      starts its own copy of the site and checks it
//   BASE_URL=https://staging.example npm run test:feed   checks a site that is already running
//                                           (it signs up a throwaway account, so use a
//                                           preview/staging site, never voidaj.com)
//
// It opens the real site in Chrome, signs up a throwaway account, posts a
// wide photo, a tall photo, a three-photo post and a four-photo post, then
// scrolls the whole feed on a phone and on a computer and fails if:
//   - two posts overlap, or a post's photos spill into another post
//   - slides in a multi-photo post are different heights (the black gap)
//   - a sideways-scrolling row can also scroll up and down (tabs vanish)
//   - the page scrolls sideways on a phone
//   - the desktop adverts sit on top of the feed, or the feed doesn't widen
//     when they slip away
// Needs Google Chrome installed (set CHROME=/path/to/chrome for another one).
// Exit code 0 = pass, 1 = fail.
import puppeteer from 'puppeteer-core'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

// With no BASE_URL it starts its own copy of the site on spare ports with
// email turned OFF, so the throwaway sign-up never sends a real email and
// never touches the dev server you may have running.
const OWN = !process.env.BASE_URL
const BASE = process.env.BASE_URL || 'http://localhost:5199'
const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(existsSync)

const failures = []
const fail = (where, msg) => { failures.push(`${where}: ${msg}`); console.log(`  ✗ ${msg}`) }
const ok = (msg) => console.log(`  ✓ ${msg}`)

async function reachable() { try { return (await fetch(BASE)).ok } catch { return false } }

const kids = []
async function ensureServer() {
  if (!OWN) { if (!(await reachable())) throw new Error(`${BASE} is not reachable`); return }
  const env = { ...process.env, RESEND_API_KEY: '', RATE_LIMITS: 'off', API_PORT: '8799', PORT: '8799' }
  console.log('Starting a private copy of the site (email off)…')
  kids.push(spawn('node', ['server/index.js'], { env, stdio: 'ignore' }))
  kids.push(spawn('npx', ['vite', '--port', '5199', '--strictPort'], { env, stdio: 'ignore' }))
  for (let i = 0; i < 90; i++) {
    if (await reachable()) { await new Promise((r) => setTimeout(r, 1500)); return }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error('The site did not start')
}
const stopServers = () => kids.forEach((k) => k.kill())

// A small coloured picture of a chosen shape, as a data URL.
const MAKE_PHOTO = `(w, h, hue) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const g = c.getContext('2d'); const grad = g.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, 'hsl(' + hue + ',70%,55%)'); grad.addColorStop(1, 'hsl(' + ((hue + 80) % 360) + ',70%,35%)')
  g.fillStyle = grad; g.fillRect(0, 0, w, h)
  return { kind: 'image', type: 'image/jpeg', src: c.toDataURL('image/jpeg', 0.7), width: w, height: h }
}`

async function seedPosts(page) {
  const out = await page.evaluate(async (MAKE) => {
    const make = eval(MAKE)
    const stamp = Date.now()
    const signup = (extra) => fetch('/api/auth/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ name: 'Feed Check', email: `feed-check-${stamp}@example.test`, password: 'correct-horse-battery', birthDate: '2000-01-01', ...extra }),
    })
    let reg = await signup()
    let data = await reg.json().catch(() => ({}))
    // With email set up the first call only sends a code; in development the
    // code comes back as devCode, so a local run can finish the sign-up.
    if (data.needsCode) {
      if (!data.devCode) return { error: 'sign-up wants an emailed code (run this against localhost, not production)' }
      reg = await signup({ code: data.devCode })
    }
    if (!reg.ok) return { error: `sign-up failed (${reg.status})` }
    // A new member is sent to the welcome questions; finish them so Home opens.
    await fetch('/api/auth/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ onboarded: true, city: 'Lagos', country: 'NG' }) })
    const post = (body, media) => fetch('/api/posts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ body, audience: 'public', media }),
    }).then(async (r) => (r.ok ? null : `${r.status} ${await r.text()}`))
    const errs = (await Promise.all([
      post('feed-check: wide photo', [make(1200, 600, 200)]),
      post('feed-check: tall photo', [make(600, 1400, 20)]),
      post('feed-check: three photos', [make(900, 900, 120), make(600, 1300, 300), make(1400, 500, 60)]),
      post('feed-check: four photos', [make(800, 800, 10), make(800, 800, 90), make(500, 900, 180), make(900, 500, 260)]),
    ])).filter(Boolean)
    return errs.length ? { error: errs[0] } : {}
  }, MAKE_PHOTO)
  if (out.error) throw new Error(`Could not set up the test posts: ${out.error}`)
}

// Runs inside the page. Returns a list of problems.
function inspectFeed() {
  const problems = []
  const R = (el) => el.getBoundingClientRect()
  const posts = [...document.querySelectorAll('.feed-post')].filter((p) => p.offsetParent !== null)
  if (posts.length < 4) problems.push(`only ${posts.length} posts on the page, expected the test posts`)
  // Compare in page coordinates so scrolling doesn't matter.
  const abs = (el) => { const r = R(el); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right } }
  const boxes = posts.map((p) => ({ p, b: abs(p) }))
  boxes.sort((a, b) => a.b.top - b.b.top)
  for (let i = 1; i < boxes.length; i++) {
    const over = boxes[i - 1].b.bottom - boxes[i].b.top
    if (over > 1) problems.push(`two posts overlap by ${Math.round(over)}px`)
  }
  for (const { p, b } of boxes) {
    for (const mv of p.querySelectorAll('.media-view')) {
      const m = abs(mv)
      if (m.top < b.top - 1 || m.bottom > b.bottom + 1 || m.left < b.left - 1 || m.right > b.right + 1) problems.push('a post\'s photos spill outside the post')
      for (const other of boxes) {
        if (other.p === p) continue
        const ix = Math.min(m.bottom, other.b.bottom) - Math.max(m.top, other.b.top)
        if (ix > 1 && Math.min(m.right, other.b.right) - Math.max(m.left, other.b.left) > 1) problems.push('a post\'s photos sit on top of another post')
      }
    }
    for (const strip of p.querySelectorAll('.media-strip.many')) {
      const hs = [...strip.children].map((c) => Math.round(R(c).height))
      if (Math.max(...hs) - Math.min(...hs) > 2) problems.push(`slides in one post are different heights (${hs.join(', ')}px)`)
      if (getComputedStyle(strip).alignItems === 'stretch') problems.push('photo slides stretch to the tallest photo')
    }
  }
  return [...new Set(problems)]
}

// Runs inside the page: sideways rows that also scroll vertically.
function inspectRows() {
  const bad = []
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && (cs.overflowY === 'auto' || cs.overflowY === 'scroll' || cs.overflowY === 'visible')) {
      // overflow-x:auto forces overflow-y:auto when it was left visible
      // Only rows (short strips such as tabs and chips); tall panels such as a
      // sidebar are meant to scroll up and down.
      if (el.clientHeight < 160 && el.scrollWidth >= el.clientWidth && el.scrollHeight > el.clientHeight + 1) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`)
    }
  }
  return [...new Set(bad)]
}

async function scrollThrough(page) {
  const total = await page.evaluate(() => document.documentElement.scrollHeight)
  for (let y = 0; y < Math.min(total, 9000); y += 500) { await page.evaluate((v) => window.scrollTo(0, v), y); await new Promise((r) => setTimeout(r, 120)) }
  await new Promise((r) => setTimeout(r, 400))
}

async function check(browser, name, viewport, mobile) {
  console.log(`\n${name}`)
  const page = await browser.newPage()
  await page.setViewport({ ...viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 })
  if (mobile) await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
  await page.goto(`${BASE}/home`, { waitUntil: 'networkidle2' })
  try { await page.waitForSelector('.feed-post', { timeout: 20000 }) } catch {
    console.log('  page url:', page.url(), '| text:', (await page.evaluate(() => document.body.innerText)).slice(0, 300).replace(/\n/g, ' | '))
    throw new Error('no posts appeared on Home')
  }
  // Photos load as they scroll into view, so scroll first, then wait (at most
  // 8 seconds) for them, so sizes are final.
  await scrollThrough(page)
  await page.evaluate(() => Promise.race([
    Promise.all([...document.images].map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r })))),
    new Promise((r) => setTimeout(r, 8000)),
  ]))
  await scrollThrough(page)

  const problems = await page.evaluate(inspectFeed)
  problems.length ? problems.forEach((p) => fail(name, p)) : ok('no overlapping posts or photos, slides all one height')

  const rows = await page.evaluate(inspectRows)
  rows.length ? fail(name, `sideways rows that also scroll up and down: ${rows.join(', ')}`) : ok('sideways rows stay put vertically')

  if (mobile) {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    wide > 1 ? fail(name, `the page scrolls sideways by ${wide}px`) : ok('no sideways page scroll')
  } else {
    await page.evaluate(() => window.scrollTo(0, 0)); await new Promise((r) => setTimeout(r, 500))
    const top = await page.evaluate(() => {
      const rail = document.querySelector('.ads-rail'); const main = document.querySelector('.main')
      return { rail: rail ? rail.getBoundingClientRect().left : null, mainRight: main ? main.getBoundingClientRect().right : null, mainW: main ? main.getBoundingClientRect().width : 0 }
    })
    if (top.rail != null && top.mainRight > top.rail + 1) fail(name, 'the adverts sit on top of the feed')
    await page.evaluate(() => window.scrollTo(0, 600)); await new Promise((r) => setTimeout(r, 800))
    const after = await page.evaluate(() => ({ w: document.querySelector('.main')?.getBoundingClientRect().width || 0, hidden: document.body.classList.contains('ads-scrolled') }))
    if (top.rail != null && after.hidden && after.w <= top.mainW + 20) fail(name, 'the feed did not widen when the adverts slipped away')
    else ok('adverts clear of the feed, and the feed widens when they leave')
  }
  await page.close()
}

try {
  if (!CHROME) throw new Error('Chrome was not found. Install Google Chrome or set CHROME=/path/to/chrome')
  await ensureServer()
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-sandbox'] })
  try {
    // One throwaway account for both screen sizes (the browser keeps the sign-in).
    const setup = await browser.newPage()
    await setup.goto(`${BASE}/auth`, { waitUntil: 'domcontentloaded' })
    await seedPosts(setup)
    await setup.close()
    await check(browser, 'Phone (390 wide)', { width: 390, height: 844 }, true)
    await check(browser, 'Computer (1440 wide)', { width: 1440, height: 900 }, false)
  } finally { await browser.close() }
} catch (e) {
  console.error(`\nFeed check could not run: ${e.message}`)
  stopServers(); process.exit(1)
}
stopServers()
if (failures.length) { console.log(`\nFEED CHECK FAILED (${failures.length})`); process.exit(1) }
console.log('\nFeed check passed.')
