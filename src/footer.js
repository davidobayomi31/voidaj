// ── What's in the footer ─────────────────────────────────────────────
// Nuel, Dec 27, 7:59 PM. This is what it starts with; founders change it in
// Admin → Dashboard Settings → Footer (server/footer.js), with no code change.
// Shared by the site and the server, which checks what a founder typed.
import { CONTACT_EMAIL } from './contact.js'
import { SOCIAL } from './social.js'

// Pages a link may go to: the first part of the address. A link to anything
// else would quietly land on Home, so it's refused.
export const FOOTER_PAGES = ['home', 'about', 'accessibility', 'terms', 'privacy', 'guide', 'explore', 'map', 'communities', 'events', 'jobs', 'services', 'businesses', 'tickets', 'adverts', 'suggestions', 'badges', 'invite', 'settings', 'saved', 'notifications', 'auth', 'event', 'community', 'business', 'post', 'tag', 'u', 'add']
export const WHO = ['all', 'members', 'visitors']

const link = (label, to, who = 'all') => ({ label, to, who, on: true })
// Planned, with nowhere to go yet: only founders see it.
const later = (label) => ({ label, to: '', who: 'all', on: false })
export const FOOTER = {
  text: {
    tagline: 'Connect. Discover. Grow.',
    about: 'A community network for the people, communities and opportunities around you.',
    motto: 'We create possibilities, not promises.',
    // Left out until someone gives us the real ones.
    cac: '',
    trademark: '',
  },
  social: [...SOCIAL.map((s) => ({ label: s.label, url: s.url, on: true })), ...(SOCIAL.some((s) => s.id === 'facebook') ? [] : [{ label: 'Facebook', url: '', on: false }])],
  sections: [
    { id: 'company', title: 'Company', on: true, links: [link('About VOIDAJ', '/about'), link('Follow us', '/about#follow'), link('Advertise with us', '/adverts', 'members'), later('Careers'), later('Press')] },
    { id: 'discover', title: 'Discover', on: true, links: [link('Explore', '/explore'), link('Map', '/map'), link('Communities', '/communities'), link('Events', '/events'), link('Jobs', '/jobs'), link('Services', '/services'), link('Businesses', '/businesses')] },
    { id: 'support', title: 'Support', on: true, links: [link('Help', '/about#help'), link('How to do things', '/guide'), link('Feedback and reports', '/settings/help', 'members'), link('Email support', `mailto:${CONTACT_EMAIL}`), later('System status')] },
    { id: 'safety', title: 'Trust & Safety', on: true, links: [link('Community Guidelines', '/terms#charter'), link('Verification', '/terms#verification'), link('Reports and enforcement', '/terms#enforcement'), link('Accessibility', '/accessibility')] },
    { id: 'legal', title: 'Legal', on: true, links: [link('Terms', '/terms'), link('Privacy', '/privacy'), link('Cookies', '/privacy#cookies'), link('Your data', '/settings/data', 'members')] },
    { id: 'access', title: 'Access & Payments', on: true, links: [link('Join or sign in', '/auth', 'visitors'), link('Payments between people', '/terms#payments'), link('Plans and extras', '/settings/plan', 'members'), link('Getting paid', '/settings/payments', 'members'), link('My tickets', '/tickets', 'members'), link('Country and language', '/settings/preferences', 'members')] },
  ],
}

// Where a link goes, tidied, or null if it can't be used.
export function footerAddress(raw) {
  const to = String(raw || '').trim()
  if (/^mailto:[^\s@?]+@[^\s@?]+\.[a-z]{2,}$/i.test(to)) return to
  if (/^\/[a-z]/i.test(to)) return /^[\w\-/#?=&.%@]+$/.test(to) && FOOTER_PAGES.includes(to.slice(1).split(/[/?#]/)[0]) ? to : null
  try { const u = new URL(to); return u.protocol === 'https:' && u.hostname.includes('.') && !u.username ? u.href : null } catch { return null }
}

// Checks what a founder typed. Throws with a message to show.
export function cleanFooter(input) {
  const text = (v, most) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, most)
  const list = (v, most, what) => { const a = Array.isArray(v) ? v : []; if (a.length > most) throw new Error(`${most} ${what} is the most.`); return a }
  const address = (raw, on, label) => {
    const to = footerAddress(raw)
    if (to) return to
    if (String(raw || '').trim()) throw new Error(`${label}: use a VOIDAJ page like /about, a full https:// address, or mailto: and an email.`)
    if (on) throw new Error(`${label}: add where it goes before you show it.`)
    return ''
  }
  const ids = new Set()
  return {
    text: Object.fromEntries([['tagline', 80], ['about', 240], ['motto', 120], ['cac', 40], ['trademark', 300]].map(([k, n]) => [k, text(input?.text?.[k], n)])),
    social: list(input?.social, 10, 'accounts').map((s) => {
      const label = text(s?.label, 30)
      if (!label) throw new Error('Give each account a name.')
      const url = address(s.url, !!s.on, label)
      if (url && !url.startsWith('https:')) throw new Error(`${label}: use the account’s full https:// address.`)
      return { label, url, on: !!s.on }
    }),
    sections: list(input?.sections, 10, 'sections').map((s, i) => {
      const title = text(s?.title, 40)
      if (!title) throw new Error('Give each section a title.')
      let id = text(s.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '') || `section-${i}`
      while (ids.has(id)) id += '-2'
      ids.add(id)
      return { id, title, on: !!s.on, links: list(s.links, 20, 'links in a section').map((l) => {
        const label = text(l?.label, 40)
        if (!label) throw new Error(`${title}: give each link a name.`)
        return { label, to: address(l.to, !!l.on, label), who: WHO.includes(l.who) ? l.who : 'all', on: !!l.on }
      }) }
    }),
  }
}
// Only what this person should see: sections and links that are on.
export function footerFor(f, signedIn) {
  const mine = (l) => l.on && l.to && (l.who === 'all' || l.who === (signedIn ? 'members' : 'visitors'))
  return { ...f, social: f.social.filter((s) => s.on && s.url), sections: f.sections.filter((s) => s.on).map((s) => ({ ...s, links: s.links.filter(mine) })).filter((s) => s.links.length) }
}
