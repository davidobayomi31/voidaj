// The top of Explore, laid out after Nuel's Dec 31 picture: eight category
// tiles, a way into your own city, what's trending across VOIDAJ, and
// interests to browse. Everything here is real (nothing stands in for an
// empty list), and anything paid for says "Promoted".
import { Link, useSearchParams } from 'react-router-dom'
import { CATEGORIES, categoryOf, findCategory } from '../categories.js'
import { heroPhotos, visitorHeroPhotos } from '../heroPhotos.js'
import { Icon } from './Icons.jsx'
import { CommunityCard, EventCard, PersonCard } from './bits.jsx'
import { BusinessCard } from './BusinessBits.jsx'
import { FeedPost } from './Feed.jsx'
import { Slider } from './Slider.jsx'

// Each tile is a photo (small copies of the app's own free-licence ones, in
// public/images/explore) with its icon on a coloured badge.
const art = (name) => `/images/explore/${name}.jpg`
const TILES = [
  { label: 'Trending', img: art('trending'), icon: 'flame', tone: '#C084FC', to: '/explore?view=trending' },
  { label: 'People', img: art('people'), icon: 'users', tone: '#A78BFA', to: '/explore?type=people' },
  { label: 'Communities', img: art('communities'), icon: 'community', tone: '#2DD4BF', to: '/explore?type=communities' },
  { label: 'Events', img: art('events'), icon: 'calendar', tone: '#FBBF24', to: '/explore?type=events' },
  { label: 'Jobs & Services', img: art('jobs'), icon: 'briefcase', tone: '#C4B5FD', to: '/explore?type=jobs' },
  { label: 'Business', img: art('business'), icon: 'store', tone: '#F472B6', to: '/explore?type=businesses' },
  { label: 'Promotions', img: art('promotions'), icon: 'megaphone', tone: '#FB7185', to: '/explore?view=promotions' },
  { label: 'My City', icon: 'map-pin', tone: '#38BDF8', to: '/map' },
]

const INTEREST_TONES = ['#15803D', '#6D28D9', '#B45309', '#C2410C', '#1D4ED8', '#BE185D', '#0F766E', '#4338CA']
// The five on the front, as in the picture; See All has the rest.
const FRONT = ['sports', 'tech', 'education', 'food', 'travel']
const INTERESTS = CATEGORIES.filter((c) => c.id !== 'other')

const today = () => new Date().toISOString().slice(0, 10)
const when = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const sparks = (p) => p.sparks?.total ?? 0
const heat = (p) => sparks(p) + Math.max(0, p.score || 0) + 2 * (p.commentCount || 0) + 3 * (p.loomCount || 0)
const firstPhoto = (p) => p.media?.find((m) => m.kind === 'image')?.src
const short = (t, n = 48) => {
  const s = String(t || '').replace(/\s+/g, ' ').trim()
  return s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, '')}…`
}
const members = (c) => c.memberCount ?? 0
const join = (...parts) => parts.filter(Boolean).join(' · ')

// Posts of the last week, hottest first; older ones only fill the gap.
function hottest(posts) {
  const week = Date.now() - 7 * 24 * 60 * 60 * 1000
  const all = posts.filter((p) => !p.loomOf)
  const recent = all.filter((p) => (p.createdAt || 0) > week)
  return [...(recent.length >= 3 ? recent : all)].sort((a, b) => heat(b) - heat(a) || (b.createdAt || 0) - (a.createdAt || 0))
}

const paid = (x) => x.bumpedUntil > Date.now()

// One card of each kind in turn, so no single kind fills the row. Things in
// your city come first within each kind.
function trendingCards({ posts, events, jobs, businesses, communities, isNear }) {
  const near = (list) => [...list].sort((a, b) => Number(isNear(b)) - Number(isNear(a)))
  const lanes = [
    near([...events].sort((a, b) => (b.attending ?? 0) - (a.attending ?? 0))).slice(0, 4).map((e) => ({
      key: `e-${e.id}`, to: `/event/${e.id}`, img: e.cover, icon: 'calendar', kind: 'Event', promoted: paid(e),
      title: e.title, sub: join(e.city || e.venue, when(e.date)),
    })),
    near([...businesses].sort((a, b) => Number(!!b.promoted) - Number(!!a.promoted) || (b.followers ?? 0) - (a.followers ?? 0))).slice(0, 4).map((b) => ({
      key: `b-${b.id}`, to: `/business/${b.id}`, img: b.preview?.find((l) => l.image)?.image || b.cover || b.logo, icon: 'store', kind: 'Business', promoted: !!b.promoted,
      title: b.name, sub: join(b.categoryLabel || b.category, b.city),
    })),
    near(jobs.filter((j) => !j.status || j.status === 'open')).slice(0, 4).map((j) => ({
      key: `j-${j.id}`, to: `/jobs?job=${j.id}`, img: j.photos?.[0], icon: 'briefcase', kind: j.kind === 'service' ? 'Service' : 'Job', promoted: paid(j),
      title: j.title, sub: join(j.arrangement === 'remote' ? 'Remote' : j.city, j.budget),
    })),
    hottest(posts).slice(0, 4).map((p) => ({
      key: `p-${p.id}`, to: `/post/${p.id}`, img: firstPhoto(p), icon: 'chat', kind: 'Post',
      title: short(p.title || p.body || 'Photo'), sub: join(p.author?.name, `${sparks(p)} ${sparks(p) === 1 ? 'Spark' : 'Sparks'}`),
    })),
    near([...communities].sort((a, b) => members(b) - members(a))).slice(0, 4).map((c) => ({
      key: `c-${c.id}`, to: `/community/${c.id}`, img: c.cover, icon: 'community', kind: 'Community',
      title: c.name, sub: `${members(c).toLocaleString()} ${members(c) === 1 ? 'member' : 'members'}`,
    })),
  ]
  const out = []
  for (let i = 0; i < 4; i += 1) for (const lane of lanes) if (lane[i]) out.push(lane[i])
  return out.slice(0, 10)
}

function TrendCard({ to, img, icon, kind, promoted, title, sub }) {
  return (
    <Link to={to} className="xh-card">
      <span className="xh-card-art">
        {img ? <img src={img} alt="" loading="lazy" /> : <Icon name={icon} size={34} />}
        <span className={`xh-chip${promoted ? ' paid' : ''}`}><Icon name={icon} size={11} /> {promoted ? `Promoted ${kind.toLowerCase()}` : kind}</span>
      </span>
      <b>{title}</b>
      {sub && <em>{sub}</em>}
    </Link>
  )
}

function Interest({ category, n }) {
  return (
    <Link to={`/explore?topic=${category.id}`} className="xh-interest" style={{ '--tone': INTEREST_TONES[n % INTEREST_TONES.length] }}>
      <Icon name={category.icon} size={24} />
      <span>{category.short}</span>
    </Link>
  )
}

const Head = ({ title, to }) => (
  <div className="row-head"><h2>{title}</h2>{to && <Link to={to}>See All</Link>}</div>
)

export function ExploreHub({ city, country, isNear, posts, events, jobs, businesses, communities }) {
  const cards = trendingCards({ posts, events: events.filter((e) => e.date >= today()), jobs, businesses, communities, isNear })
  // No city to go on: the same Nigerian photos visitors see on Home.
  const [photo, second] = city ? heroPhotos(city, country) : visitorHeroPhotos()
  // Phones get the lighter copy of a city photo, as Home's banner does.
  const small = (src) => src.replace(/\.jpg$/, '-m.jpg')
  return (
    <>
      <nav className="xh-tiles" aria-label="Browse by kind">
        {TILES.map((t) => (
          <Link key={t.label} to={t.to} className="xh-tile" style={{ '--tone': t.tone }}>
            {/* My City shows theirs: the second photo, as the banner has the first. */}
            <img src={t.img || small((second || photo).src)} alt="" loading="lazy" />
            <b><Icon name={t.icon} size={18} /></b>
            <span>{t.label}</span>
          </Link>
        ))}
      </nav>

      <section className="xh-city" aria-label="Your city">
        <img src={photo.src} srcSet={`${small(photo.src)} 1080w, ${photo.src} 1600w`} sizes="(max-width: 900px) 100vw, 900px" alt="" style={{ objectPosition: photo.at }} />
        <div>
          <h2>Discover what’s happening near you.</h2>
          <Link to="/map" className="xh-city-go"><Icon name="map-pin" size={15} /> Explore {city || 'My City'} <Icon name="arrow" size={14} /></Link>
        </div>
      </section>

      {cards.length > 0 && (
        <section className="section xh-trending">
          <Head title="Trending on VOIDAJ 🔥" to="/explore?view=trending" />
          <Slider label="Trending on VOIDAJ">{cards.map(({ key, ...c }) => <TrendCard key={key} {...c} />)}</Slider>
        </section>
      )}

      <section className="section xh-interests">
        <Head title="Explore by Interest" to="/explore?view=interests" />
        <div className="xh-interest-row">
          {FRONT.map((id, n) => <Interest key={id} category={findCategory(id)} n={n} />)}
        </div>
      </section>
    </>
  )
}

// The app's own Back button sits above this.
const Title = ({ title }) => <h1 className="xh-title">{title}</h1>

const Empty = ({ children }) => <p className="meta-dim empty-note">{children}</p>

const TRENDING = [['all', 'All'], ['posts', 'Posts'], ['events', 'Events'], ['people', 'People']]

// See All on Trending: All, Posts, Events and People, as in the picture.
function TrendingView({ posts, events, people, communities, jobs, businesses, isNear }) {
  const [params, setParams] = useSearchParams()
  const show = TRENDING.some(([id]) => id === params.get('show')) ? params.get('show') : 'all'
  const hot = hottest(posts)
  const coming = events.filter((e) => e.date >= today()).sort((a, b) => (b.attending ?? 0) - (a.attending ?? 0)).slice(0, 12)
  // Trending people: whoever wrote what's getting the most response.
  const warmth = new Map()
  for (const p of hot) if (heat(p) > 0 && p.author?.id) warmth.set(p.author.id, (warmth.get(p.author.id) || 0) + heat(p))
  const known = people.filter((u) => warmth.has(u.id)).sort((a, b) => warmth.get(b.id) - warmth.get(a.id)).slice(0, 12)
  const cards = trendingCards({ posts, events: coming, jobs, businesses, communities, isNear })
  return (
    <>
      <Title title="Trending" />
      <div className="seg small" role="group" aria-label="Show">
        {TRENDING.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={show === id} className={show === id ? 'on' : ''}
            onClick={() => setParams((p) => { id === 'all' ? p.delete('show') : p.set('show', id); return p }, { replace: true })}>{label}</button>
        ))}
      </div>
      {show === 'all' && (cards.length ? <div className="xh-grid">{cards.map(({ key, ...c }) => <TrendCard key={key} {...c} />)}</div> : <Empty>Nothing is trending yet.</Empty>)}
      {show === 'posts' && (hot.length ? <div className="feed-list">{hot.slice(0, 15).map((p) => <FeedPost key={p.id} post={p} />)}</div> : <Empty>No posts yet.</Empty>)}
      {show === 'events' && (coming.length ? <div className="card-grid two">{coming.map((e) => <EventCard key={e.id} event={e} />)}</div> : <Empty>No events coming up.</Empty>)}
      {show === 'people' && (known.length ? <div className="card-grid two">{known.map((u) => <PersonCard key={u.id} user={u} />)}</div> : <Empty>Nobody’s posts are trending yet.</Empty>)}
    </>
  )
}

function PromotionsView({ events, jobs, businesses }) {
  const shops = businesses.filter((b) => b.promoted)
  const work = jobs.filter(paid).map((j) => ({
    key: j.id, to: `/jobs?job=${j.id}`, img: j.photos?.[0], icon: 'briefcase', kind: j.kind === 'service' ? 'Service' : 'Job', promoted: true, title: j.title, sub: join(j.city, j.budget),
  }))
  const dates = events.filter((e) => paid(e) && e.date >= today())
  return (
    <>
      <Title title="Promotions" />
      {!shops.length && !work.length && !dates.length && <Empty>There are no promotions right now.</Empty>}
      {shops.length > 0 && <section className="section"><Head title="Promoted businesses" /><div className="card-grid two">{shops.map((b) => <BusinessCard key={b.id} business={b} />)}</div></section>}
      {dates.length > 0 && <section className="section"><Head title="Promoted events" /><div className="card-grid two">{dates.map((e) => <EventCard key={e.id} event={e} />)}</div></section>}
      {work.length > 0 && <section className="section"><Head title="Promoted jobs and services" /><div className="xh-grid">{work.map(({ key, ...c }) => <TrendCard key={key} {...c} />)}</div></section>}
    </>
  )
}

function InterestsView() {
  return (
    <>
      <Title title="Explore by Interest" />
      <div className="xh-interest-grid">{INTERESTS.map((c, n) => <Interest key={c.id} category={c} n={n} />)}</div>
    </>
  )
}

function TopicView({ topic, events, communities }) {
  const groups = communities.filter((c) => categoryOf(c) === topic.id)
  const dates = events.filter((e) => e.date >= today() && categoryOf(e) === topic.id).sort((a, b) => a.date.localeCompare(b.date))
  return (
    <>
      <Title title={topic.label} />
      {!groups.length && !dates.length && <Empty>Nothing here yet. <Link to="/communities/new">Start a community</Link> or <Link to="/events/new">add an event</Link>.</Empty>}
      {groups.length > 0 && <section className="section"><Head title="Communities" /><div className="card-grid two">{groups.map((c) => <CommunityCard key={c.id} community={c} />)}</div></section>}
      {dates.length > 0 && <section className="section"><Head title="Events coming up" /><div className="card-grid two">{dates.map((e) => <EventCard key={e.id} event={e} />)}</div></section>}
    </>
  )
}

// What ?view= or ?topic= asks for, or nothing (the front of Explore).
export function hubPage(params) {
  const topic = INTERESTS.find((c) => c.id === params.get('topic'))
  if (topic) return { topic }
  const view = params.get('view')
  return ['trending', 'promotions', 'interests'].includes(view) ? { view } : null
}

export function HubPage({ page, ...data }) {
  if (page.topic) return <TopicView topic={page.topic} {...data} />
  if (page.view === 'trending') return <TrendingView {...data} />
  if (page.view === 'promotions') return <PromotionsView {...data} />
  return <InterestsView />
}
