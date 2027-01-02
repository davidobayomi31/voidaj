// Explore — one search across everything on VOIDAJ: people, places,
// communities, events, jobs and posts. Before you search it looks like
// Nuel's mockup: Trending Now, Suggested for You and Popular Posts as
// photo cards. Each search result uses the card its own section uses.
import { postInCity, samePlace } from '../nearPlace.js'
import { findCity } from '../places.js'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { USERS, EVENTS } from '../data/seed.js'
import { useCommunities } from '../communities.js'
import * as api from '../api.js'
import { useApp } from '../state.jsx'
import { Icon, IconTile } from '../components/Icons.jsx'
import { CommunityCard, PersonCard, EventCard, SectionHead } from '../components/bits.jsx'
import { tagLabel } from '../ai.js'
import { FeedPost } from '../components/Feed.jsx'
import { CITIES } from '../components/NigeriaMap.jsx'
import { JobCard } from './Jobs.jsx'
import { BusinessCard } from '../components/BusinessBits.jsx'
import { SearchFilters } from '../components/SearchFilters.jsx'
import { filterResults, inUse, readFilters } from '../searchFilters.js'
import PageTip from '../components/PageTip.jsx'
import { AskHere } from '../components/Asks.jsx'
import { Slider } from '../components/Slider.jsx'

const KINDS = [
  { id: 'all', label: 'All' },
  // Nuel's categories (Dec 8): People, Businesses, Events, Jobs & Services, Communities.
  { id: 'people', label: 'People', icon: 'users' },
  { id: 'businesses', label: 'Businesses', icon: 'store' },
  { id: 'events', label: 'Events', icon: 'calendar' },
  { id: 'jobs', label: 'Jobs & Services', icon: 'wrench' },
  { id: 'communities', label: 'Communities', icon: 'community' },
  { id: 'posts', label: 'Posts', icon: 'chat' },
  { id: 'places', label: 'Places', icon: 'map-pin' },
]

// The shortcut under "Explore" follows the tab you are on (Nuel, Dec 19: on
// Events it should say "Explore events", and so on). Tabs without a page of
// their own (People, Posts, Places) have none.
const SHORTCUTS = {
  all: { to: '/businesses', label: 'Explore businesses', icon: 'store' },
  businesses: { to: '/businesses', label: 'Explore businesses', icon: 'store' },
  events: { to: '/events', label: 'Explore events', icon: 'calendar' },
  jobs: { to: '/jobs', label: 'Explore jobs & services', icon: 'wrench' },
  communities: { to: '/communities', label: 'Explore communities', icon: 'community' },
}

const firstPhoto = (p) => p.media?.find((m) => m.kind === 'image')?.src

// A photo card with a title and a line under it — the mockup's tiles.
function PhotoCard({ to, img, title, sub, onClick, tone = 'grad', icon = 'sparkle', place }) {
  const body = (
    <>
      <span className={`xp-photo ${!img && place ? 'xp-place-art' : ''}`}>
        {img ? <img src={img} alt="" loading="lazy" /> : <IconTile name={icon} tone={tone} size={44} />}
        {!img && place && <b className="xp-place-name">{place}</b>}
      </span>
      <b>{title}</b>
      {sub && <span>{sub}</span>}
    </>
  )
  return onClick ? <button className="xp-card" onClick={onClick}>{body}</button> : <Link to={to} className="xp-card">{body}</Link>
}

// Hot this week: the posts people engaged with most in the last 7 days,
// ranked (Nuel, Nov 29: "a more distinctive view ... news sections and like
// hot this week"). Takes and looms count for more than a spark.
// How hot a post is: Sparks, plus takes and looms counting a little more
// (David, Dec 3: it used an old vote score and left Sparks out, so every
// post showed 0). Ties go to the newer post.
const sparksOf = (p) => p.sparks?.total ?? 0
const heat = (p) => sparksOf(p) + Math.max(0, p.score || 0) + 2 * (p.commentCount || 0) + 3 * (p.loomCount || 0)
const headline = (p) => {
  const t = (p.title || p.body || '').replace(/\s+/g, ' ').trim()
  return t.length <= 90 ? t : `${t.slice(0, 90).replace(/\s+\S*$/, '')}…`
}
const WEEK = 7 * 24 * 60 * 60 * 1000

const HOT_TURN = 10_000

// One post at a time, in a slim card that moves on every ten seconds (David,
// Dec 27: the list of five was too long). It waits while it's being looked at
// or used, and stays put for people who ask for less motion.
function HotThisWeek({ posts }) {
  const recent = posts.filter((p) => !p.loomOf && Date.now() - (p.createdAt || 0) < WEEK)
  const thisWeek = recent.length >= 3
  const ranked = [...(thisWeek ? recent : posts.filter((p) => !p.loomOf))].sort((a, b) => heat(b) - heat(a) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5)
  const [turn, setTurn] = useState(0)
  const [held, setHeld] = useState(false)
  const count = ranked.length
  const at = count ? turn % count : 0
  useEffect(() => {
    if (held || count < 2 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const t = setTimeout(() => setTurn((at + 1) % count), HOT_TURN)
    return () => clearTimeout(t)
  }, [at, held, count])
  if (!count) return null
  const p = ranked[at]
  return (
    <section className="section xp-hot" aria-label={thisWeek ? 'Hot this week' : 'Hot right now'}
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div className="xp-hot-card">
        <Link key={p.id} to={`/post/${p.id}`}>
          {firstPhoto(p)
            ? <span className="xp-hot-photo"><img className="xp-hot-blur" src={firstPhoto(p)} alt="" aria-hidden="true" /><img src={firstPhoto(p)} alt="" /></span>
            : <span className="xp-hot-photo none" aria-hidden="true"><Icon name="flame" size={44} /></span>}
          <span className="xp-hot-text">
            <span className="xp-hot-label"><Icon name="flame" size={14} /> {thisWeek ? 'Hot this week' : 'Hot right now'}</span>
            <span className="xp-hot-title"><b className="xp-rank">{at + 1}</b><strong>{headline(p)}</strong></span>
            <em>{p.author?.name} · <Icon name="zap" size={13} /> {sparksOf(p)} · {p.commentCount} {p.commentCount === 1 ? 'take' : 'takes'}</em>
          </span>
        </Link>
        {count > 1 && (
          <div className="xp-hot-dots">
            {ranked.map((r, i) => (
              <button key={r.id} type="button" className={i === at ? 'on' : ''} aria-label={`Show number ${i + 1}`} aria-current={i === at || undefined} onClick={() => setTurn(i)} />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

// News: the newest posts from your city, as headlines.
function CityNews({ posts, city, country }) {
  const local = posts.filter((p) => !p.loomOf && (!city || postInCity(p, city, country)))
  const latest = [...local].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 4)
  if (!latest.length && !city) return null
  return (
    <section className="section xp-news">
      <div className="row-head"><h2><span className="xp-head-tile news"><Icon name="radio" size={15} /></span> News{city ? ` in ${city}` : ''}</h2><Link to="/explore?type=posts">See all <Icon name="arrow" size={13} /></Link></div>
      {!latest.length && <p className="meta-dim">Nothing in {city} yet. <Link to="/add">Post the first news</Link>.</p>}
      <div className="xp-news-list">
        {latest.map((p, i) => (
          <Link key={p.id} to={`/post/${p.id}`} className={`xp-news-item${i === 0 ? ' lead' : ''}`}>
            {i === 0 && firstPhoto(p) && <img src={firstPhoto(p)} alt="" loading="lazy" />}
            <span className="xp-news-tag">{p.community?.name || 'Around town'}</span>
            <strong>{headline(p)}</strong>
            <em>{p.author?.name} · {p.ago}</em>
          </Link>
        ))}
      </div>
    </section>
  )
}

// One row of cards with a heading; nothing at all when there's nothing in it.
function Row({ icon, tone, title, to, items, children }) {
  if (!items.length) return null
  return (
    <section className="section">
      <div className="row-head"><h2><span className={`xp-head-tile ${tone}`}><Icon name={icon} size={15} /></span> {title}</h2>{to && <Link to={to}>See all <Icon name="arrow" size={13} /></Link>}</div>
      <Slider label={title}>{items.map(children)}</Slider>
    </section>
  )
}
const MONTH = 30 * 24 * 60 * 60 * 1000
const isWorkshop = (e) => /workshop|class|course|training|webinar|masterclass|bootcamp|lesson/i.test([e.title, ...(e.tags || [])].join(' '))

function Discover({ posts, events, jobs, communities, people, businesses }) {
  const { place, setPlace, profile } = useApp()
  // The place picked under Places, until you go back to your own city.
  const typed = place || profile.city || ''
  const city = findCity(typed, profile.country)?.name || typed
  const navigate = useNavigate()
  const photoPosts = posts.filter(firstPhoto).sort((a, b) => heat(b) - heat(a))
  const interests = profile.interests ?? []
  // Popular Posts shows the most-liked photo posts; Trending gets the
  // rest, so the same picture never shows twice on the page. Anything
  // without a photo is left out of these photo rows.
  const popular = photoPosts.slice(0, photoPosts.length >= 12 ? 12 : Math.min(6, photoPosts.length))
  const used = new Set(popular.map(firstPhoto))
  const unique = (items) => items.filter((t) => t.img && !used.has(t.img) && used.add(t.img))
  const trending = unique([
    ...events.filter((e) => e.cover).slice(0, 3).map((e) => ({ key: e.id, to: `/event/${e.id}`, img: e.cover, title: e.title, sub: e.venue })),
    ...photoPosts.filter((p) => !popular.includes(p)).map((p) => ({ key: p.id, to: `/post/${p.id}`, img: firstPhoto(p), title: (p.title || p.body).slice(0, 40), sub: p.author.name })),
    ...[...communities].filter((c) => c.cover).sort((a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0)).slice(0, 3)
      .map((c) => ({ key: c.id, to: `/community/${c.id}`, img: c.cover, title: c.name, sub: `${c.memberCount >= 1000 ? `${(c.memberCount / 1000).toFixed(1)}k` : c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'}` })),
  ]).slice(0, 8)
  const suggested = unique([
    { key: 'photo', to: '/explore?type=people&q=photo', img: '/images/communities/lagos-lens-collective.jpg', title: 'Photographers', sub: 'Near you' },
    { key: 'jobs', to: '/jobs', img: '/images/jobs/plumbing.jpg', title: 'Jobs', sub: `${jobs.length} open` },
    { key: 'founders', to: '/communities?tab=discover', img: '/images/events/ev-asn-demo-day.jpg', title: 'Founders', sub: 'Communities' },
    { key: 'farm', to: '/communities?tab=discover', img: '/images/events/ev-farm-tour.jpg', title: 'Farming & food', sub: 'Communities' },
    { key: 'fix', to: '/jobs', img: '/images/jobs/carpentry.jpg', title: 'Makers & trades', sub: 'Quick Jobs' },
    { key: 'cars', to: '/jobs', img: '/images/jobs/auto-repair.jpg', title: 'Mechanics', sub: 'Near you' },
    ...communities.filter((c) => c.cover && (c.tags || []).some((t) => interests.includes(t)))
      .map((c) => ({ key: c.id, to: `/community/${c.id}`, img: c.cover, title: c.name, sub: 'Matches your interests' })),
    ...communities.filter((c) => c.cover).map((c) => ({ key: `c-${c.id}`, to: `/community/${c.id}`, img: c.cover, title: c.name, sub: 'Community' })),
  ]).slice(0, 6)
  // People like you first (shared interests, then your city), then who's new.
  const others = people.filter((u) => u.id !== profile.id && !(profile.connections || []).includes(u.id))
  const shared = (u) => (u.interests || []).filter((t) => interests.includes(t)).length
  const near = (x) => samePlace(x.city, city, profile.country)
  const likeYou = others.map((u) => [u, shared(u) * 2 + Number(near(u))]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([u]) => u)
  const newest = [...others].filter((u) => u.joinedAt && Date.now() - u.joinedAt < MONTH && !likeYou.includes(u)).sort((a, b) => b.joinedAt - a.joinedAt).slice(0, 10)
  // Each business shows once: promoted ones, then yours nearby, then new ones.
  const took = new Set()
  const take = (list, n) => list.filter((b) => !took.has(b.id)).slice(0, n).map((b) => { took.add(b.id); return b })
  const featured = take(businesses.filter((b) => b.promoted), 8)
  const nearby = take(businesses.filter(near), 8)
  const justIn = take([...businesses].sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)), 8)
  const online = events.filter((e) => ['online', 'hybrid'].includes(e.format) || isWorkshop(e)).slice(0, 10)
  const remote = jobs.filter((j) => ['remote', 'hybrid'].includes(j.arrangement)).slice(0, 10)
  // Top, promoted and popular, across everything (Nuel, Dec 26). Promoted ones
  // always say so.
  const size = (c) => c.memberCount ?? 0
  const picks = {
    top: [
      ...[...communities].sort((a, b) => size(b) - size(a)).slice(0, 4).map((c) => ({ key: c.id, to: `/community/${c.id}`, img: c.cover, icon: 'community', title: c.name, sub: `${size(c).toLocaleString()} ${size(c) === 1 ? 'member' : 'members'}` })),
      ...[...events].sort((a, b) => (b.attending ?? 0) - (a.attending ?? 0)).slice(0, 4).map((e) => ({ key: e.id, to: `/event/${e.id}`, img: e.cover, icon: 'calendar', title: e.title, sub: `${e.attending ?? 0} going` })),
    ],
    promoted: [
      ...businesses.filter((b) => b.promoted).map((b) => ({ key: b.id, to: `/business/${b.id}`, img: b.cover || b.logo, icon: 'store', title: b.name, sub: 'Promoted' })),
      ...jobs.filter((j) => j.bumpedUntil > Date.now()).map((j) => ({ key: j.id, to: `/jobs?job=${j.id}`, img: j.photos?.[0] || null, icon: 'briefcase', title: j.title, sub: 'Promoted' })),
      ...events.filter((e) => e.bumpedUntil > Date.now()).map((e) => ({ key: e.id, to: `/event/${e.id}`, img: e.cover, icon: 'calendar', title: e.title, sub: 'Promoted' })),
    ].slice(0, 10),
    popular: photoPosts.slice(0, 10).map((p) => ({ key: p.id, to: `/post/${p.id}`, img: firstPhoto(p), title: (p.title || p.body || 'Photo').slice(0, 40), sub: p.author.name })),
  }
  const tabs = [['top', 'Top'], ['promoted', 'Promoted'], ['popular', 'Popular']].filter(([id]) => picks[id].length)
  const [pick, setPick] = useState('top')
  const shownPick = tabs.some(([id]) => id === pick) ? pick : tabs[0]?.[0]
  return (
    <>
      <HotThisWeek posts={posts} />
      {shownPick && (
        <section className="section xp-picks" aria-label="Top, promoted and popular">
          {tabs.length === 1 ? <div className="row-head"><h2>{tabs[0][1]}</h2></div> : <div className="seg small" role="group" aria-label="Show">
            {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={shownPick === id} className={shownPick === id ? 'on' : ''} onClick={() => setPick(id)}>{label}</button>)}
          </div>}
          <Slider key={shownPick} className="photo-cards" label={tabs.find(([id]) => id === shownPick)[1]}>{picks[shownPick].map(({ key, ...t }) => <PhotoCard key={key} {...t} img={t.img ?? null} />)}</Slider>
        </section>
      )}
      <section className="section">
        <div className="row-head"><h2><span className="xp-head-tile trend"><Icon name="zap" size={15} /></span> Trending Now</h2><Link to="/events">See all <Icon name="arrow" size={13} /></Link></div>
        <Slider className="photo-cards" label="Trending Now">{trending.map(({ key, ...t }) => <PhotoCard key={key} {...t} />)}</Slider>
      </section>
      <CityNews posts={posts} city={city} country={profile.country} />
      <section className="section">
        <div className="row-head"><h2><span className="xp-head-tile pick"><Icon name="sparkle" size={15} /></span> Suggested for You</h2></div>
        <Slider className="photo-cards" label="Suggested for You">{suggested.map(({ key, ...t }) => <PhotoCard key={key} {...t} />)}</Slider>
      </section>
      <Row icon="users" tone="pick" title="People you might like" to="/explore?type=people" items={likeYou}>{(u) => <PersonCard key={u.id} user={u} />}</Row>
      <Row icon="user-plus" tone="place" title="New members" to="/explore?type=people" items={newest}>{(u) => <PersonCard key={u.id} user={u} />}</Row>
      <Row icon="star" tone="trend" title="Featured businesses" to="/businesses" items={featured}>{(b) => <BusinessCard key={b.id} business={b} />}</Row>
      <Row icon="store" tone="place" title={`Businesses in ${city}`} to="/businesses" items={nearby}>{(b) => <BusinessCard key={b.id} business={b} />}</Row>
      <Row icon="sparkle" tone="pick" title="New businesses" to="/businesses" items={justIn}>{(b) => <BusinessCard key={b.id} business={b} />}</Row>
      <Row icon="monitor" tone="news" title="Online events and workshops" to="/events" items={online}>{(e) => <EventCard key={e.id} event={e} />}</Row>
      <Row icon="briefcase" tone="trend" title="Remote and freelance work" to="/jobs" items={remote}>{(j) => <JobCard key={j.id} job={j} />}</Row>
      <section className="section">
        <div className="row-head"><h2><span className="xp-head-tile place"><Icon name="map-pin" size={15} /></span> Places</h2></div>
        <Slider className="photo-cards" label="Places">
          {CITIES.map((c) => (
            <PhotoCard key={c.id} onClick={() => { setPlace(c.name); navigate('/home') }} img={c.photo ?? null}
              icon="map-pin" tone={c.live ? 'blue' : 'teal'} title={c.name} sub={c.live ? 'Live now' : 'Look around'} place={c.name} />
          ))}
        </Slider>
      </section>
      <section className="section">
        <div className="row-head"><h2><span className="xp-head-tile pop"><Icon name="heart" size={15} /></span> Popular Posts</h2><Link to="/explore?type=posts">See all <Icon name="arrow" size={13} /></Link></div>
        <div className="xp-grid">
          {popular.map((p) => (
            <Link key={p.id} to={`/post/${p.id}`} className="xp-grid-item" aria-label={(p.title || p.body).slice(0, 60)}>
              <img src={firstPhoto(p)} alt="" loading="lazy" />
              <span><Icon name="zap" size={12} /> {sparksOf(p)}</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  )
}
const PREVIEW = 4

const matches = (q, ...fields) => {
  if (!q) return true
  const hay = fields.flat().filter(Boolean).join(' ').toLowerCase()
  return q.split(/\s+/).every((w) => hay.includes(w))
}

function PlaceCard({ city }) {
  const { setPlace } = useApp()
  const navigate = useNavigate()
  return (
    <button className="card xp-place card-link" onClick={() => { setPlace(city.name); navigate('/home') }}>
      <IconTile name="map-pin" tone={city.live ? 'blue' : 'teal'} size={40} />
      <span><b>{city.name}</b><em>{city.live ? 'Live now' : 'Look around'}</em></span>
    </button>
  )
}

export default function Explore() {
  const { user, profile } = useApp()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') || ''
  const kind = KINDS.some((k) => k.id === params.get('type')) ? params.get('type') : 'all'
  const { all: communities } = useCommunities()
  const [posts, setPosts] = useState([])
  const [jobs, setJobs] = useState([])
  const [businesses, setBusinesses] = useState([])
  const [madeEvents, setMadeEvents] = useState([])

  useEffect(() => {
    api.newestPosts().then(setPosts).catch(() => {})
    api.listJobs().then(setJobs).catch(() => {})
    api.listBusinesses().then((b) => setBusinesses(b || [])).catch(() => {})
    api.listEvents().then(setMadeEvents).catch(() => {})
  }, [user])

  // Keep the query in the URL so a search can be shared or come back to.
  const setKind = (id) => setParams((p) => { id === 'all' ? p.delete('type') : p.set('type', id); return p }, { replace: true })
  const onQuery = (v) => {
    setParams((p) => { v ? p.set('q', v) : p.delete('q'); return p }, { replace: true })
  }

  const setFilter = (k, v) => setParams((p) => { v ? p.set(k, v) : p.delete(k); return p }, { replace: true })
  const clearFilters = () => setParams((p) => { for (const k of ['city', 'cat', 'when', 'price', 'checked', 'photos', 'sort']) p.delete(k); return p }, { replace: true })
  const allowed = !!user?.planGives?.searchFilters
  const filters = useMemo(() => readFilters(allowed ? params : new URLSearchParams()), [params, allowed])
  const filtering = inUse(filters, kind).length > 0 || !!filters.sort

  const q = query.trim().toLowerCase()
  // People come from the server, so real members show up, not just the demo ones.
  const [people, setPeople] = useState(null)
  const asks = ['all', 'people'].includes(kind) ? { city: filters.city.trim(), checked: filters.checked } : {}
  useEffect(() => {
    let on = true
    const t = setTimeout(() => api.searchPeople(q, asks).then((p) => on && setPeople(p)).catch(() => on && setPeople(null)), q || asks.city ? 250 : 0)
    return () => { on = false; clearTimeout(t) }
  }, [q, asks.city, asks.checked]) // eslint-disable-line
  const today = new Date().toISOString().slice(0, 10)
  const found = useMemo(() => ({
    people: people ?? USERS.filter((u) => matches(q, u.name, u.handle, u.title, u.area, u.interests, u.skills, u.bio)),
    communities: communities.filter((c) => matches(q, c.name, c.tagline, c.description, c.tags, c.city)),
    events: [...madeEvents, ...EVENTS]
      .filter((e) => e.date >= today && matches(q, e.title, e.description, e.venue, e.tags))
      .sort((a, b) => a.date.localeCompare(b.date)),
    jobs: jobs.filter((j) => matches(q, j.title, j.description, j.area, j.city, j.category)),
    posts: posts.filter((p) => matches(q, p.title, p.body, p.author?.name)),
    places: CITIES.filter((c) => matches(q, c.name)),
    businesses: businesses.filter((b) => matches(q, b.name, b.category, b.tagline, b.description, b.city, b.area, b.offers)),
  }), [q, people, communities, madeEvents, jobs, posts, today, businesses])
  const results = useMemo(() => (filtering ? filterResults(found, filters, kind, profile.country) : found), [found, filtering, filters, kind, profile.country])

  const render = {
    people: (u) => <PersonCard key={u.id} user={u} />,
    communities: (c) => <CommunityCard key={c.id} community={c} />,
    events: (e) => <EventCard key={e.id} event={e} />,
    jobs: (j) => <JobCard key={j.id} job={j} />,
    posts: (p) => <FeedPost key={p.id} post={p} />,
    places: (c) => <PlaceCard key={c.id} city={c} />,
    businesses: (b) => <BusinessCard key={b.id} business={b} />,
  }
  const layout = { people: 'card-grid two', communities: 'card-grid two', events: 'card-grid two', jobs: 'stack', posts: 'feed-list', places: 'card-grid three', businesses: 'card-grid two' }
  const shown = kind === 'all' ? KINDS.slice(1) : KINDS.filter((k) => k.id === kind)
  const total = shown.reduce((n, k) => n + results[k.id].length, 0)

  const discovering = !q && kind === 'all' && !filtering

  return (
    <div className="page explore-page explore2">
      <PageTip id="explore" title="Explore everything">Search people, businesses, events, jobs and communities. Use the tabs to narrow it down.</PageTip>
      <header className="page-head">
        <h1>Explore</h1>
        <p className="meta-dim">People, places, events, jobs and more.</p>
        <Link to="/map" className="btn ghost small xp-biz-link"><Icon name="map" size={14} /> Map</Link>
        {SHORTCUTS[kind] && (
          <Link to={SHORTCUTS[kind].to} className="btn ghost small xp-biz-link xp-biz-phone">
            <Icon name={SHORTCUTS[kind].icon} size={14} /> {SHORTCUTS[kind].label}
          </Link>
        )}
      </header>
      <AskHere place="explore" />

      <div className="explore-search">
        <Icon name="search" size={18} />
        <input
          type="search" value={query} onChange={(e) => onQuery(e.target.value)} autoFocus
          placeholder="Search people, places, events, jobs…" aria-label="Search VOIDAJ"
        />
        {query && <button className="icon-btn subtle" onClick={() => onQuery('')} aria-label="Clear search"><Icon name="x" size={15} /></button>}
      </div>

      <SearchFilters value={filters} kind={kind} onChange={setFilter} onClear={clearFilters} />

      <div className="filter-row" role="tablist" aria-label="What to show">
        {KINDS.map((k) => (
          <button key={k.id} role="tab" aria-selected={kind === k.id} className={kind === k.id ? 'on' : ''} onClick={() => setKind(k.id)}>
            {k.icon && <Icon name={k.icon} size={13} />} {k.label}
            {(q || filtering) && k.id !== 'all' && <span className="filter-count">{results[k.id].length}</span>}
          </button>
        ))}
      </div>

      {discovering && <Discover posts={posts} events={results.events} jobs={jobs} communities={communities} people={results.people} businesses={businesses} />}

      {!discovering && total === 0 && (
        <p className="meta-dim empty-note" style={{ marginTop: 28 }}>
          {filtering ? 'Nothing matches those filters. Try taking one off.' : <>Nothing matches “{query}” yet. Try a broader word, or ask the Companion.</>}
        </p>
      )}

      {!discovering && shown.map((k) => {
        const list = results[k.id]
        if (!list.length) return null
        const capped = kind === 'all' ? list.slice(0, PREVIEW) : list
        // People, by what they're into, then everyone else (Nuel, Dec 21).
        if (k.id === 'people' && kind === 'people' && !q && !filtering) {
          const groups = new Map()
          for (const u of list) {
            const t = (u.interests || [])[0]
            const key = t || 'others'
            if (!groups.has(key)) groups.set(key, [])
            groups.get(key).push(u)
          }
          const keys = [...groups.keys()].filter((t) => t !== 'others').sort((a, b) => groups.get(b).length - groups.get(a).length)
          if (groups.has('others')) keys.push('others')
          return keys.map((t) => (
            <section className="section" key={`people-${t}`}>
              <SectionHead icon="users" title={t === 'others' ? 'Others' : tagLabel(t)} sub={`${groups.get(t).length} ${groups.get(t).length === 1 ? 'person' : 'people'}`} />
              <Slider label={t === 'others' ? 'Others' : tagLabel(t)}>{groups.get(t).map(render.people)}</Slider>
            </section>
          ))
        }
        return (
          <section className="section" key={k.id}>
            <SectionHead
              icon={k.icon} title={k.label}
              sub={`${list.length} ${q || filtering ? 'found' : 'to explore'}`}
              action={kind === 'all' && list.length > PREVIEW
                ? <button className="btn ghost small" onClick={() => setKind(k.id)}>See all {list.length}</button>
                : null}
            />
            <div className={layout[k.id]}>{capped.map(render[k.id])}</div>
          </section>
        )
      })}
    </div>
  )
}
