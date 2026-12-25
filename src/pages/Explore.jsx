// Explore — one search across everything on VOIDAJ: people, places,
// communities, events, jobs and posts. Before you search it looks like
// Nuel's mockup: Trending Now, Suggested for You and Popular Posts as
// photo cards. Each search result uses the card its own section uses.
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
import PageTip from '../components/PageTip.jsx'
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

function HotThisWeek({ posts }) {
  const recent = posts.filter((p) => !p.loomOf && Date.now() - (p.createdAt || 0) < WEEK)
  const thisWeek = recent.length >= 3
  const ranked = [...(thisWeek ? recent : posts.filter((p) => !p.loomOf))].sort((a, b) => heat(b) - heat(a) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5)
  if (!ranked.length) return null
  return (
    <section className="section xp-hot">
      <div className="row-head"><h2><span className="xp-head-tile hot"><Icon name="flame" size={15} /></span> {thisWeek ? 'Hot this week' : 'Hot right now'}</h2></div>
      <ol className="xp-hot-list">
        {ranked.map((p, i) => (
          <li key={p.id}>
            <Link to={`/post/${p.id}`}>
              <b className="xp-rank">{i + 1}</b>
              <span className="xp-hot-text">
                <strong>{headline(p)}</strong>
                <em>{p.author?.name}{p.community ? ` · ${p.community.name}` : ''} · <Icon name="zap" size={11} /> {sparksOf(p)} · {p.commentCount} {p.commentCount === 1 ? 'take' : 'takes'}{p.loomCount ? ` · ${p.loomCount} ${p.loomCount === 1 ? 'loom' : 'looms'}` : ''}</em>
              </span>
              {firstPhoto(p) && <img src={firstPhoto(p)} alt="" loading="lazy" />}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

// News: the newest posts from your city, as headlines.
function CityNews({ posts, city }) {
  const local = posts.filter((p) => !p.loomOf && (!city || !p.city || p.city === city))
  const latest = [...local].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 4)
  if (!latest.length) return null
  return (
    <section className="section xp-news">
      <div className="row-head"><h2><span className="xp-head-tile news"><Icon name="radio" size={15} /></span> News{city ? ` in ${city}` : ''}</h2><Link to="/explore?type=posts">See all <Icon name="arrow" size={13} /></Link></div>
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
  const { setPlace, profile } = useApp()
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
  const near = (x) => !!profile.city && (x.city || '').toLowerCase() === profile.city.toLowerCase()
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
  return (
    <>
      <HotThisWeek posts={posts} />
      <section className="section">
        <div className="row-head"><h2><span className="xp-head-tile trend"><Icon name="zap" size={15} /></span> Trending Now</h2><Link to="/events">See all <Icon name="arrow" size={13} /></Link></div>
        <div className="rail xp-rail">{trending.map(({ key, ...t }) => <PhotoCard key={key} {...t} />)}</div>
      </section>
      <CityNews posts={posts} city={profile.city} />
      <section className="section">
        <div className="row-head"><h2><span className="xp-head-tile pick"><Icon name="sparkle" size={15} /></span> Suggested for You</h2></div>
        <div className="rail xp-rail">{suggested.map(({ key, ...t }) => <PhotoCard key={key} {...t} />)}</div>
      </section>
      <Row icon="users" tone="pick" title="People you might like" to="/explore?type=people" items={likeYou}>{(u) => <PersonCard key={u.id} user={u} />}</Row>
      <Row icon="user-plus" tone="place" title="New members" to="/explore?type=people" items={newest}>{(u) => <PersonCard key={u.id} user={u} />}</Row>
      <Row icon="star" tone="trend" title="Featured businesses" to="/businesses" items={featured}>{(b) => <BusinessCard key={b.id} business={b} />}</Row>
      <Row icon="store" tone="place" title={`Businesses in ${profile.city}`} to="/businesses" items={nearby}>{(b) => <BusinessCard key={b.id} business={b} />}</Row>
      <Row icon="sparkle" tone="pick" title="New businesses" to="/businesses" items={justIn}>{(b) => <BusinessCard key={b.id} business={b} />}</Row>
      <Row icon="monitor" tone="news" title="Online events and workshops" to="/events" items={online}>{(e) => <EventCard key={e.id} event={e} />}</Row>
      <Row icon="briefcase" tone="trend" title="Remote and freelance work" to="/jobs" items={remote}>{(j) => <JobCard key={j.id} job={j} />}</Row>
      <section className="section">
        <div className="row-head"><h2><span className="xp-head-tile place"><Icon name="map-pin" size={15} /></span> Places</h2></div>
        <div className="rail xp-rail">
          {CITIES.map((c) => (
            <PhotoCard key={c.id} onClick={() => { setPlace(c.name); navigate('/home') }} img={c.photo ?? null}
              icon="map-pin" tone={c.live ? 'blue' : 'teal'} title={c.name} sub={c.live ? 'Live now' : 'Look around'} place={c.name} />
          ))}
        </div>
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
  const { user } = useApp()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') || ''
  const kind = KINDS.some((k) => k.id === params.get('type')) ? params.get('type') : 'all'
  const { all: communities } = useCommunities()
  const [posts, setPosts] = useState([])
  const [jobs, setJobs] = useState([])
  const [businesses, setBusinesses] = useState([])
  const [madeEvents, setMadeEvents] = useState([])

  useEffect(() => {
    api.listPosts().then(setPosts).catch(() => {})
    api.listJobs().then(setJobs).catch(() => {})
    api.listBusinesses().then((b) => setBusinesses(b || [])).catch(() => {})
    api.listEvents().then(setMadeEvents).catch(() => {})
  }, [user])

  // Keep the query in the URL so a search can be shared or come back to.
  const setKind = (id) => setParams((p) => { id === 'all' ? p.delete('type') : p.set('type', id); return p }, { replace: true })
  const onQuery = (v) => {
    setParams((p) => { v ? p.set('q', v) : p.delete('q'); return p }, { replace: true })
  }

  const q = query.trim().toLowerCase()
  // People come from the server, so real members show up, not just the demo ones.
  const [people, setPeople] = useState(null)
  useEffect(() => {
    const t = setTimeout(() => api.searchPeople(q).then(setPeople).catch(() => setPeople(null)), q ? 250 : 0)
    return () => clearTimeout(t)
  }, [q])
  const today = new Date().toISOString().slice(0, 10)
  const results = useMemo(() => ({
    people: people ?? USERS.filter((u) => matches(q, u.name, u.handle, u.title, u.area, u.interests, u.skills, u.bio)),
    communities: communities.filter((c) => matches(q, c.name, c.tagline, c.description, c.tags, c.city)),
    events: [...madeEvents, ...EVENTS]
      .filter((e) => e.date >= today && matches(q, e.title, e.description, e.venue, e.tags))
      .sort((a, b) => a.date.localeCompare(b.date)),
    jobs: jobs.filter((j) => matches(q, j.title, j.description, j.area, j.city, j.category)),
    posts: posts.filter((p) => matches(q, p.title, p.body, p.author?.name)),
    places: CITIES.filter((c) => matches(q, c.name)),
    businesses: businesses.filter((b) => matches(q, b.name, b.category, b.tagline, b.description, b.city, b.area)),
  }), [q, people, communities, madeEvents, jobs, posts, today, businesses])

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

  const discovering = !q && kind === 'all'

  return (
    <div className="page explore-page explore2">
      <PageTip id="explore" title="Explore everything">Search people, businesses, events, jobs and communities. Use the tabs to narrow it down.</PageTip>
      <header className="page-head">
        <h1>Explore</h1>
        <p className="meta-dim">People, places, events, jobs and more.</p>
        {SHORTCUTS[kind] && (
          <Link to={SHORTCUTS[kind].to} className="btn ghost small xp-biz-link xp-biz-phone">
            <Icon name={SHORTCUTS[kind].icon} size={14} /> {SHORTCUTS[kind].label}
          </Link>
        )}
      </header>

      <div className="explore-search">
        <Icon name="search" size={18} />
        <input
          type="search" value={query} onChange={(e) => onQuery(e.target.value)} autoFocus
          placeholder="Search people, places, events, jobs…" aria-label="Search VOIDAJ"
        />
        {query && <button className="icon-btn subtle" onClick={() => onQuery('')} aria-label="Clear search"><Icon name="x" size={15} /></button>}
      </div>

      <div className="filter-row" role="tablist" aria-label="What to show">
        {KINDS.map((k) => (
          <button key={k.id} role="tab" aria-selected={kind === k.id} className={kind === k.id ? 'on' : ''} onClick={() => setKind(k.id)}>
            {k.icon && <Icon name={k.icon} size={13} />} {k.label}
            {q && k.id !== 'all' && <span className="filter-count">{results[k.id].length}</span>}
          </button>
        ))}
      </div>

      {discovering && <Discover posts={posts} events={results.events} jobs={jobs} communities={communities} people={results.people} businesses={businesses} />}

      {!discovering && total === 0 && (
        <p className="meta-dim empty-note" style={{ marginTop: 28 }}>
          Nothing matches “{query}” yet. Try a broader word, or ask the Companion.
        </p>
      )}

      {!discovering && shown.map((k) => {
        const list = results[k.id]
        if (!list.length) return null
        const capped = kind === 'all' ? list.slice(0, PREVIEW) : list
        // People, by what they're into, then everyone else (Nuel, Dec 21).
        if (k.id === 'people' && kind === 'people' && !q) {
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
              sub={`${list.length} ${q ? 'found' : 'to explore'}`}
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
