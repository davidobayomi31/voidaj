// The footer founders can change (Nuel, Dec 27, 7:59 PM).
import { afterAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { app, signUp } from './helpers.js'
import q from '../server/db.js'
import { FOOTER, FOOTER_PAGES, cleanFooter, footerAddress } from '../src/footer.js'
import { readFileSync } from 'node:fs'

const founder = async () => { const p = await signUp(); await q.run('UPDATE users SET is_admin = 1, is_founder = 1 WHERE id = ?', p.user.id); return p }
const labels = (f) => f.sections.flatMap((s) => s.links.map((l) => l.label))
afterAll(() => q.run("DELETE FROM site_settings WHERE id = 'footer'"))

describe('footer', () => {
  it('starts with six sections, and hides what has nowhere to go or isn’t for you', async () => {
    const out = (await request(app).get('/api/footer')).body
    expect(out.sections.map((s) => s.title)).toEqual(['Company', 'Discover', 'Help & Support', 'Trust & Safety', 'Legal', 'Access & Payments'])
    expect(labels(out)).toContain('Join or Sign In')
    for (const no of ['System Status', 'Careers', 'Our Vision', 'Cookie Preferences', 'Event Ticketing']) expect(labels(out)).not.toContain(no)
    expect(out.text).toMatchObject({ cac: '', trademark: '' }) // never made up
    const mine = (await (await signUp()).agent.get('/api/footer')).body
    expect(labels(mine)).toContain('Event Ticketing')
    expect(labels(mine)).not.toContain('Join or Sign In')
  })

  it('founders change it, anyone else can’t, and it can be put back', async () => {
    const [boss, staff] = [await founder(), await signUp()]
    await q.run('UPDATE users SET is_admin = 1 WHERE id = ?', staff.user.id)
    const put = (who, body) => who.agent.put('/api/admin/footer').send(body)
    const { footer } = (await boss.agent.get('/api/admin/footer')).body
    expect((await put(staff, { footer })).status).toBe(403)
    const [company, ...rest] = footer.sections
    const next = { ...footer, text: { ...footer.text, cac: ' 1234567 ' }, sections: [...rest.map((s) => (s.id === 'legal' ? { ...s, on: false } : s)), { ...company, title: 'Our company' }, { title: 'New', on: true, links: [{ label: 'Blog', to: 'https://example.com/blog', on: true, who: 'nobody' }] }] }
    expect((await put(boss, { footer: next })).status).toBe(200)
    const out = (await request(app).get('/api/footer')).body
    expect(out.sections.map((s) => s.title)).toEqual(['Discover', 'Help & Support', 'Trust & Safety', 'Access & Payments', 'Our company', 'New'])
    expect(out.text.cac).toBe('1234567')
    expect(out.sections.at(-1).links[0]).toMatchObject({ to: 'https://example.com/blog', who: 'all' })
    await put(boss, { reset: true })
    expect((await request(app).get('/api/footer')).body.sections[0].title).toBe('Company')
  })

  it('refuses links that wouldn’t work or aren’t safe', () => {
    for (const bad of ['javascript:alert(1)', 'http://example.com', '//evil.example', '/nowhere', 'about', 'https://user@example.com', '/about"onclick']) expect(footerAddress(bad), bad).toBe(null)
    for (const good of ['/about#help', '/settings/plan', 'https://x.com/voidaj_connect', 'mailto:hello@voidaj.com']) expect(footerAddress(good), good).toBe(good)
    const one = (l) => cleanFooter({ ...FOOTER, sections: [{ title: 'A', on: true, links: [l] }] })
    expect(() => one({ label: 'Status', to: '', on: true })).toThrow('add where it goes')
    expect(() => one({ label: '', to: '/about', on: true })).toThrow('give each link a name')
    expect(one({ label: 'Status', to: '', on: false }).sections[0].links[0].on).toBe(false)
    expect(cleanFooter(FOOTER)).toEqual(FOOTER)
  })

  it('only knows pages that exist', () => {
    const src = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
    const pages = new Set([...src.matchAll(/<Route path="\/([a-z]+)/g)].map((m) => m[1]))
    expect(FOOTER_PAGES.filter((p) => !pages.has(p))).toEqual([])
  })
})
