// The QA robot (David, Dec 28: "the bot would do the actual click on buttons
// as well as checking for layout bugs and feed bugs"). It opens a page the
// way a person does, presses every button, tab, switch and menu on it once,
// and after each press checks that nothing broke. Pop-ups that open have
// their own buttons pressed too.
//
// It writes, joins, deletes and switches things off as it goes, so it only
// ever runs against a throwaway site on this machine.
import pg from 'pg'
import fs from 'fs'
import { expect, quickAccount, unique } from '../helpers.js'
import { overflowProblems, overlapProblems, squeezedProblems } from '../../scripts/layout-check.mjs'

const url = process.env.DATABASE_URL || ''
export const local = !process.env.E2E_BASE_URL && /@(127\.0\.0\.1|localhost)[:/]/.test(url)
export const sql = async (text, args) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await c.query(text, args) } finally { await c.end() } }

// People's own words are the hard part of a layout: long, unbroken, in other
// scripts, or a sentence where a number was expected.
export const HARD = {
  name: 'Oluwaseunfunmilayo Adebayo-Williamson',
  title: 'Promotions and Event Coordination for photographerandvideographerforwedding',
  price: 'Event coordinaton - 100,000 (negotiable)',
  text: 'Looking for someone reliable 🎉🎉 https://example.com/a/very/long/link/that/never/ends/abcdefghijklmnopqrstuvwxyz0123456789 مرحبا بالعالم 你好世界',
}
const ok = async (r, what) => { expect(r.ok(), `${what}: ${r.status()} ${(await r.text()).slice(0, 200)}`).toBeTruthy(); return r.json() }

// A small busy site: two people who know each other and one of everything.
export async function world(page, browser, info) {
  const me = await quickAccount(page, { name: HARD.name })
  const ctx = await browser.newContext(info.project.use)
  const them = await ctx.newPage()
  const friend = await quickAccount(them, { name: `Ada ${unique()}` })
  const id = async (p) => (await (await p.request.get('/api/auth/me')).json()).user.id
  const [myId, theirId] = [await id(page), await id(them)]
  const a = page.request, b = them.request
  const tag = unique()
  const community = (await ok(await a.post('/api/communities', { data: { name: `Lagos Wedding Photographers ${tag}`, tagline: HARD.text.slice(0, 110), description: HARD.text } }), 'community')).community
  const business = (await ok(await a.post('/api/businesses', { data: { name: `Mama Oluwaseunfunmilayo Foods ${tag}`, category: 'food', description: HARD.text } }), 'business')).business
  await ok(await a.post(`/api/businesses/${business.id}/listings`, { data: { title: HARD.title, kind: 'product', price: '1250000000', description: HARD.text } }), 'listing')
  const event = (await ok(await a.post('/api/events', { data: { title: `${HARD.title.slice(0, 80)} ${tag}`, date: '2035-06-01', time: '18:00', place: 'Tafawa Balewa Square, Lagos Island', description: HARD.text } }), 'event')).event
  const job = (await ok(await a.post('/api/jobs', { data: { title: `${HARD.title} ${tag}`, category: 'painting', budget: HARD.price, description: HARD.text } }), 'job')).job
  const theirJob = (await ok(await b.post('/api/jobs', { data: { title: `Paint a fence ${tag}`, category: 'painting', budget: HARD.price } }), 'their job')).job
  await ok(await b.post('/api/services', { data: { title: `Weekend painting ${tag}`, category: 'painting', price: HARD.price } }), 'service')
  const post = (await ok(await a.post('/api/posts', { data: { audience: 'public', body: `${HARD.text} ${tag}` } }), 'post')).post
  await ok(await a.post('/api/posts', { data: { audience: 'public', body: `Where should we eat ${tag}?`, poll: ['Yaba', HARD.title] } }), 'poll')
  await ok(await b.post('/api/posts', { data: { audience: 'public', title: HARD.title, body: `From a friend ${tag}` } }), 'their post')
  await ok(await b.post(`/api/posts/${post.id}/comments`, { data: { body: HARD.text } }), 'take')
  await ok(await b.post(`/api/communities/${community.id}/join`), 'join')
  await ok(await b.post(`/api/messages/${myId}`, { data: { body: HARD.text } }), 'message')
  await b.post(`/api/events/${event.id}/rsvp`, { data: { going: true } })
  await b.post(`/api/jobs/${job.id}/offer`, { data: { amount: '90,000', offer: '90,000', note: HARD.text } })
  await ctx.close()
  return { me, friend, myId, theirId, community, business, event, job, theirJob, post, tag }
}

// Things wrong with what's on screen now.
export async function screenProblems(page) {
  const out = []
  if (await page.getByText('This page didn’t load.').count()) out.push('the page didn’t load')
  if ((await page.evaluate(() => document.getElementById('root')?.innerText.trim().length || 0)) < 5) out.push('the page is blank')
  // Words that only show when something in the code went wrong.
  const raw = await page.evaluate(() => (document.body.innerText.match(/\[object Object\]|\bundefined\b|\bNaN\b|Invalid Date|\bnull null\b/g) || []))
  // (The founder's list of names nobody may take has "undefined" on it.)
  for (const w of new Set(raw)) if (!/usernames/.test(page.url())) out.push(`“${w}” is written on the page (${await page.evaluate((x) => { const t = document.body.innerText; const i = t.indexOf(x); return t.slice(Math.max(0, i - 40), i + 30).replace(/\s+/g, ' ') }, w)})`)
  return [...out, ...await page.evaluate(overflowProblems), ...await page.evaluate(overlapProblems, {}), ...await page.evaluate(squeezedProblems)]
}
// Waits until the site has finished: nothing being fetched (its own code
// included: pages load theirs when first opened) and the page has stopped
// changing. Starting early would mean pressing half a page and calling it
// fine. ("networkidle" costs half a second more each time, and the robot
// settles thousands of times.)
export async function settle(page, still = 160) {
  if (!page.qaAir) {
    page.qaAir = new Set()
    page.on('request', (r) => { if (!['eventsource', 'image', 'media', 'font', 'websocket'].includes(r.resourceType())) page.qaAir.add(r) })
    for (const e of ['requestfinished', 'requestfailed']) page.on(e, (r) => page.qaAir.delete(r))
  }
  await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {})
  let quiet = 0; let last = ''
  for (let t = 0; t < 4000 && quiet < still; t += 40) {
    await page.waitForTimeout(40)
    const now = await page.evaluate(() => `${location.href} ${document.querySelectorAll('button, a, input').length} ${document.querySelectorAll('.skeleton, .loadscreen, [aria-busy="true"]').length} ${document.getElementById('root')?.innerText.length}`).catch(() => 'moving')
    quiet = page.qaAir.size || now !== last || now === 'moving' || / [1-9]\d* \d+$/.test(now) ? 0 : quiet + 40
    last = now
  }
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) { try { a.finish() } catch { /* already gone */ } }
  }).catch(() => {})
}

// Runs in the page. Every kind of control once: a list of twenty posts has
// twenty Spark buttons, and one press tells us about all of them. `mark`
// finds the same one again after a reload.
function controls({ mark, frame, popup }) {
  const POP = '.modal-backdrop, .me-sheet-backdrop, [role="dialog"], [role="menu"], [role="alertdialog"], .vcam'
  const root = popup ? [...document.querySelectorAll(POP)].filter((e) => e.getBoundingClientRect().width).at(-1) : document.body
  if (!root) return []
  const found = new Map()
  for (const el of root.querySelectorAll('button, [role="button"], [role="tab"], [role="radio"], [role="menuitem"], summary, label:has(> input[type="checkbox"]), label:has(> input[type="radio"])')) {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.pointerEvents === 'none' || el.closest('[aria-hidden="true"], .auth-trap, .maplibregl-map')) continue
    if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.querySelector('input:disabled')) continue
    if (!frame && !popup && el.closest('.topbar, .sidenav, .mobile-nav, .footer, header.app-header, .assistant-fab')) continue
    const words = (el.getAttribute('aria-label') || el.innerText || el.title || el.querySelector('input')?.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()
    const box = el.closest('section, form, article, li, [role="tablist"], [role="radiogroup"], .card')
    const kind = `${el.tagName}|${el.getAttribute('role') || ''}|${[...el.classList].filter((c) => !/^(on|active|open|selected|busy)$/.test(c)).join('.')}|${box ? [...box.classList].slice(0, 2).join('.') : ''}`
    // Same shape and the same words, numbers aside.
    const key = `${kind}|${words.replace(/[\d,.]+/g, '#').slice(0, 40)}`
    if (found.has(key)) continue
    const on = ['aria-selected', 'aria-checked', 'aria-pressed'].some((a) => el.getAttribute(a) === 'true') || el.getAttribute('aria-current') || el.querySelector('input[type="radio"]:checked')
    found.set(key, { key, words: words.slice(0, 60) || `(no name) ${el.className}`.slice(0, 60), named: !!words, on: !!on })
    if (key === mark) { document.querySelectorAll('[data-qa]').forEach((x) => x.removeAttribute('data-qa')); el.setAttribute('data-qa', '1') }
  }
  // Of a long list of the same shape (people, chips), the first three.
  const count = {}
  return [...found.values()].filter((c) => { const k = c.key.split('|').slice(0, 4).join('|'); count[k] = (count[k] || 0) + 1; return count[k] <= 8 })
}
const POPUP = '.modal-backdrop, .me-sheet-backdrop, [role="dialog"], [role="menu"], [role="alertdialog"], .vcam'
const openPopups = (page) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.getBoundingClientRect().width).length, POPUP)

export class Robot {
  constructor(page) {
    this.page = page; this.bugs = new Map(); this.notes = new Map(); this.pressed = 0; this.links = new Set(); this.now = ''; this.took = { open: 0, press: 0, look: 0 }
    page.on('pageerror', (e) => this.bug(`error in the page: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error' && /Warning:|React|Uncaught/.test(m.text())) this.bug(`the browser logged: ${m.text().slice(0, 200)}`) })
    page.on('response', (r) => {
      const u = new URL(r.url())
      if (!u.pathname.startsWith('/api/')) return
      if (r.status() >= 500 && r.status() !== 503) this.bug(`${r.request().method()} ${u.pathname.replace(/[-_][0-9a-f-]{8,}/g, '-…')} answered ${r.status()}`)
      else if (r.status() === 404) this.note(`${r.request().method()} ${u.pathname.replace(/[-_][0-9a-f-]{8,}/g, '-…')} answered 404`)
    })
    page.on('filechooser', () => {}) // a photo button: the chooser opening is the right answer
    page.on('dialog', (d) => { this.note(`a plain browser box: ${d.message().slice(0, 80)}`); d.dismiss().catch(() => {}) })
  }
  bug(what) { if (!this.bugs.has(what)) this.bugs.set(what, this.now) }
  note(what) { if (!this.notes.has(what)) this.notes.set(what, this.now) }
  async look() {
    const t = Date.now()
    let found = await screenProblems(this.page)
    // Seen twice, half a second apart: something still sliding into place
    // isn't a bug.
    if (found.length) {
      await this.page.waitForTimeout(500)
      const plain = (p) => p.replace(/\d+/g, '#')
      const again = (await screenProblems(this.page)).map((p) => [plain(p), p])
      const px = (p) => p.match(/by (\d+)px/)?.[1]
      found = found.filter((p) => again.some(([k, q]) => k === plain(p) && px(p) === px(q)))
    }
    for (const p of found) this.bug(p)
    this.took.look += Date.now() - t
  }
  async open(path) { const t = Date.now(); this.page.qaAir?.clear(); await this.page.goto(path); await settle(this.page, 320); this.took.open += Date.now() - t }
  async list(o) { return this.page.evaluate(controls, { mark: null, frame: false, popup: false, ...o }) }

  // Presses one control and says whether anything at all happened.
  async press(c, o = {}) {
    const { page } = this
    await page.evaluate(controls, { mark: c.key, frame: !!o.frame, popup: !!o.popup })
    const at = page.locator('[data-qa]')
    if (!(await at.count())) return false
    await page.evaluate(() => { window.__qa = 0; window.__qc = [...document.querySelectorAll('input')].map((i) => `${i.checked}${i.value}`).join(); window.__qo?.disconnect(); window.__qo = new MutationObserver((m) => { window.__qa += m.length }); window.__qo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }) })
    const began = Date.now(); const was = page.url(); const y = await page.evaluate(() => window.scrollY)
    let sent = 0; let chooser = 0
    const onReq = (r) => { if (r.url().includes('/api/')) sent++ }
    const onFile = () => { chooser++ }
    const onPop = (p) => { chooser++; p.close().catch(() => {}) }
    page.on('request', onReq); page.on('filechooser', onFile); page.on('popup', onPop)
    page.on('download', onFile); page.on('dialog', onFile)
    // A second, longer try before calling it a bug: GitHub's iPhone machines
    // sometimes stall for longer than the first one waits. A button nobody can
    // press fails both.
    let failed = await at.click({ timeout: 8000 }).then(() => null, (x) => x)
    if (failed && !/intercepts pointer events/.test(failed.message)) {
      await page.evaluate(controls, { mark: c.key, frame: !!o.frame, popup: !!o.popup })
      if (await at.count()) failed = await at.click({ timeout: 20_000 }).then(() => null, (x) => x)
      else { this.note(`“${c.words}” was replaced before it could be pressed`); failed = null }
    }
    if (failed) {
      const e = failed
      const by = e.message.match(/<([^>]{0,120})>.*intercepts pointer events/)
      this.bug(by ? `“${c.words}” can’t be pressed: <${by[1]}> is on top of it` : `“${c.words}” can’t be pressed: ${e.message.split('\n').filter((l) => /Timeout|- (element|waiting|locator)/.test(l)).slice(-4).join(' ').replace(/\s+/g, ' ').slice(0, 300)}`)
    }
    await settle(page)
    page.off('request', onReq); page.off('filechooser', onFile); page.off('popup', onPop)
    page.off('download', onFile); page.off('dialog', onFile)
    this.pressed++; this.took.press += Date.now() - began
    const did = await page.evaluate((y0) => window.__qa === undefined || window.__qa > 0 || window.__qc !== [...document.querySelectorAll('input')].map((i) => `${i.checked}${i.value}`).join() || Math.abs(window.scrollY - y0) > 2, y).catch(() => true)
    if (!did && !sent && !chooser && page.url() === was && !c.on) this.note(`“${c.words}” does nothing when pressed`)
    return true
  }
  // Every control on one page, and in every pop-up it opens.
  async page_(path, { frame = false, most = 60 } = {}) {
    const { page } = this
    this.now = path
    await this.open(path)
    // An address that only leads to Home is pressed there, once.
    if (new URL(page.url()).pathname === '/home' && !/^\/(home|$)/.test(path)) { this.note('leads to Home'); return }
    await this.look()
    for (const h of await page.evaluate(() => [...document.querySelectorAll('a[href^="/"]:not([download]):not([href^="/api/"])')].map((a) => a.getAttribute('href')))) this.links.add(h)
    // Opened on a pop-up (a job, say): what's in it is what can be pressed.
    const popup = !!(await openPopups(page))
    const all = (await this.list({ frame, popup })).slice(0, most)
    if (!all.length) this.note('no buttons found on this page')
    for (const c of all) if (!c.named) this.note(`a button with no name: ${c.words}`)
    const start = page.url()
    for (const c of all) {
      this.now = `${path} → ${c.words}`
      if (page.url() !== start || this.dirty) { await this.open(path); this.dirty = false }
      if (/\/auth/.test(page.url()) && !/\/auth/.test(path)) { this.bug('signed out'); return }
      const before = await openPopups(page)
      if (!(await this.press(c, { frame, popup }))) continue
      this.dirty = true
      await this.look()
      if ((await openPopups(page)) <= before) continue
      // Inside the pop-up. Where it asks "are you sure?", only the way out:
      // saying yes would delete what the next pages need.
      const sure = await page.locator('[role="alertdialog"]').count()
      const here = page.url()
      const inner = (await this.list({ popup: true })).filter((x) => !sure || /cancel|keep|not now|close|back/i.test(x.words)).slice(0, 14)
      let fresh = false
      for (const x of inner) {
        this.now = `${path} → ${c.words} → ${x.words}`
        // Open it again only if the last press closed it or went elsewhere.
        if (!fresh || page.url() !== here || (await openPopups(page)) <= before || !(await this.list({ popup: true })).some((y) => y.key === x.key)) {
          await this.open(path)
          if (!(await this.press(c, { frame, popup }))) break
          fresh = true
        }
        if (!(await this.press(x, { popup: true }))) continue
        await this.look()
      }
    }
  }
  async collect(path) {
    this.now = path
    await this.open(path)
    for (const h of await this.page.evaluate(() => [...document.querySelectorAll('a[href^="/"]:not([download]):not([href^="/api/"])')].map((a) => a.getAttribute('href')))) this.links.add(h)
  }
  // Every page linked from the pages above, one of each kind.
  async follow(most = 60) {
    const kinds = new Map()
    for (const h of this.links) { const k = h.replace(/[?#].*$/, '').replace(/\/(event|community|post|business|profile|u|v|tag|voices)\/[^/]+/, '/$1/…'); if (!kinds.has(k)) kinds.set(k, h) }
    for (const [k, h] of [...kinds].slice(0, most)) {
      this.now = `link to ${h}`
      await this.open(h)
      if (new URL(this.page.url()).pathname === '/home' && !['/', '/home'].includes(k)) this.bug('the link goes nowhere: it lands on Home')
      await this.look()
    }
  }
  done(name, info) {
    const out = { name, screen: info.project.name, pressed: this.pressed, bugs: [...this.bugs].map(([what, where]) => ({ what, where })), notes: [...this.notes].map(([what, where]) => ({ what, where })) }
    info.qaWritten = true
    write(info, out)
    console.log(`[qa] ${name}: ${out.pressed} presses, ${out.bugs.length} bugs, ${out.notes.length} notes, seconds ${JSON.stringify(Object.fromEntries(Object.entries(this.took).map(([k, v]) => [k, Math.round(v / 1000)])))}`)
    expect(out.bugs.map((b) => `${b.where}: ${b.what}`), `${out.pressed} presses`).toEqual([])
  }
}

// One file per test, named after the test so the second try finds the first
// one's. What broke only the first time isn't a failure, but it's written
// down: a bug that comes and goes used to vanish from the report.
function write(info, out) {
  fs.mkdirSync('qa-results', { recursive: true })
  const file = `qa-results/${info.project.name}-${info.titlePath.slice(1).join(' ').replace(/\W+/g, '-').slice(0, 150)}.json`
  if (info.retry && fs.existsSync(file)) {
    const first = JSON.parse(fs.readFileSync(file, 'utf8')).bugs
    for (const b of first) if (!out.bugs.some((x) => x.what === b.what)) out.notes.push({ what: `only on the first try: ${b.what}`, where: b.where })
  }
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
}
// For afterEach: a test that stopped before the robot could write anything
// (it timed out, or it's one of the typing tests) still goes in the report.
export function record(info) {
  if (info.qaWritten || info.status === 'skipped') return
  const plain = (t) => String(t || '').replace(/\x1b\[[0-9;]*m/g, '')
  const wrong = info.status === info.expectedStatus ? [] : (info.errors.length ? info.errors : [{ message: `stopped: ${info.status}` }])
  const bugs = wrong.map((e) => ({ what: plain(e.message).split('\n').filter((l) => l.trim()).slice(0, 4).join(' ').slice(0, 220), where: info.title }))
  write(info, { name: info.title, screen: info.project.name, pressed: 0, bugs, notes: info.qaNotes || [] })
}
// A bug already found and waiting for its fix: it stays in every report, but
// doesn't turn every pull request red. Once it's fixed the note goes away;
// then take `knownBug` off so it can't come back quietly.
export async function knownBug(info, what, check) {
  try { await check() } catch (e) {
    if (!/expect\(/.test(e.message)) throw e // the test broke, not the thing it checks
    info.qaNotes ||= []
    info.qaNotes.push({ what: `known bug: ${what}`, where: info.title })
  }
}
