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
    // Nuel's list, Dec 31. Only pages that work are switched on; the rest
    // wait, hidden, until there is something behind them.
    { id: 'company', title: 'Company', on: true, links: [link('About VOIDAJ', '/about'), later('Our Vision'), link('Contact Us', '/about#contact'), link('Official Updates', '/about#follow'), later('Careers'), later('Partnerships'), later('Press & Media')] },
    { id: 'discover', title: 'Discover', on: true, links: [link('Explore', '/explore'), link('Map', '/map'), link('Communities', '/communities'), link('Events', '/events'), link('Jobs & Services', '/jobs'), link('Businesses & Skills', '/businesses')] },
    { id: 'support', title: 'Help & Support', on: true, links: [link('Help Centre', '/about#help'), link('Getting Started', '/guide'), link('Account Recovery', '/auth?mode=forgot', 'visitors'), link('Contact Support', `mailto:${CONTACT_EMAIL}`), link('Report a Problem', '/settings/help', 'members'), later('System Status')] },
    { id: 'safety', title: 'Trust & Safety', on: true, links: [link('Community Guidelines', '/terms#charter'), link('Verification & VOIDAJ ID', '/terms#verification'), later('Safety & Fraud Prevention'), link('Reports & Appeals', '/terms#enforcement'), link('Accessibility', '/accessibility')] },
    { id: 'legal', title: 'Legal', on: true, links: [link('Terms of Service', '/terms'), link('Privacy Policy', '/privacy'), link('Cookie Policy', '/privacy#cookies'), later('Cookie Preferences'), link('Data & Privacy Rights', '/privacy#rights'), later('Refund & Cancellation Policy')] },
    { id: 'access', title: 'Access & Payments', on: true, links: [link('Join or Sign In', '/auth', 'visitors'), link('Pro & Prime', '/settings/plan', 'members'), link('Individual Purchases', '/settings/plan', 'members'), link('Promotions & Advertising', '/adverts', 'members'), link('Event Ticketing', '/tickets', 'members'), link('Payment Safety', '/terms#payments')] },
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
