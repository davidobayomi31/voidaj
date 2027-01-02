// Home — laid out like Nuel's app mockup (Oct 27): the "Explore your
// city" card he liked, status rings, quick icons, then For You /
// Following / Nearby and a feed of posts with events, people to follow
// and jobs woven in between.
import { countryName } from '../countries.js'
import { eventInCity, samePlace, eventsRow } from '../nearPlace.js'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { seenSnapshot, watchSeen } from '../seenPosts.js'
import { keepHome, keptHome, placeNow, returnTo, freshen } from '../homePlace.js'
import { Link, Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { EVENTS, USERS, PURPOSE } from '../data/seed.js'
import { placeLabel, findCity, countryView } from '../places.js'
import { heroPhotos, visitorHeroPhotos } from '../heroPhotos.js'
import { Avatar, FavoriteButton } from '../components/bits.jsx'
import { useCommunities, findCommunity } from '../communities.js'
import { Icon, IconTile } from '../components/Icons.jsx'
import { StoriesRow } from '../components/Stories.jsx'
import { ActiveFriends } from '../components/ActiveFriends.jsx'
import { FeedPost, FeedComposer } from '../components/Feed.jsx'
import { Catch } from '../components/Catch.jsx'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { useAds, HomeAds, SponsoredPost, feedAdsOf } from '../components/AdsRail.jsx'
import { JobCard } from './Jobs.jsx'
import { SiteNote } from '../components/Notes.jsx'
import { AskHere } from '../components/Asks.jsx'

const day = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric' })
const month = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { month: 'short' })

// A photo that quietly removes itself if it fails to load, leaving the
// drawn fallback (icon or skyline) underneath.
export function Cover({ src, className = 'tile-photo', at }) {
  const [ok, setOk] = useState(true)
  if (!src || !ok) return null
  return <img className={className} src={src} alt="" loading="lazy" decoding="async" style={at ? { objectPosition: at } : undefined} onError={() => setOk(false)} />
}

const TABS = [
  { id: 'foryou', label: 'For You' },
  { id: 'following', label: 'Following' },
  { id: 'nearby', label: 'Nearby' },
]

// A titled row of cards: swipe sideways on phones, a grid on wider screens.
function Row({ title, to, children }) {
  return (
    <section className="home-row">
      <div className="row-head">
        <h2>{title}</h2>
        {to && <Link to={to}>See all <Icon name="arrow" size={13} /></Link>}
      </div>
      <div className="rail">{children}</div>
    </section>
  )
}

export function EventTile({ event }) {
  const c = findCommunity(event.communityId)
  const to = `/event/${event.id}`
  return (
    <div className="tile event-tile card-link" style={{ '--accent': c?.accent ?? 'var(--gold)' }}>
      <div className="tile-top">
        <Cover src={event.cover ?? c?.cover} />
        <span className="tile-date"><b>{day(event.date)}</b>{month(event.date)}</span>
        <Icon name={c?.icon ?? 'calendar'} size={30} />
        <span className="tile-kind">{c ? c.name.split(' ')[0] : event.audience === 'city' ? event.city || 'City' : event.audience === 'public' ? 'Public' : 'Event'}</span>
      </div>
      <div className="tile-body">
        <Link to={to} className="tile-title stretched">{event.title}</Link>
        <span className="tile-meta"><Icon name="clock" size={12} /> {day(event.date)} {month(event.date)} · {event.time}</span>
        {event.venue && <span className="tile-meta"><Icon name="map-pin" size={12} /> {event.venue}</span>}
        <span className="tile-going">
          <span className="tile-faces" aria-hidden="true">{USERS.slice(0, 3).map((u) => <Avatar key={u.id} user={u} size={20} />)}</span>
          {event.attending} going
        </span>
      </div>
      <FavoriteButton className="tile-fav" item={{ kind: 'event', id: event.id, title: event.title, subtitle: `${event.date} · ${event.time}${c ? ` · ${c.name}` : ''}`, href: to }} />
    </div>
  )
}

export function CommunityTile({ community: c }) {
  const { user, profile, joinCommunity } = useApp()
  const navigate = useNavigate()
  const joined = profile.communities.includes(c.id)
  return (
    <div className="tile community-tile card-link" style={{ '--accent': c.accent }}>
      <div className="tile-top"><Icon name={c.icon} size={34} /><Cover src={c.cover} /></div>
      <div className="tile-body">
        <Link to={`/community/${c.id}`} className="tile-title stretched">{c.name}</Link>
        <span className="tile-meta"><Icon name={c.scope === 'global' ? 'globe' : 'map-pin'} size={12} /> {c.memberCount >= 1000 ? `${(c.memberCount / 1000).toFixed(1)}k` : c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}</span>
        <button className={`btn small ${joined ? 'ghost' : 'primary'}`} disabled={joined}
          onClick={() => (user ? joinCommunity(c.id) : navigate('/auth'))}>
          {joined ? <><Icon name="check" size={13} /> Joined</> : 'Join'}
        </button>
      </div>
    </div>
  )
}

export function PersonTile({ person }) {
  const { user, profile, follow } = useApp()
  const navigate = useNavigate()
  const following = (profile.following ?? []).includes(person.id)
  return (
    <div className="tile person-tile card-link">
      <Avatar user={person} size={56} />
      <Link to={`/profile/${person.id}`} className="tile-title stretched">{person.name}</Link>
      <span className="tile-meta">{person.title}</span>
      <button className={`btn small ${following ? 'ghost' : 'primary'}`}
        onClick={() => (user ? follow(person.id, person.name) : navigate('/auth'))}>
        {following ? <><Icon name="check" size={13} /> Following</> : <><Icon name="user-plus" size={13} /> Follow</>}
      </button>
    </div>
  )
}

// The photos come from src/heroPhotos.js: the member's own city and places
// around it, or the world for visitors.

// Cross-fades between photos every few seconds. Each one keeps the slow
// drift. Stays on the first photo for people who prefer reduced motion,
// and while the tab is hidden.
function HeroSlides({ photos, every = 6000 }) {
  const [i, setI] = useState(0)
  // Photos join the page one at a time, just before their turn. Mounting
  // them all (and preloading every one) made phones fetch ~4 MB at once, so
  // the first photo, the page's largest element, took 20+ seconds to show
  // on a slow connection (PageSpeed LCP, Dec 18).
  const [shown, setShown] = useState(1)
  const sig = photos.map((p) => p.src).join()
  useEffect(() => { setI(0); setShown(1) }, [sig])
  useEffect(() => {
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still || photos.length < 2) return
    const t = setInterval(() => {
      if (document.hidden) return
      setI((n) => (n + 1) % photos.length)
    }, every)
    // The next photo starts loading a little before it's needed.
    const ahead = setTimeout(() => setShown((k) => Math.max(k, 2)), Math.max(0, every - 2500))
    return () => { clearInterval(t); clearTimeout(ahead) }
  }, [sig, every]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (i > 0) setShown((k) => Math.min(photos.length, Math.max(k, i + 2))) }, [i, photos.length])
  return (
    <div className="hero-slides" aria-hidden="true">
      {photos.slice(0, shown).map(({ src, at }, n) => (
        <HeroPhoto key={src} src={src} at={at} first={n === 0} className={`hero-x-photo hero-slide${n === i ? ' on' : ''}${n === 0 ? ' first' : ''}`} />
      ))}
    </div>
  )
}

// A hero photo: a lighter copy for phones (-m.jpg, 1080px wide) and the full
// one for bigger screens. The first is fetched straight away and first in
// line; the rest wait their turn.
function HeroPhoto({ src, at, first, className }) {
  const [ok, setOk] = useState(true)
  if (!src || !ok) return null
  const small = /^\/images\/hero\/[a-z0-9-]+\.jpg$/.test(src) ? src.replace(/\.jpg$/, '-m.jpg') : null
  return (
    <img className={className} src={src} srcSet={small ? `${small} 1080w, ${src} 1600w` : undefined} sizes={small ? '100vw' : undefined}
      alt="" loading={first ? 'eager' : 'lazy'} fetchpriority={first ? 'high' : 'low'} decoding={first ? 'sync' : 'async'}
      style={at ? { objectPosition: at } : undefined} onError={() => setOk(false)} />
  )
}

// The map library is big, so it loads only on Home, after the page is up.
const HeroMap = lazy(() => import('../components/HeroMap.jsx'))
const useMode = () => {
  const read = () => (document.documentElement.dataset.mode === 'dark' ? 'dark' : 'light')
  const [mode, setMode] = useState(read)
  useEffect(() => {
    const o = new MutationObserver(() => setMode(read()))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
    return () => o.disconnect()
  }, [])
  return mode
}

// What each tile promises a visitor, instead of a count that only means
// something to members.
const VISITOR_TILES = [
  { to: '/events', icon: 'calendar', label: 'Events', sub: 'Meetups and classes' },
  { to: '/jobs', icon: 'briefcase', label: 'Open jobs', sub: 'Work and services' },
  { to: '/communities', icon: 'users', label: 'Communities', sub: 'Find your people' },
]

// The top of Home: a full-bleed photo, a short line over it, and a glass
// panel of what's on. Signed-out visitors get the brand line, a rotating set
// of photos and the way in; members get a greeting and their city.
// (David, Nov 10: "follow the images sent as examples".)
function Hero({ user, city: homeCity, home, onHome, counts, me }) {
  const city = homeCity || 'your city'
  const photos = user ? heroPhotos(homeCity, user.country) : visitorHeroPhotos()
  // Members get their city's street map behind the hero; the arrow clears the
  // panel away so the map can be seen (and moved) properly.
  // A city we don't know still gets a map: the member's country (David,
  // Dec 3: "what happened to the map?" when the city wasn't found).
  const known = user && homeCity ? findCity(homeCity, user.country) : null
  const place = user ? (known || (user.country ? { ...countryView(user.country), wide: true } : null)) : null
  const [clear, setClear] = useState(false)
  // Scrolled past the map, it shrinks to an icon beside the search bar
  // (Nuel, Nov 28). The top bar listens for this; tapping the icon brings
  // you back up with the map in full view.
  const heroRef = useRef(null)
  useEffect(() => {
    const el = heroRef.current
    if (!place || !el) return
    let last = null
    const check = () => {
      // On a computer the header's map button shows as soon as "See map" has
      // gone under the header. On phones it waits until the whole map has
      // gone, on purpose (David, Dec 24).
      const box = el.getBoundingClientRect()
      const hidden = window.innerWidth < 768 ? box.bottom < 90 : box.top < 14
      if (hidden !== last) { last = hidden; window.__voidajHeroMap = hidden; window.dispatchEvent(new CustomEvent('voidaj:hero-map', { detail: { hidden } })) }
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    const see = () => setClear(true)
    window.addEventListener('voidaj:see-map', see)
    return () => {
      window.removeEventListener('scroll', check)
      window.removeEventListener('voidaj:see-map', see)
      window.__voidajHeroMap = undefined
      window.dispatchEvent(new CustomEvent('voidaj:hero-map', { detail: { hidden: false, gone: true } }))
    }
  }, [place?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  const mode = useMode()
  const navigate = useNavigate()
  // Events with a place, pinned on the map: members' events (placed by the
  // server) and the demo city calendar.
  const [mapEvents, setMapEvents] = useState(() => EVENTS.filter((e) => e.lat != null))
  useEffect(() => {
    if (!place) return
    api.eventsMap().then((evs) => setMapEvents([...evs, ...EVENTS.filter((e) => e.lat != null)])).catch(() => {})
  }, [place?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  // The day and the time of day, never their name (Nuel, Dec 31).
  const today = new Date()
  const hour = today.getHours()
  const weekday = today.toLocaleDateString('en-GB', { weekday: 'long' })
  const dayPart = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
  return (
    <section ref={heroRef} className={`hero-x hero-x-clear${place ? ' hero-x-mapped' : ''}${place && clear ? ' hero-x-see' : ''}`}>
      {place
        ? <Catch at={city} fallback={<HeroSlides photos={photos} />}><Suspense fallback={<HeroSlides photos={photos} />}><HeroMap lon={place.lon} lat={place.lat} zoom={place.wide ? place.zoom : undefined} mode={mode} label={`Map of ${city}`} events={mapEvents} showMe={clear && !home} stay={!!home} onOpenEvent={(e) => navigate(`/event/${e.id}`)} /></Suspense></Catch>
        : <HeroSlides key={photos.map((p) => p.src).join()} photos={photos} />}
      <div className="hero-x-shade" aria-hidden="true" />
      {place && (
        <button type="button" className="hero-x-reveal" aria-pressed={clear} onClick={() => setClear((c) => !c)}
          aria-label={clear ? 'Bring the panel back' : 'See the map clearly'}>
          <Icon name={clear ? 'chevron-down' : 'map'} size={17} /><span>{clear ? 'Back' : 'See map'}</span>
        </button>
      )}
      {place && clear && <Link to={`/map?city=${encodeURIComponent(place.name || city)}`} className="hero-x-locate hero-x-full"><Icon name="compass" size={15} /> Explore the full map</Link>}
      {/* Nuel, Dec 20: people update their location from the map itself. */}
      {place && clear && user && (
        <Link to="/settings/preferences" className="hero-x-locate"><Icon name="map-pin" size={15} /> Update my location</Link>
      )}
      <div className="hero-x-body">
        <span className="hero-x-eyebrow">
          {user ? <><Icon name="map-pin" size={13} /> {placeLabel(homeCity, user.country) || 'Welcome'}</> : <>Connect. Discover. Grow.</>}
        </span>
        {home && <button type="button" className="hero-x-home" onClick={onHome}><span className="hero-x-home-arrow"><Icon name="arrow" size={13} /></span> Back to {home}</button>}
        {user
          ? <h1>{weekday} <em>{dayPart}</em>.</h1>
          : <h1>A new space for <em>people</em>, communities &amp; opportunities.</h1>}
        <p>{user ? `Here’s what’s happening around ${city} today.` : PURPOSE}</p>
        <div className="hero-x-actions">
          {user ? (
            <>
              <Link to="/explore" className="btn primary">Explore {city} <Icon name="arrow" size={15} /></Link>
            </>
          ) : (
            <>
              <Link to="/auth" className="btn primary">Get started <Icon name="arrow" size={15} /></Link>
              <Link to="/auth?mode=login" className="btn glass">Log in</Link>
            </>
          )}
        </div>
      </div>
      <div className="hero-x-side">
        {me}
        {user ? (
          <div className="hero-x-numbers">
          {counts.country && city && (
            <div className="hero-x-scope" role="group" aria-label="What the numbers cover">
              {[['city', city], ['country', counts.country]].map(([id, label]) => <button key={id} type="button" aria-pressed={counts.scope === id} className={counts.scope === id ? 'on' : ''} onClick={() => counts.setScope(id)}>{label}</button>)}
            </div>
          )}
          <nav className="hero-x-stats" aria-label={`What’s on in ${counts.scope === 'country' ? counts.country : city}`}>
            <Link to="/events"><b>{counts.events}</b><span>Events</span></Link>
            <Link to="/jobs"><b>{counts.jobs}</b><span>Open jobs</span></Link>
            <Link to="/communities"><b>{counts.communities}</b><span>Communities</span></Link>
            <Link to="/businesses"><b>{counts.businesses ?? '–'}</b><span>Businesses</span></Link>
          </nav>
          </div>
        ) : (
          <nav className="hero-x-stats hero-x-tiles" aria-label="What you can do on VOIDAJ">
            {VISITOR_TILES.map((t) => (
              <Link key={t.to} to={t.to}><Icon name={t.icon} size={20} /><b>{t.label}</b><span>{t.sub}</span></Link>
            ))}
          </nav>
        )}
      </div>
    </section>
  )
}

// "Your Space": you, your numbers and your citizen level.
function YourSpace({ inHero = false }) {
  const { user, profile } = useApp()
  const [j, setJ] = useState(null)
  useEffect(() => { api.journey('me').then(setJ).catch(() => {}) }, [user?.id])
  return (
    <section className={inHero ? 'hero-x-me' : 'card home-side-card ys-card'}>
      <Link to="/profile/me" className="ys-me">
        <Avatar user={user} size={44} />
        <span><b>{user.name}</b><em>View profile</em></span>
      </Link>
      <div className="ys-stats">
        {/* Nuel, Nov 28: connections and followers only. */}
        <Link to="/profile/me"><b>{profile.connections.length}</b><span>Connections</span></Link>
        <Link to="/profile/me"><b>{profile.followerCount ?? 0}</b><span>Followers</span></Link>
      </div>
      {j && (
        <Link to="/badges" className="ys-level">
          <span><b>{j.level.name}</b>{j.next && <em>{j.toNext} pts to {j.next.name}</em>}</span>
          <span className="lv-bar"><span style={{ width: `${Math.max(4, j.progress)}%` }} /></span>
        </Link>
      )}
    </section>
  )
}

// A compact row for the side column: face, name, Follow.
function SidePerson({ person }) {
  const { user, profile, follow } = useApp()
  const navigate = useNavigate()
  const following = (profile.following ?? []).includes(person.id)
  return (
    <div className="side-person">
      <Link to={`/profile/${person.id}`} className="people-row">
        <Avatar user={person} size={40} />
        <span><b>{person.name}</b><em>{person.title}</em></span>
      </Link>
      <button className={`btn small ${following ? 'ghost' : 'primary'}`} onClick={() => (user ? follow(person.id, person.name) : navigate('/auth'))}>
        {following ? 'Following' : 'Follow'}
      </button>
    </div>
  )
}

export default function Home() {
  const { user, profile, loading, place, setPlace } = useApp()
  // null until the hero says there's a map; then whether it's scrolled away.
  const [mapAway, setMapAway] = useState(null)
  useEffect(() => {
    const on = (e) => setMapAway(e.detail?.gone ? null : !!e.detail?.hidden)
    // The hero may have spoken before this listener was added.
    if (window.__voidajHeroMap !== undefined) setMapAway(!!window.__voidajHeroMap)
    window.addEventListener('voidaj:hero-map', on)
    return () => window.removeEventListener('voidaj:hero-map', on)
  }, [])
  // Back from a post: the same posts, in the same place (Jan 2).
  const visit = useLocation().key
  const navType = useNavigationType()
  const [back] = useState(() => (navType === 'POP' ? keptHome(visit, user?.id) : null))
  const [tab, setTab] = useState(back?.tab || 'foryou')
  const [feed, setFeed] = useState(back?.feed || null)
  // Older posts, loaded as you reach the end. `next` is where they carry on.
  const [older, setOlder] = useState(back?.older || [])
  const [next, setNext] = useState(back?.next || null)
  const [moreState, setMoreState] = useState('')
  const allAds = useAds()
  const [jobs, setJobs] = useState([])
  const [madeEvents, setMadeEvents] = useState([])
  const { all: communities } = useCommunities()

  // Tapping Home while on Home goes to the top and loads the newest posts,
  // like Instagram and TikTok (Nuel, Dec 3). App.jsx sends the signal.
  const [fresh, setFresh] = useState(0)
  // What you'd already seen when this feed loaded: new posts go first, then
  // a line, then the rest (David, Dec 3, like Instagram).
  const [seen, setSeen] = useState(() => back?.seen || seenSnapshot())
  const feedBox = useRef(null)
  const moreBox = useRef(null)
  useEffect(() => watchSeen(feedBox.current), [feed])
  useEffect(() => {
    const on = () => setFresh((n) => n + 1)
    window.addEventListener('voidaj:home-refresh', on)
    return () => window.removeEventListener('voidaj:home-refresh', on)
  }, [])
  // A failed load used to set the feed to an empty list, so a server blip
  // looked like "Nothing here yet" with no way to try again. And a slow,
  // older answer (from the last tab, or from before a post was made) could
  // land after a newer one and overwrite it. Now each load has a number and
  // only the newest counts, posts made here are kept, and a failure says so.
  const [feedError, setFeedError] = useState('')
  const [retry, setRetry] = useState(0)
  const loadNo = useRef(0)
  const postedHere = useRef([])
  const freshDone = useRef(0)
  const returning = useRef(!!back)
  const latest = useRef(null)
  latest.current = { key: visit, userId: user?.id, tab, feed, older, next, seen }
  useLayoutEffect(() => {
    const stop = back ? returnTo(feedBox.current, back.place) : null
    return () => { stop?.(); if (latest.current.feed) keepHome({ ...latest.current, place: placeNow(feedBox.current) }) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Not until we know who's signed in: loading once as a visitor and again as
  // you showed the feed, blanked it, and showed it again (Dec 28).
  useEffect(() => {
    if (loading) return
    const n = ++loadNo.current
    // Tapping Home keeps the posts up while new ones load. Changing tab never
    // does: they'd be the last tab's posts under this tab's name.
    const refresh = fresh !== freshDone.current
    freshDone.current = fresh
    setMoreState('')
    if (returning.current && !refresh && !retry && tab === back.tab && user?.id === back.userId) {
      // The posts are already up. This only brings their counts up to date
      // and takes out any that have gone. If it fails, they stay as they were.
      const had = [...back.feed, ...back.older]
      const oldest = Math.min(...had.map((p) => Number(p.createdAt)))
      ;(async () => {
        const got = []; let from = ''; let edge = Infinity
        for (let i = 0; i < 5; i++) {
          const d = await api.feed(tab, from, 60)
          got.push(...d.posts); from = d.next
          edge = from ? Number(from.split('_')[0]) : -Infinity
          if (!from || edge < oldest) break
        }
        if (n !== loadNo.current) return
        setFeed((f) => f && freshen(f, got, edge)); setOlder((o) => freshen(o, got, edge))
      })().catch(() => {})
      return
    }
    returning.current = false
    setSeen(seenSnapshot())
    setFeedError('')
    if (!refresh) { setFeed(null); setOlder([]); setNext(null) }
    api.feed(tab)
      .then((d) => {
        if (n !== loadNo.current) return
        const ids = new Set(d.posts.map((p) => p.id))
        const mine = postedHere.current.filter((p) => !ids.has(p.id))
        setFeed([...mine, ...d.posts]); setOlder([]); setNext(d.next || null)
      })
      .catch((e) => {
        if (n !== loadNo.current) return
        setFeedError(e.message || 'Couldn’t load posts.')
        if (!refresh) setFeed(null)
      })
  }, [tab, user?.id, loading, fresh, retry])
  // Home used to stop at 30 posts with nothing leading to the rest (Jan 2).
  const loadOlder = () => {
    if (!next || moreState === 'busy') return
    const n = loadNo.current
    setMoreState('busy')
    api.feed(tab, next)
      .then((d) => {
        if (n !== loadNo.current) return
        const { feed: f, older: o } = latest.current
        const ids = new Set([...(f || []), ...o].map((p) => p.id))
        setOlder([...o, ...d.posts.filter((p) => !ids.has(p.id))]); setNext(d.next || null); setMoreState('')
      })
      .catch(() => { if (n === loadNo.current) setMoreState('failed') })
  }
  useEffect(() => {
    if (!next || moreState || !moreBox.current || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) loadOlder() }, { rootMargin: '900px' })
    io.observe(moreBox.current)
    return () => io.disconnect()
  }, [next, moreState, feed === null]) // eslint-disable-line react-hooks/exhaustive-deps
  // Services aren't jobs, and the row says “Jobs near you” (Nuel, Dec 28).
  useEffect(() => { api.listJobs().then((l) => setJobs(l.filter((j) => j.kind !== 'service'))).catch(() => setJobs([])) }, [user?.id])
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10)
    api.listEvents().then((list) => setMadeEvents(list.filter((e) => e.date >= today))).catch(() => {})
  }, [])


  // Events members have planned come first, then the city calendar.
  const allEvents = [...madeEvents, ...[...EVENTS].sort((a, b) => a.date.localeCompare(b.date))]
  const people = USERS.filter((u) => u.id !== profile.id && !(profile.following ?? []).includes(u.id)).slice(0, 8)
  const trending = communities.filter((c) => c.trending || c.scope === 'global' || c.cover).slice(0, 8)
  // For visitors: communities that aren't tied to one city, so the page
  // doesn't read as a Lagos site. Global ones first, then any whose name
  // doesn't mention a city.
  const CITY_WORDS = /lagos|abuja|ibadan|kano|enugu|kaduna|port harcourt|benin/i
  const visitorCommunities = [
    ...communities.filter((c) => c.scope === 'global' && c.cover),
    ...communities.filter((c) => c.scope !== 'global' && c.cover && !CITY_WORDS.test(c.name)),
  ].slice(0, 4)
  // A place picked on Explore → Places (Lagos, Ibadan, Abuja…) shows here
  // until the member goes back to their own city (Nuel, Nov 27: "Places is
  // not working properly" — Home used to ignore the choice).
  // A small typo in the profile city ("Totonto") still shows the right
  // city, spelled properly (David, Dec 3).
  const typed = place || profile.city || ''
  const city = (typed && findCity(typed, user?.country || profile.country)?.name) || typed
  const countryCode = findCity(city, user?.country || profile.country)?.country || user?.country || profile.country || 'NG'
  // The fourth box on the Home card: businesses in this city (Nuel, Nov 28).
  const [bizCount, setBizCount] = useState(null)
  // The numbers cover this city or the whole country, whichever you picked
  // (Nuel, Dec 26), and always count what's really there.
  const [scope, setScopeState] = useState(() => { try { return localStorage.getItem('voidaj-home-scope') === 'country' ? 'country' : 'city' } catch { return 'city' } })
  const setScope = (v) => { setScopeState(v); try { localStorage.setItem('voidaj-home-scope', v) } catch { /* private window */ } }
  useEffect(() => {
    if (!user) return
    api.businessCount(city, countryCode).then(setBizCount).catch(() => setBizCount(null))
  }, [user?.id, city]) // eslint-disable-line react-hooks/exhaustive-deps
  const inScope = (x) => (scope === 'country' ? (x.country || 'NG') === countryCode : samePlace(x.city, city, countryCode))
  const homeName = (profile.city && findCity(profile.city, user?.country || profile.country)?.name) || profile.city || ''
  const away = !!homeName && city.toLowerCase() !== homeName.toLowerCase()
  const row = eventsRow(allEvents, { city, country: findCity(city, user?.country || profile.country)?.country || user?.country || 'NG', away })
  const here = { ...row, events: row.events.slice(0, 8) }
  // The server picks Nearby's posts. This also keeps a post made here that
  // isn't local from showing on that tab.
  const fits = (p) => tab !== 'nearby' || p.audience === 'city' || (p.community && findCommunity(p.community.id)?.scope !== 'global')
  const shown = feed && feed.filter(fits)
  const shownOlder = older.filter(fits)

  // Events, people and jobs sit between posts rather than above them.
  // The rows that sit after post n. With only a few posts, the rows
  // further down would never show, so any not reached go after the last
  // post (events in the feed, Nuel, Dec 3).
  const rowsAfter = (n) => [
    n === 1 && here.events.length > 0 && <div key="events" className="feed-inline"><Row title={here.title} to="/events">{here.events.map((e) => <EventTile key={e.id} event={e} />)}</Row></div>,
    n === 1 && here.empty && (
      <section key="events" className="home-row feed-inline">
        <div className="row-head"><h2>{here.title}</h2><Link to="/events">All events <Icon name="arrow" size={13} /></Link></div>
        <p className="meta-dim">{here.empty} <Link to="/add">Be the first to plan something</Link>.</p>
      </section>),
    n === 3 && people.length > 0 && <div key="people" className="feed-inline"><Row title="People to follow" to="/explore?type=people">{people.map((u) => <PersonTile key={u.id} person={u} />)}</Row></div>,
    n === 5 && jobs.length > 0 && (
      <section key="jobs" className="home-row feed-inline">
        <div className="row-head"><h2>Jobs near you</h2><Link to="/jobs">See all <Icon name="arrow" size={13} /></Link></div>
        <div className="card-grid two">{jobs.slice(0, 2).map((j) => <JobCard key={j.id} job={j} />)}</div>
      </section>),
  ].filter(Boolean)
  // A small squiggly line where posts you've already seen start (David, Jan 2).
  const seenLine = (id, words) => (
    <div key={`line-${id}`} className="feed-seen-line" role="separator" aria-label={words}><i aria-hidden="true" /><span>{words}</span><i aria-hidden="true" /></div>
  )
  const feedAds = feedAdsOf(allAds)
    // Paying members see half as many.
    const gap = user?.planGives?.fewerAds ? 16 : 8
  const weave = (all, more) => {
    const unseen = all.filter((p) => !seen.has(p.id))
    const old = all.filter((p) => seen.has(p.id))
    // Older posts stay below in their own order, so nothing above them moves
    // as they load.
    const list = [...unseen, ...old, ...more]
    const was = (n) => seen.has(list[n].id)
    return [
      ...list.flatMap((p, n) => [
        ...(was(n) && (n === 0 || !was(n - 1)) ? [seenLine(p.id, 'Posts you’ve already seen')] : []),
        ...(n > 0 && !was(n) && was(n - 1) ? [seenLine(p.id, 'Older posts you haven’t seen')] : []),
        <FeedPost key={`${p.id}:${p.rev || 0}`} post={p} onDeleted={() => { postedHere.current = postedHere.current.filter((x) => x.id !== p.id) }} onLoomed={(np) => np.audience !== 'community' && setFeed((f) => [np, ...(f || [])])} />,
        ...rowsAfter(n),
        // A sponsored post after the 4th post, then every 8th.
        ...(feedAds.length && n >= 3 && (n - 3) % gap === 0 ? [<SponsoredPost key={`sp-${n}`} ad={feedAds[((n - 3) / gap) % feedAds.length]} />] : []),
      ]),
      ...[1, 3, 5].filter((n) => n >= list.length).flatMap(rowsAfter),
    ]
  }

  // After every hook (an early return above them crashed Home for new accounts).
  if (user && !loading && !profile.onboarded) return <Navigate to="/welcome" replace />
  return (
    <div className="page home2 home3">
      <SiteNote place="home" />
      <AskHere place="home" />
      {/* At the top of Home, so it's easy to find (David, Jan 2). */}
      <Link to="/report" state={{ from: '/home' }} className="report-strip">
        <Icon name="flag" size={15} />
        <span>Something not working?</span>
        <b>Report a problem</b>
      </Link>
      <Hero user={user} city={city} home={away ? profile.city : null} onHome={() => setPlace(null)} me={user ? <YourSpace inHero /> : null} counts={{
        scope, setScope, country: countryName(countryCode),
        events: allEvents.filter((e) => (scope === 'country' ? e.format !== 'online' && inScope(e) : eventInCity(e, city, countryCode))).length,
        jobs: jobs.filter(inScope).length,
        communities: communities.filter((c) => c.scope !== 'global' && inScope(c)).length,
        businesses: bizCount?.[scope],
      }} />

      {/* Visitors who aren't signed in get a short tour, not the whole feed
          (Nuel, Nov 18: "limited things… the rest should only be for people
          who have… created a page already"). */}
      {!user && !loading ? <Landing communities={visitorCommunities} /> : <>

      {/* Phones only: on larger screens the header search does this. */}
      {/* Nuel, Dec 6: "Delete search" — no search bar on Home; the search
          icon in the top bar opens Explore. */}

      <div className="home-body">
        <div className="home-main">
          <StoriesRow />
          <ActiveFriends />

          {/* Phones have no room for the adverts rail, so the adverts (and
              Advertise) sit in the page here (Nuel, Nov 28: "I can't seem to
              have a way to put this on mobile"). */}
          <div className="home-ads-phone"><HomeAds max={3} /></div>

          <div className="feed-tabs" role="tablist" aria-label="Feed">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
            ))}
          </div>

          <FeedComposer onPosted={(p) => { postedHere.current = [p, ...postedHere.current].slice(0, 10); setFeed((f) => [p, ...(f || []).filter((x) => x.id !== p.id)]) }} />

          <div className={`feed-list${back ? '' : ' stagger'}`} ref={feedBox}>
            {shown === null && !feedError && [0, 1].map((n) => <div key={n} className="card feed-post skeleton" aria-hidden="true" />)}
            {shown === null && feedError && (
              <div className="card feed-empty feed-error" role="alert">
                <IconTile name="x" tone="grad" size={52} />
                <strong>Couldn’t load posts</strong>
                <span className="meta-dim">{feedError}</span>
                <button type="button" className="btn primary" onClick={() => setRetry((r) => r + 1)}>Try again</button>
              </div>
            )}
            {shown && shown.length === 0 && (
              <div className="card feed-empty">
                <IconTile name={tab === 'following' ? 'user-plus' : 'sparkle'} tone="grad" size={52} />
                <strong>{tab === 'following' ? 'Follow people to see their posts here' : 'Nothing here yet'}</strong>
                <span className="meta-dim">{tab === 'following' ? 'Here are a few people in your city to start with.' : 'Be the first to post something for your city.'}</span>
              </div>
            )}
            {shown && shown.length === 0 && tab === 'following' && people.length > 0 && (
              <Row title="People to follow" to="/explore?type=people">{people.map((u) => <PersonTile key={u.id} person={u} />)}</Row>
            )}
            {shown && weave(shown, shownOlder)}
          </div>
          {shown && next && (
            <div className="feed-more" ref={moreBox}>
              {moreState === 'failed' && <span className="meta-dim" role="alert">Couldn’t load older posts.</span>}
              <button type="button" className="btn small" disabled={moreState === 'busy'} onClick={loadOlder}>{moreState === 'busy' ? 'Loading older posts…' : moreState === 'failed' ? 'Try again' : 'Show older posts'}</button>
            </div>
          )}
        </div>

        {/* Wide screens: what's around you sits beside the feed — Nuel's
            "Hybrid Experience" desktop concept (Nov 3): your space, your city
            on a map, then what's coming up and quick opportunities. */}
        <aside className="home-aside">
          {people.length > 0 && (
            <section className="card home-side-card">
              <div className="row-head"><h2>People to follow</h2><Link to="/explore?type=people">See all <Icon name="arrow" size={13} /></Link></div>
              {people.slice(0, 5).map((u) => <SidePerson key={u.id} person={u} />)}
            </section>
          )}
          {jobs.length > 0 && (
            <section className="card home-side-card">
              <div className="row-head"><h2>Jobs near you</h2><Link to="/jobs">See all <Icon name="arrow" size={13} /></Link></div>
              <div className="stack">{jobs.slice(0, 3).map((j) => <JobCard key={j.id} job={j} />)}</div>
            </section>
          )}
          {trending.length > 0 && (
            <section className="card home-side-card">
              <div className="row-head"><h2>Trending communities</h2><Link to="/communities">See all <Icon name="arrow" size={13} /></Link></div>
              <div className="home-side-comms">{trending.slice(0, 4).map((c) => <CommunityTile key={c.id} community={c} />)}</div>
            </section>
          )}
        </aside>
      </div>
      </>}
    </div>
  )
}

// What a visitor sees: what VOIDAJ is for, what they can do on it, a taste
// of the communities, why it's safe, and the way in. Nothing personal.
const PILLARS = [
  { icon: 'users', tone: 'violet', title: 'People', sub: 'Your profile, your VOIDAJ ID, and people near you worth knowing.' },
  { icon: 'community', tone: 'teal', title: 'Communities', sub: 'Groups for what you care about, near you or across Africa.' },
  { icon: 'briefcase', tone: 'orange', title: 'Opportunities', sub: 'Quick jobs, services, events and businesses in one place.' },
]
const DOING = [
  { icon: 'briefcase', title: 'Find work or hire help', sub: 'Plumbers, tutors, designers, movers. Post a job in a minute.' },
  { icon: 'hand-coins', title: 'Offer your services', sub: 'Show what you do, photos of past work and when you’re free.' },
  { icon: 'calendar', title: 'Go to events', sub: 'Meetups, classes and gatherings happening near you.' },
  { icon: 'store', title: 'Grow a business', sub: 'A page for your business that people can follow and message.' },
]
const TRUST = [
  { icon: 'badge-check', title: 'Real IDs, checked by a person', sub: 'Verified members have had their ID looked at by the VOIDAJ team.' },
  { icon: 'shield', title: '16 and over, with moderators', sub: 'Every community has moderators, and anything can be reported.' },
  { icon: 'lock', title: 'Your data stays yours', sub: 'No selling your data. Download or delete it any time.' },
]

function Landing({ communities }) {
  return (
    <div className="landing">
      <section className="landing-pillars">
        {PILLARS.map((p) => (
          <div key={p.title} className="card landing-pillar">
            <IconTile name={p.icon} tone={p.tone} size={44} />
            <b>{p.title}</b>
            <span>{p.sub}</span>
          </div>
        ))}
      </section>

      <section className="landing-block">
        <h2>What you can do on VOIDAJ</h2>
        <div className="landing-doing">
          {DOING.map((d) => (
            <div key={d.title} className="landing-do">
              <Icon name={d.icon} size={20} />
              <span><b>{d.title}</b><em>{d.sub}</em></span>
            </div>
          ))}
        </div>
      </section>

      {communities.length > 0 && (
        <section className="landing-block">
          <h2>Communities to join</h2>
          <div className="landing-comms">
            {communities.slice(0, 4).map((c) => (
              <div key={c.id} className="landing-comm" style={c.cover ? { '--img': `url(${c.cover})` } : undefined}>
                <b>{c.name}</b>
                <span>{c.memberCount ? `${c.memberCount.toLocaleString()} ${c.memberCount === 1 ? 'member' : 'members'}` : c.tagline || ''}</span>
              </div>
            ))}
          </div>
          <p className="meta-dim">Sign up to see what they’re talking about and join in.</p>
        </section>
      )}

      <section className="landing-block">
        <h2>Built to be trusted</h2>
        <div className="landing-trust">
          {TRUST.map((t) => (
            <div key={t.title} className="landing-do">
              <Icon name={t.icon} size={20} />
              <span><b>{t.title}</b><em>{t.sub}</em></span>
            </div>
          ))}
        </div>
      </section>

      <section className="card landing-cta">
        <div>
          <h2>Step into VOIDAJ</h2>
          <p>Free to join. Takes a minute. Sign up with your email, Google or Apple.</p>
        </div>
        <div className="hero-x-actions">
          <Link to="/auth" className="btn primary">Create your account <Icon name="arrow" size={15} /></Link>
          <Link to="/auth?mode=login" className="btn ghost">Log in</Link>
        </div>
      </section>
    </div>
  )
}
