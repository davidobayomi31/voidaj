// ── Link previews (Nuel, Dec 17) ─────────────────────────────────────
// "I'd like to see how you made it to show up when someone shares like an
// event or community, circle and jobs to like chats or feed."
// One lookup, two uses:
//   - /api/link-preview?path=/event/ev-1 gives the app what it needs to show
//     a shared VOIDAJ link as a card in chats and posts;
//   - /api/og?path=… answers link-preview robots (WhatsApp, X, Facebook,
//     Slack, Telegram…) with Open Graph tags, since they don't run the app.
//     vercel.json sends only those robots there; people get the app.
import q, { getUserById } from './db.js'
import { privateSql, titlesFor } from './post-access.js'

const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }
const firstImage = (media) => { try { const m = JSON.parse(media || '[]').find((x) => x?.kind === 'image' || x?.poster); return m ? (m.kind === 'image' ? m.src : m.poster) : '' } catch { return '' } }
const usable = (src) => (typeof src === 'string' && !src.startsWith('data:') ? src : '')

export async function previewFor(path) {
  const url = new URL(String(path || '/'), 'https://voidaj.com')
  const p = url.pathname
  let m
  if ((m = /^\/event\/([\w-]{1,80})$/.exec(p))) {
    const e = await q.get('SELECT id, title, date, time, venue, description, cover, invite_only FROM events WHERE id = ? AND suspended_at IS NULL AND removed_at IS NULL AND NOT ' + privateSql('events'), m[1]).catch(() => null)
    if (!e || Number(e.invite_only)) return null
    return { kind: 'event', path: p, title: e.title, sub: [e.date, e.time, e.venue].filter(Boolean).join(' · '), text: clip(e.description, 160), image: usable(e.cover), cta: 'See event' }
  }
  if ((m = /^\/community\/([\w-]{1,80})$/.exec(p))) {
    const c = await q.get('SELECT id, name, tagline, description, city, cover FROM communities WHERE id = ? AND suspended_at IS NULL', m[1]).catch(() => null)
    if (!c) return null
    const n = await q.get('SELECT COUNT(*)::int AS n FROM memberships WHERE community_id = ?', c.id).catch(() => ({ n: 0 }))
    return { kind: 'community', path: p, title: c.name, sub: [c.city, `${n?.n || 0} members`].filter(Boolean).join(' · '), text: clip(c.tagline || c.description, 160), image: usable(c.cover), cta: 'Join community' }
  }
  if (p === '/jobs' && url.searchParams.get('job')) {
    const j = await q.get('SELECT id, title, category, area, city, budget, currency, description, kind FROM jobs WHERE id = ? AND status NOT IN (\'suspended\', \'cancelled\', \'closed\')', url.searchParams.get('job').slice(0, 80)).catch(() => null)
    if (!j) return null
    return { kind: j.kind === 'service' ? 'service' : 'job', path: `/jobs?job=${j.id}`, title: j.title, sub: [j.category, j.area || j.city, j.budget].filter(Boolean).join(' · '), text: clip(j.description, 160), image: '', cta: j.kind === 'service' ? 'See service' : 'See job' }
  }
  if ((m = /^\/(?:u\/([\w.]{1,40})|profile\/([\w-]{1,80}))$/.exec(p))) {
    const row = m[1] ? await q.get('SELECT * FROM users WHERE LOWER(handle) IN (LOWER(?), LOWER(?)) AND deleted_at IS NULL', m[1], '@' + m[1]).catch(() => null) : await getUserById(m[2])
    if (!row || row.deleted_at || row.suspended_at || row.profile_scope) return null
    return { kind: 'profile', path: p, title: row.name, sub: [row.handle ? (String(row.handle).startsWith('@') ? row.handle : '@' + row.handle) : '', row.city].filter(Boolean).join(' · '), text: clip(row.title || row.bio, 160), image: usable(row.photo), cta: 'See profile' }
  }
  if ((m = /^\/post\/([\w-]{1,80})$/.exec(p))) {
    // A preview is what anyone with the link gets, so never a private
    // community's post, nor its words in the title of a loom of it.
    const post = await q.get(`SELECT id, title, body, media, author_id, audience, loom_of FROM posts WHERE id = ? AND COALESCE(hidden, 0) = 0 AND COALESCE(audience, 'public') IN ('public', 'city') AND NOT ${privateSql()}`, m[1]).catch(() => null)
    if (!post) return null
    const who = await getUserById(post.author_id)
    if (who?.profile_scope) return null
    const title = (await titlesFor([post.loom_of], ''))(post.title, post.loom_of)
    return { kind: 'post', path: p, title: clip(title || post.body, 90) || 'A post on VOIDAJ', sub: who ? `by ${who.name}` : '', text: clip(title ? post.body : '', 160), image: usable(firstImage(post.media)), cta: 'See post' }
  }
  return null
}

const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export function previewRoutes(app) {
  app.get('/api/link-preview', async (req, res) => {
    const preview = await previewFor(req.query.path).catch(() => null)
    res.set('Cache-Control', 'public, max-age=300, s-maxage=600')
    res.json({ preview })
  })

  // vercel.json sends link-preview robots asking for a page (/event/…,
  // /community/…, /u/…, /profile/…, /post/…, /jobs?job=…) to the API with
  // the page's own address, and /api/og?path=… does the same by hand.
  const og = async (req, res) => {
    const own = !req.path.startsWith('/api/')
    let path = own ? req.originalUrl : String(req.query.path || '/')
    path = path.slice(0, 300)
    const p = await previewFor(path).catch(() => null)
    const origin = 'https://voidaj.com'
    const title = p ? `${p.title} · VOIDAJ` : 'VOIDAJ — People, Communities & Opportunities'
    const desc = p ? [p.sub, p.text].filter(Boolean).join(' — ') : 'VOIDAJ connects people, communities and opportunities near you.'
    const image = p?.image ? (p.image.startsWith('http') ? p.image : origin + p.image) : `${origin}/voidaj-icon-512.png`
    const url = origin + (p?.path || (path.startsWith('/') ? path : '/'))
    res.set('Cache-Control', 'public, max-age=600, s-maxage=3600')
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:site_name" content="VOIDAJ">
<meta property="og:type" content="${p?.kind === 'profile' ? 'profile' : 'website'}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="${p?.image ? 'summary_large_image' : 'summary'}">
<meta name="twitter:site" content="@voidaj_connect">
<link rel="canonical" href="${esc(url)}">
</head><body><a href="${esc(url)}">${esc(title)}</a></body></html>`)
  }
  // Only robots get the bare page; people (when this server also serves
  // the site) go on to the app.
  const BOT = /whatsapp|facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|telegrambot|discordbot|pinterest|skypeuripreview|redditbot|embedly|iframely/i
  const botOnly = (req, res, next) => (BOT.test(String(req.headers['user-agent'] || '')) ? og(req, res) : next())
  app.get('/api/og', og)
  app.get(/^\/(event|community|u|profile|post)\/[^/]+$/, botOnly)
  app.get('/jobs', (req, res, next) => (req.query.job ? botOnly(req, res, next) : next()))
}
