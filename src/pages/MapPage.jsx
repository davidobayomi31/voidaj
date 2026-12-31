// The map (Nuel, Dec 25): what's on around a place, not directions. Events,
// communities, jobs, services and businesses come from what's already on
// VOIDAJ (server/map.js); only what's in view is loaded, again each time the
// map stops moving. Tap a marker for its card and what you can do.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from '../components/Icons.jsx'
import { FavoriteButton } from '../components/bits.jsx'
import { ForwardButton } from '../components/ForwardButton.jsx'
import { ShareLinkButton } from '../components/ShareLinkButton.jsx'
import { useFavorites } from '../favorites.js'
import { KNOWN_CITIES, findCity, countryView } from '../places.js'
import { COUNTRIES } from '../countries.js'
import { useSeo } from '../seo.js'
import { cluster, sameSpot, datesOf, startsIn, TIMES } from '../map.js'

const STYLES = { light: 'https://tiles.openfreemap.org/styles/liberty', dark: 'https://tiles.openfreemap.org/styles/dark' }
const KINDS = {
  event: { label: 'Events', one: 'Event', icon: 'calendar', color: '#E11D74' },
  community: { label: 'Communities', one: 'Community', icon: 'users', color: '#7C3AED' },
  job: { label: 'Jobs', one: 'Job', icon: 'briefcase', color: '#0E7490' },
  service: { label: 'Services', one: 'Service', icon: 'wrench', color: '#B45309' },
  business: { label: 'Businesses', one: 'Business', icon: 'store', color: '#15803D' },
}
const dayOf = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion')
// The map can't animate until its drawing has loaded, so if OpenFreeMap is slow
// or down it jumps there instead of not moving at all.
const glide = (m, ms) => (calm() || !m?.isStyleLoaded() ? 0 : ms)
const keyOf = (i) => `${i.kind}-${i.id}`
const isDark = () => document.documentElement.dataset.mode === 'dark'

function marker(group, onOpen) {
  const [first] = group.items
  const many = group.items.length > 1
  const kinds = [...new Set(group.items.map((i) => i.kind))]
  const el = document.createElement('button')
  el.type = 'button'
  el.className = `mp-pin${many ? ' many' : ''}${group.items.some((i) => i.promoted) ? ' promoted' : ''}`
  el.style.setProperty('--pin', kinds.length === 1 ? KINDS[first.kind].color : '#111827')
  el.setAttribute('aria-label', many ? `${group.items.length} things here: ${kinds.map((k) => KINDS[k].label.toLowerCase()).join(', ')}` : `${KINDS[first.kind].one}: ${first.title}${first.promoted ? ', promoted' : ''}`)
  if (many) el.textContent = group.items.length > 99 ? '99+' : group.items.length
  else el.dataset.kind = first.kind
  el.addEventListener('click', (e) => { e.stopPropagation(); onOpen(group) })
  return el
}

function Card({ item, onBack, onClose }) {
  const { user, profile, joinCommunity } = useApp()
  const [state, setState] = useState('')
  const [busy, setBusy] = useState(false)
  const k = KINDS[item.kind]
  const act = async (fn, done) => { setBusy(true); try { await fn(); setState(done) } catch (e) { setState(e.message) } setBusy(false) }
  const mine = user?.id === item.ownerId
  const inIt = item.kind === 'community' && profile.communities.includes(item.id)
  const soon = item.kind === 'event' ? startsIn(item) : ''
  return (
    <article className="mp-card">
      <header>
        {onBack && <button type="button" className="icon-btn subtle" aria-label="Back to the list" onClick={onBack}><Icon name="chevron-left" size={18} /></button>}
        <span className="mp-kind" style={{ '--pin': k.color }}><Icon name={k.icon} size={12} /> {k.one}</span>
        {item.promoted && <span className="mp-promoted">Promoted</span>}
        {soon && <span className="mp-soon">{soon}</span>}
        <button type="button" className="icon-btn subtle mp-x" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
      </header>
      <div className="mp-card-body">
        {item.image && <img src={item.image} alt="" loading="lazy" />}
        <div>
          <h2>{item.title}</h2>
          {item.kind === 'event' && <p>{dayOf(item.date)}{item.time ? `, ${item.time}` : ''}{item.by ? ` · ${item.by}` : ''}</p>}
          {item.kind === 'community' && <p>{item.people} {item.people === 1 ? 'member' : 'members'}</p>}
          {item.sub && <p className="mp-sub">{item.sub}</p>}
          {(item.area || item.about) && <p className="meta-dim"><Icon name="map-pin" size={12} /> {item.area || 'Shown by city'}{item.about ? ' · not an exact spot' : ''}</p>}
        </div>
      </div>
      <div className="mp-acts">
        <Link className="btn primary small" to={item.href}>{item.kind === 'event' && item.paid ? 'Get tickets' : item.kind === 'job' ? 'See and apply' : item.kind === 'service' ? 'See the service' : `See ${k.one.toLowerCase()}`}</Link>
        {user && !mine && item.kind === 'event' && !item.paid && state !== 'You’re going' && <button type="button" className="btn ghost small" disabled={busy} onClick={() => act(() => api.rsvp(item.id, { status: 'going' }), 'You’re going')}><Icon name="check" size={14} /> I’m going</button>}
        {user && item.kind === 'community' && !inIt && <button type="button" className="btn ghost small" disabled={busy} onClick={() => act(() => joinCommunity(item.id), 'You’re in')}><Icon name="plus" size={14} /> Join</button>}
        {user && !mine && item.ownerId && item.kind !== 'community' && <Link className="btn ghost small" to={`/chats?dm=${item.ownerId}`}><Icon name="message-circle" size={14} /> Message</Link>}
        <FavoriteButton label item={{ kind: item.kind === 'service' ? 'job' : item.kind, id: item.id, title: item.title, subtitle: item.area || item.sub, href: item.href }} />
        <ForwardButton path={item.href} title={item.kind === 'event' ? `Come with me to ${item.title}?` : `Have a look at ${item.title}`} label="Tell a friend" />
        <ShareLinkButton path={item.href} title={item.title} text={`${item.title} on VOIDAJ`} />
      </div>
      {state && <p className="mp-said" role="status">{state}</p>}
    </article>
  )
}

export default function MapPage() {
  useSeo({ title: 'Map', description: 'Events, communities, jobs, services and businesses around you.' })
  const { user, profile } = useApp()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const favorites = useFavorites()
  const box = useRef(null)
  const map = useRef(null)
  const [mode, setMode] = useState(() => (isDark() ? 'dark' : 'light'))
  const [view, setView] = useState(null) // { w, s, e, n, zoom }
  const [off, setOff] = useState([]) // kinds switched off
  const [open, setOpen] = useState(Object.keys(KINDS))
  const [when, setWhen] = useState('any')
  const [saved, setSaved] = useState(false)
  const [words, setWords] = useState('')
  const [term, setTerm] = useState('')
  const [data, setData] = useState({ items: [], more: false })
  const [status, setStatus] = useState('loading')
  const [picked, setPicked] = useState(null) // { items, one }
  const [note, setNote] = useState('')

  useEffect(() => {
    const o = new MutationObserver(() => setMode(isDark() ? 'dark' : 'light'))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
    return () => o.disconnect()
  }, [])

  useEffect(() => {
    const from = findCity(params.get('city') || profile.city, user?.country)
    const start = map.current?.last || (from ? { lon: from.lon, lat: from.lat, zoom: 11 } : countryView(user?.country || 'NG'))
    const m = new maplibregl.Map({ container: box.current, style: STYLES[mode], center: [start.lon, start.lat], zoom: start.zoom, attributionControl: false, dragRotate: false, pitchWithRotate: false, maxPitch: 0 })
    map.current = { m, last: start }
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    // Your own spot, only if you press it. It stays in this browser.
    m.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: false, timeout: 10000 }, fitBoundsOptions: { maxZoom: 12 }, showAccuracyCircle: false }), 'top-right')
    const fold = () => box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
    fold(); m.once('load', fold); m.once('idle', fold)
    const settle = () => {
      const b = m.getBounds(); const c = m.getCenter()
      map.current.last = { lon: c.lng, lat: c.lat, zoom: m.getZoom() }
      setView({ w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth(), zoom: m.getZoom() })
    }
    settle(); m.on('moveend', settle); m.on('resize', settle)
    m.on('click', () => setPicked(null))
    return () => { map.current = { last: map.current.last }; m.remove() }
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps

  // What's in view, a moment after the map stops.
  useEffect(() => {
    if (!view) return undefined
    let gone = false
    setStatus('loading')
    const t = setTimeout(() => {
      const f = (n) => n.toFixed(4)
      api.mapItems({ w: f(view.w), s: f(view.s), e: f(view.e), n: f(view.n), ...datesOf(when), ...(term ? { q: term } : {}) })
        .then((d) => { if (!gone) { setData(d); setOpen(d.kinds); setStatus('') } })
        .catch((e) => { if (!gone) { setData({ items: [], more: false }); setStatus(e.message) } })
    }, 250)
    return () => { gone = true; clearTimeout(t) }
  }, [view, when, term])

  // A time filter is about dates, so only events answer it.
  const items = useMemo(() => data.items.filter((i) => !off.includes(i.kind) && (when === 'any' || i.kind === 'event')
    && (!saved || favorites.some((x) => x.id === i.id))), [data, off, when, saved, favorites])

  useEffect(() => {
    const m = map.current?.m
    if (!m) return undefined
    const pins = cluster(items, (i) => m.project([i.lon, i.lat])).map((g) => new maplibregl.Marker({
      element: marker(g, (group) => {
        if (group.items.length > 1 && !sameSpot(group.items) && m.getZoom() < 15) {
          const b = new maplibregl.LngLatBounds()
          group.items.forEach((i) => b.extend([i.lon, i.lat]))
          setPicked(null)
          m.fitBounds(b, { padding: 90, maxZoom: 15, duration: glide(m, 700) })
        } else setPicked({ items: group.items, one: group.items.length === 1 ? group.items[0] : null })
      }),
    }).setLngLat([g.lon, g.lat]).addTo(m))
    return () => pins.forEach((p) => p.remove())
  }, [items, view, mode])

  const go = (to) => { setPicked(null); setNote(''); const m = map.current?.m; if (to.box) m?.fitBounds([[to.box[2], to.box[0]], [to.box[3], to.box[1]]], { maxZoom: 13, duration: glide(m, 1200) }); else m?.flyTo({ center: [to.lon, to.lat], zoom: to.zoom || 11, duration: glide(m, 1200) }) }
  // One box for places and things: a place moves the map, anything else
  // searches what's in view.
  const search = async (e) => {
    e.preventDefault()
    const v = words.trim()
    setNote('')
    if (!v) return setTerm('')
    const city = KNOWN_CITIES.filter((c) => c.name.toLowerCase() === v.toLowerCase()).sort((a, b) => Number(b.country === user?.country) - Number(a.country === user?.country))[0]
    const country = COUNTRIES.find((c) => c.name.toLowerCase() === v.toLowerCase())
    if (city || country) { setTerm(''); return go(city || countryView(country.code)) }
    setTerm(v)
  }
  const asPlace = async () => {
    if (!user) return navigate('/auth')
    setNote('Looking…')
    try { const p = await api.mapPlace(words.trim()); setTerm(''); go(p) } catch (e) { setNote(e.message) }
  }
  const flip = (k) => setOff((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]))
  const count = (k) => data.items.filter((i) => i.kind === k).length

  return (
    <div className="mp">
      <div ref={box} className="mp-map" role="region" aria-label="Map of what’s on" />
      <div className="mp-top">
        <form className="mp-search" onSubmit={search} role="search">
          <Icon name="search" size={16} />
          <input type="search" value={words} onChange={(e) => { setWords(e.target.value); if (!e.target.value) { setTerm(''); setNote('') } }} placeholder="A city, a country, or what you’re after" aria-label="Search the map" />
          <button className="btn primary small">Search</button>
        </form>
        <div className="mp-chips" role="group" aria-label="What to show">
          {open.map((k) => <button key={k} type="button" aria-pressed={!off.includes(k)} className={off.includes(k) ? '' : 'on'} style={{ '--pin': KINDS[k].color }} onClick={() => flip(k)}><Icon name={KINDS[k].icon} size={13} /> {KINDS[k].label}{count(k) ? ` ${count(k)}` : ''}</button>)}
          <button type="button" aria-pressed={saved} className={saved ? 'on' : ''} onClick={() => setSaved((x) => !x)}><Icon name="bookmark" size={13} /> Saved</button>
          <select value={when} onChange={(e) => setWhen(e.target.value)} aria-label="When">{TIMES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        </div>
        {(note || term) && <p className="mp-note" role="status">{note || <>Showing “{term}” in this area. <button type="button" className="link-btn" onClick={asPlace}>Find a place called that</button></>}</p>}
      </div>
      <div className="mp-foot">
        {picked ? (picked.one ? <Card key={keyOf(picked.one)} item={picked.one} onBack={picked.items.length > 1 ? () => setPicked({ ...picked, one: null }) : null} onClose={() => setPicked(null)} /> : (
          <section className="mp-card" aria-label="Things here">
            <header><b>{picked.items.length} things around here</b><button type="button" className="icon-btn subtle mp-x" aria-label="Close" onClick={() => setPicked(null)}><Icon name="x" size={18} /></button></header>
            <ul className="mp-list">{picked.items.map((i) => (
              <li key={keyOf(i)}><button type="button" onClick={() => setPicked({ ...picked, one: i })}><i style={{ '--pin': KINDS[i.kind].color }}><Icon name={KINDS[i.kind].icon} size={14} /></i><span><b>{i.title}</b><em>{KINDS[i.kind].one}{i.date ? ` · ${dayOf(i.date)}` : i.area ? ` · ${i.area}` : ''}{i.promoted ? ' · Promoted' : ''}</em></span><Icon name="chevron-right" size={15} /></button></li>
            ))}</ul>
          </section>
        )) : (
          <p className="mp-count" role="status">{status === 'loading' ? 'Loading…' : status || (items.length === 0 ? 'Nothing here yet. Move the map or look at another city.' : `${items.length} ${items.length === 1 ? 'thing' : 'things'} in view${data.more ? '. Zoom in for more' : ''}`)}
            {!status && items.length > 0 && <button type="button" className="link-btn" onClick={() => setPicked({ items, one: null })}>See as a list</button>}</p>
        )}
      </div>
    </div>
  )
}
