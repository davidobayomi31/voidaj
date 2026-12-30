// Events — screen 8 of Nuel's mockup: Upcoming · Trending · My Events,
// big photo cards with the date, place and a Join button. Join is a real
// RSVP; My Events is everything you've joined.
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { EVENTS, SHOW_DEMO_EVENTS } from '../data/seed.js'
import { findCommunity } from '../communities.js'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon, IconTile } from '../components/Icons.jsx'
import { Avatar, EventPhoto } from '../components/bits.jsx'
import { categoryOf, tagOf } from '../categories.js'
import { CategoryChips, CategoryTag } from '../components/Categories.jsx'
import { ReachChips, useReach } from '../components/Reach.jsx'
import { eventTimeLabel, inReach } from '../countries.js'
import { SiteNote } from '../components/Notes.jsx'
import { Slider } from '../components/Slider.jsx'
import { AskHere } from '../components/Asks.jsx'

// Going, Interested, or waiting for a place, as one label for a button.
export const rsvpLabel = (st) => (st === 'waitlist' ? 'Waitlist' : st === 'going' ? 'Going' : st === 'requested' ? 'Requested' : 'Join')

const TABS = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'trending', label: 'Trending' },
  { id: 'mine', label: 'My Events' },
]
const dayOf = (d) => new Date(d + 'T00:00:00')

function EventBig({ event, status, count, onJoin, onInterested, focused }) {
  const c = findCommunity(event.communityId)
  const d = dayOf(event.date)
  const today = d.toDateString() === new Date().toDateString()
  const cover = event.cover ?? c?.cover
  const going = status === 'going' || status === 'waitlist' || status === 'requested'
  const full = event.capacity && count >= event.capacity
  const when = eventTimeLabel(event)
  return (
    <article id={`event-${event.id}`} className={`ev-card card-link${focused ? ' ev-focused' : ''}`} style={{ '--accent': c?.accent ?? '#3B82F6' }}>
      <Link to={`/event/${event.id}`} className="ev-photo" aria-label={event.title}>
        {cover ? <EventPhoto src={cover} fit={event.cover && event.coverFit} lazy /> : <span className="ev-photo-fallback"><Icon name="calendar" size={36} /></span>}
        <span className="ev-date"><b>{d.toLocaleDateString('en-GB', { day: 'numeric' })}</b>{d.toLocaleDateString('en-GB', { month: 'short' })}</span>
        {today && <span className="ev-live">TODAY</span>}
      </Link>
      <button className={`ev-interest${status === 'interested' ? ' on' : ''}`} onClick={onInterested} aria-pressed={status === 'interested'} aria-label="Interested" title={status === 'interested' ? 'Interested' : 'Mark as interested'}><Icon name="star" size={16} /></button>
      <div className="ev-body">
        <div className="ev-text">
          <span className="ev-tags"><CategoryTag id={tagOf(event)} />{event.format && event.format !== 'in-person' && <span className="cat-tag plain">{event.format === 'online' ? 'Online' : 'Hybrid'}</span>}</span>
          <Link to={`/event/${event.id}`} className="ev-title"><b>{event.title}</b></Link>
          <span><Icon name="clock" size={12} /> {d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}{when.local ? ` · ${when.local}` : ''}{when.yours ? ` (${when.yours})` : ''}</span>
          {event.venue && <span><Icon name={event.format === 'online' ? 'monitor' : 'map-pin'} size={12} /> {event.venue}</span>}
          <em>{count} going{event.capacity ? ` of ${event.capacity}` : ''} · {c ? c.name : event.audience === 'city' ? event.city || 'City' : 'Public'}</em>
        </div>
        {event.host && <Link to={`/chats?dm=${event.host}&event=${event.id}`} className="btn ghost small icon-only" aria-label="Message the host"><Icon name="message-circle" size={15} /></Link>}
        <button className={`btn small ${going ? 'ghost ev-going' : 'primary'}`} onClick={onJoin}>
          {going ? <><Icon name={status === 'going' ? 'check' : 'clock'} size={13} /> {rsvpLabel(status)}</> : status === 'invited' ? 'You’re invited' : event.inviteOnly ? 'Ask to join' : full ? 'Join waitlist' : 'Join'}
        </button>
      </div>
    </article>
  )
}

// A small card for the rows on Upcoming (Nuel, Dec 3: "new arrangement for
// event just the way explore is ... new event, upcoming, Hot, You might
// like, Friends are going").
function EventMini({ event, count, friends }) {
  const c = findCommunity(event.communityId)
  const d = dayOf(event.date)
  const cover = event.cover || c?.cover
  return (
    <Link to={`/event/${event.id}`} className="ev-mini card-link">
      <span className="ev-mini-photo">
        {cover ? <img src={cover} alt="" loading="lazy" /> : <Icon name="calendar" size={26} />}
        <span className="ev-date"><b>{d.toLocaleDateString('en-GB', { day: 'numeric' })}</b>{d.toLocaleDateString('en-GB', { month: 'short' })}</span>
      </span>
      <span className="ev-mini-text">
        <b>{event.title}</b>
        <em>{event.venue || (event.format === 'online' ? 'Online' : c?.name || 'Public')}</em>
        {friends?.length
          ? <span className="ev-mini-friends"><span className="ev-mini-faces">{friends.slice(0, 3).map((u) => <Avatar key={u.id} user={u} size={20} />)}</span>{friends[0].name.split(' ')[0]}{friends.length > 1 ? ` +${friends.length - 1}` : ''} going</span>
          : <span>{count} going</span>}
      </span>
    </Link>
  )
}

function EventRow({ icon, tone, title, events, count, friends }) {
  if (!events.length) return null
  return (
    <section className="section ev-row">
      <div className="row-head"><h2><span className={`xp-head-tile ${tone}`}><Icon name={icon} size={15} /></span> {title}</h2></div>
      <Slider className="ev-cards" label={title}>{events.map((e) => <EventMini key={e.id} event={e} count={count(e)} friends={friends?.[e.id]} />)}</Slider>
    </section>
  )
}

export default function Events() {
  const { user, profile } = useApp()
  const [reach, setReach] = useReach()
  // Events you host (or co-host) count as yours too.
  const [hosting, setHosting] = useState([])
  useEffect(() => { if (user) api.myHosting().then((es) => setHosting(es.map((e) => e.id))).catch(() => {}) }, [user?.id])
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'upcoming'
  const setTab = (t) => setParams((p) => { t === 'upcoming' ? p.delete('tab') : p.set('tab', t); return p }, { replace: true })
  // ?event=<id> (a new event, or a link from Explore) scrolls to that card.
  const focus = params.get('event')
  const [made, setMade] = useState([])
  const [rsvps, setRsvps] = useState({ counts: {}, mine: [], status: {}, friends: {} })
  const category = params.get('category') || ''
  const setCategory = (v) => setParams((p) => { v ? p.set('category', v) : p.delete('category'); return p }, { replace: true })

  useEffect(() => { api.listEvents().then(setMade).catch(() => {}) }, [])
  useEffect(() => { api.listRsvps().then(setRsvps).catch(() => {}) }, [user?.id])

  const today = new Date().toISOString().slice(0, 10)
  const all = useMemo(() => [...made, ...EVENTS.filter((e) => !made.some((m) => m.id === e.id))], [made])
  const count = (e) => (e.attending ?? 0) + (rsvps.counts[e.id] ?? 0)
  const byDate = (a, b) => a.date.localeCompare(b.date)
  // Real upcoming events first; the demo calendar stays after them, even
  // though its dates have passed, until SHOW_DEMO_EVENTS is switched off.
  const demoIds = new Set(EVENTS.map((e) => e.id))
  const real = all.filter((e) => !demoIds.has(e.id) && e.date >= today).sort(byDate)
  const demo = SHOW_DEMO_EVENTS ? all.filter((e) => demoIds.has(e.id)).sort(byDate) : []
  const upcoming = [...real, ...demo]
  const list = {
    upcoming,
    trending: [...upcoming].sort((a, b) => count(b) - count(a)),
    mine: all.filter((e) => rsvps.mine.includes(e.id) || hosting.includes(e.id)).sort((a, b) => a.date.localeCompare(b.date)),
  }[tab].filter((e) => inReach(e, reach, user))
  const shown = category ? list.filter((e) => categoryOf(e) === category) : list
  const catCounts = list.reduce((m, e) => { const k = categoryOf(e); m[k] = (m[k] || 0) + 1; return m }, {})
  // The rows above the full list on Upcoming, like Explore.
  const rows = (() => {
    if (tab !== 'upcoming' || category || focus) return null
    const near = upcoming.filter((e) => inReach(e, reach, user))
    const newest = near.filter((e) => e.createdAt && !demoIds.has(e.id)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10)
    const hot = [...near].filter((e) => count(e) > 0).sort((a, b) => count(b) - count(a)).slice(0, 10)
    const friendsGoing = near.filter((e) => rsvps.friends?.[e.id]?.length).slice(0, 10)
    // You might like: the kinds of events you've joined or starred, and your interests.
    const liked = new Set([
      ...all.filter((e) => rsvps.status?.[e.id]).map(categoryOf),
      ...(profile.interests || []).map((t) => String(t).toLowerCase()),
    ])
    const seen = new Set([...newest, ...hot, ...friendsGoing].map((e) => e.id))
    const mightLike = near.filter((e) => !rsvps.status?.[e.id] && !seen.has(e.id)
      && (liked.has(categoryOf(e)) || [...liked].some((t) => `${e.title} ${e.category || ''}`.toLowerCase().includes(t)))).slice(0, 10)
    return { newest, hot, friendsGoing, mightLike }
  })()

  const found = !!focus && shown.some((e) => e.id === focus)
  useEffect(() => {
    if (found) document.getElementById(`event-${focus}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [found, focus])

  // Going and Interested are one answer each; the server decides whether
  // Going is a place or the waitlist, so the list is re-read after.
  const answer = async (e, status) => {
    if (!user) return navigate('/auth')
    const was = rsvps.status?.[e.id]
    const same = was === status || (status === 'going' && (was === 'waitlist' || was === 'requested'))
    const goingBefore = was === 'going'
    // A ticketed event: Going is what a ticket gives you, so go and get one.
    if (e.paid && status === 'going' && !['going', 'waitlist'].includes(was)) return navigate(`/event/${e.id}#tickets`)
    // Invite-only events: the server turns Going into a request.
    if (e.inviteOnly && status === 'going' && was !== 'invited') {
      try { await api.rsvp(e.id, { status }) } catch { /* re-read below */ }
      return api.listRsvps().then(setRsvps).catch(() => {})
    }
    setRsvps((r) => ({
      ...r,
      counts: { ...r.counts, [e.id]: (r.counts[e.id] ?? 0) + (goingBefore ? -1 : 0) + (!same && status === 'going' ? 1 : 0) },
      mine: !same && status === 'going' ? [...r.mine.filter((x) => x !== e.id), e.id] : r.mine.filter((x) => x !== e.id),
      status: { ...r.status, [e.id]: same ? undefined : status },
    }))
    try { await api.rsvp(e.id, { status }) } catch { /* re-read below */ }
    api.listRsvps().then(setRsvps).catch(() => {})
  }

  return (
    <div className="page ev-page">
      <header className="page-head">
        <h1>Events</h1>
        <p className="meta-dim">Discover, create and manage events.</p>
      </header>
      <SiteNote place="events" />
      <AskHere place="events" />
      <div className="seg float-bar" role="tablist">
        {TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}{t.id === 'mine' && rsvps.mine.length > 0 ? ` (${rsvps.mine.length})` : ''}</button>)}
      </div>
      {user && tab === 'mine' && <Link to="/tickets" className="btn ghost small ev-tickets-link"><Icon name="ticket" size={14} /> My tickets</Link>}
      <ReachChips value={reach} onChange={setReach} me={user} />
      <CategoryChips value={category} onChange={setCategory} counts={catCounts} />

      {rows && (
        <>
          <EventRow icon="sparkle" tone="pick" title="New events" events={rows.newest} count={count} />
          <EventRow icon="zap" tone="trend" title="Hot" events={rows.hot} count={count} />
          <EventRow icon="users" tone="place" title="Friends are going" events={rows.friendsGoing} count={count} friends={rsvps.friends} />
          <EventRow icon="heart" tone="pop" title="You might like" events={rows.mightLike} count={count} />
          {(rows.newest.length + rows.hot.length + rows.friendsGoing.length + rows.mightLike.length > 0) && (
            <div className="row-head ev-all-head"><h2><span className="xp-head-tile"><Icon name="calendar" size={15} /></span> All upcoming</h2></div>
          )}
        </>
      )}
      {shown.length === 0 ? (
        <div className="card feed-empty">
          <IconTile name="calendar" tone="pink" size={52} />
          <strong>{category ? 'No events in this category yet' : tab === 'upcoming' ? 'Be the first to host one' : 'No events yet'}</strong>
          <span className="meta-dim">{category ? 'Be the first: create one, or try another category.' : tab === 'upcoming' ? 'A meetup, a class, a party: anything people nearby would come to.' : 'Tap Join on an event and it shows up here.'}</span>
          <span className="composer-foot">
            {(category || tab !== 'upcoming') && <button className="btn ghost small" onClick={() => (category ? setCategory('') : setTab('upcoming'))}>{category ? 'Show all categories' : 'See upcoming events'}</button>}
            <Link to="/events/new" className="btn primary small">Create an event</Link>
          </span>
        </div>
      ) : (
        <div className="ev-list stagger">
          {shown.map((e) => <EventBig key={e.id} event={e} status={rsvps.status?.[e.id]} count={count(e)} onJoin={() => answer(e, 'going')} onInterested={() => answer(e, 'interested')} focused={e.id === focus} />)}
        </div>
      )}

      <Link to={user ? '/events/new' : '/auth'} className="card cm-create card-link">
        <IconTile name="plus" tone="pink" size={44} />
        <span><b>Create an event</b><em>Plan a meetup, class or gathering — for everyone, your city or a community</em></span>
        <Icon name="chevron-right" size={20} />
      </Link>
    </div>
  )
}
