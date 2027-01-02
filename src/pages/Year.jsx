// ── Your year on VOIDAJ: the globe (Nuel, Dec 16) ────────────────────
// Nuel sent a "Where did sports take you this year? Drag and tap to
// explore" globe: a dark, dotted globe with round photo pins and a 0/5
// counter. This is VOIDAJ's version: the cities your year touched (events
// you went to or hosted, communities you joined, people you connected
// with). Drag to spin, tap a pin to fly there and see what happened.
// Signed out, or with nothing yet, it shows where VOIDAJ members are.
//
// The globe is cobe (a ~6KB WebGL dotted globe). The photo pins are placed
// with cobe's own projection (copied from its source below), every frame,
// so they stay glued to their city and work in every browser.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import createGlobe from 'cobe'
import * as api from '../api.js'
import { useApp } from '../state.jsx'
import { Icon } from '../components/Icons.jsx'
import { findCity, KNOWN_CITIES } from '../places.js'

const RAD = Math.PI / 180
// cobe's rotation for "this place faces you" (from cobe's own examples).
const anglesFor = (lat, lon) => [Math.PI - (lon * RAD - Math.PI / 2), lat * RAD]
// Where [lat, lon] lands on cobe's canvas (0–1 across and down), and whether
// it faces you. Mirrors cobe 2's I(), re() and oe() for a square, unflattened
// globe of radius 0.8.
function project(lat, lon, phi, theta, elevation = 0.01) {
  const a = lat * RAD, r = lon * RAD - Math.PI, o = Math.cos(a), R = 0.8 + elevation
  const p0 = -o * Math.cos(r) * R, p1 = Math.sin(a) * R, p2 = o * Math.sin(r) * R
  const cf = Math.cos(phi), sf = Math.sin(phi)
  const t0 = cf * p0 + sf * p2, t1 = p1, t2 = cf * p2 - sf * p0
  const ct = Math.cos(theta), st = Math.sin(theta)
  return { x: (t0 + 1) / 2, y: (1 - (ct * t1 - st * t2)) / 2, visible: st * t1 + ct * t2 >= 0 }
}
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const KIND = { event: 'Event', community: 'Community', person: 'Connection' }
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
function summary(p) {
  if (!p.items.length) return p.members ? plural(p.members, 'member', 'members') : 'VOIDAJ is here'
  return [
    p.count('event') && plural(p.count('event'), 'event', 'events'),
    p.count('community') && plural(p.count('community'), 'community', 'communities'),
    p.count('person') && plural(p.count('person'), 'connection', 'connections'),
  ].filter(Boolean).join(' · ')
}

// Items → one place per city, with a picture and counts.
function groupPlaces(items, home) {
  const by = new Map()
  for (const it of items) {
    const known = findCity(it.city, it.country)
    const lat = known?.lat ?? it.lat
    const lon = known?.lon ?? it.lon
    if (lat == null || lon == null) continue
    const key = known?.id || `${Math.round(lat * 10)}:${Math.round(lon * 10)}`
    if (!by.has(key)) by.set(key, { key, name: known?.name || it.city || 'Somewhere', lat, lon, photo: known?.photo || '', items: [] })
    by.get(key).items.push(it)
  }
  const homeCity = findCity(home?.city, home?.country)
  return [...by.values()].map((p) => ({
    ...p,
    photo: p.items.find((i) => i.photo)?.photo || p.photo,
    home: homeCity?.id === p.key,
    count: (k) => p.items.filter((i) => i.kind === k).length,
  })).sort((a, b) => b.items.length - a.items.length).slice(0, 12)
}

function everyonePlaces(cities) {
  return cities.map((c) => {
    const known = findCity(c.city, c.country)
    return known && { key: known.id, name: known.name, lat: known.lat, lon: known.lon, photo: known.photo || '', members: c.members, items: [] }
  }).filter(Boolean).slice(0, 12)
}

// Before anyone has joined from enough cities, show a few hubs.
const STARTER = ['Lagos', 'Abuja', 'Accra', 'Nairobi', 'London', 'Toronto', 'New York', 'Johannesburg']
  .map((n) => KNOWN_CITIES.find((c) => c.name === n)).filter(Boolean)
  .map((c) => ({ key: c.id, name: c.name, lat: c.lat, lon: c.lon, photo: c.photo || '', items: [] }))

function Globe({ places, focus, onPick, explored }) {
  const wrap = useRef(null)
  const stage = useRef(null)
  const pins = useRef([])
  const view = useRef({ phi: 0, theta: 0.25, vphi: 0.003, target: null, drag: null, hold: false })
  const [failed, setFailed] = useState(false)

  // Fly to the picked place.
  useEffect(() => {
    view.current.hold = !!focus
    if (!focus) return
    const [phi, theta] = anglesFor(focus.lat, focus.lon)
    const v = view.current
    // The nearest turn to that angle, so it never spins the long way.
    const twoPi = Math.PI * 2
    const cur = v.phi
    const goal = cur + ((((phi - cur) % twoPi) + twoPi + Math.PI) % twoPi) - Math.PI
    v.target = { phi: goal, theta: Math.max(-0.7, Math.min(0.7, theta)) }
  }, [focus, places])

  useEffect(() => {
    const box = stage.current
    if (!box) return
    let globe = null
    let raf = 0
    let size = 0
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let canvas = null
    const markers = places.map((p) => ({ location: [p.lat, p.lon], size: 0.035 }))

    const make = () => {
      size = box.clientWidth
      if (!size) return
      globe?.destroy()
      // A fresh canvas each time: cobe wraps it in its own div, with the
      // marker divs next to it.
      canvas = document.createElement('canvas')
      canvas.className = 'yr-canvas'
      canvas.width = size * dpr
      canvas.height = size * dpr
      box.replaceChildren(canvas)
      try {
        globe = createGlobe(canvas, {
          devicePixelRatio: dpr, width: size * dpr, height: size * dpr,
          phi: view.current.phi, theta: view.current.theta,
          dark: 1, diffuse: 1.4, mapSamples: 20000, mapBrightness: 7,
          baseColor: [0.22, 0.42, 1], markerColor: [1, 1, 1], glowColor: [0.12, 0.25, 0.75],
          markerElevation: 0.01, markers,
        })
      } catch {
        setFailed(true)
      }
    }
    make()
    const ro = new ResizeObserver(() => { if (box.clientWidth !== size) make() })
    ro.observe(box)

    const still = reduced()
    let last = performance.now()
    let shown = '' // what the globe was last drawn as
    let drawn = 0
    const tick = (now = performance.now()) => {
      const v = view.current
      // Time-based, so a slow phone turns at the same speed as a fast one.
      const frames = Math.min(60, Math.max(0, (now - last) / 16.7))
      last = now
      if (v.target) {
        const k = 1 - Math.pow(0.91, frames)
        v.phi += (v.target.phi - v.phi) * k
        v.theta += (v.target.theta - v.theta) * k
        if (Math.abs(v.target.phi - v.phi) < 0.002 && Math.abs(v.target.theta - v.theta) < 0.002) v.target = null
      } else if (!v.drag && !v.hold) {
        v.phi += still ? 0 : v.vphi * frames
        v.vphi += (0.003 - v.vphi) * Math.min(1, 0.02 * frames) // coasts back to the slow spin after a fling
      }
      // Standing still, it's only redrawn once a second (for anything that
      // loaded late), not every frame.
      const pose = `${v.phi} ${v.theta} ${size}`
      if (!still || pose !== shown || now - drawn > 1000) {
        globe?.update({ phi: v.phi, theta: v.theta })
        shown = pose
        drawn = now
      }
      // Put each photo pin on its city.
      pins.current.forEach((el, i) => {
        const p = places[i]
        if (!el || !p) return
        const at = project(p.lat, p.lon, v.phi, v.theta)
        el.style.left = `${at.x * 100}%`
        el.style.top = `${at.y * 100}%`
        el.classList.toggle('behind', !at.visible)
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); globe?.destroy() }
  }, [places])

  // Drag to spin; a fling keeps going for a moment.
  const down = (e) => {
    view.current.drag = { x: e.clientX, y: e.clientY, phi: view.current.phi, theta: view.current.theta, last: e.clientX, t: performance.now() }
    view.current.target = null
    wrap.current?.setPointerCapture?.(e.pointerId)
  }
  const move = (e) => {
    const d = view.current.drag
    if (!d) return
    const w = wrap.current?.clientWidth || 400
    view.current.phi = d.phi + ((e.clientX - d.x) / w) * Math.PI
    view.current.theta = Math.max(-0.8, Math.min(0.8, d.theta + ((e.clientY - d.y) / w) * 1.5))
    const t = performance.now()
    view.current.vphi = ((e.clientX - d.last) / w) * Math.PI / Math.max(1, (t - d.t) / 16)
    d.last = e.clientX; d.t = t
  }
  const up = () => { view.current.drag = null }

  if (failed) return null
  return (
    <div className="yr-globe" ref={wrap} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="yr-stage" ref={stage} />
      <div className="yr-pins">
        {places.map((p, i) => (
          <button key={p.key} type="button" ref={(el) => { pins.current[i] = el }}
            className={`yr-pin${explored.has(p.key) ? ' seen' : ''}${focus?.key === p.key ? ' on' : ''}`}
            onPointerDown={(e) => e.stopPropagation()} onClick={() => onPick(p)} aria-label={`${p.name}: ${p.items.length || p.members || ''}`}>
            <span className="yr-pin-face">{p.photo ? <img src={p.photo} alt="" loading="lazy" /> : <Icon name="map-pin" size={16} />}</span>
            <span className="yr-pin-name">{p.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export default function Year() {
  const { user } = useApp()
  const [mine, setMine] = useState(null)
  const [everyone, setEveryone] = useState(null)
  // Until you pick a tab, it's "Your year" when signed in (the account can
  // arrive a moment after the page).
  const [picked, setMode] = useState(null)
  const mode = user ? picked || 'me' : 'all'
  const [focus, setFocus] = useState(null)
  const [explored, setExplored] = useState(() => new Set())
  const [copied, setCopied] = useState(false)

  useEffect(() => { if (user) api.myYear().then(setMine).catch(() => setMine({ items: [], totals: {} })) }, [user])
  useEffect(() => { api.globeCities().then((d) => setEveryone(d.cities)).catch(() => setEveryone([])) }, [])

  const myPlaces = useMemo(() => (mine ? groupPlaces(mine.items, mine.home) : []), [mine])
  const allPlaces = useMemo(() => { const p = everyonePlaces(everyone || []); return p.length >= 3 ? p : STARTER }, [everyone])
  const empty = mode === 'me' && mine && !myPlaces.length
  const places = mode === 'me' && !empty ? myPlaces : allPlaces
  useEffect(() => { setFocus(null); setExplored(new Set()) }, [mode, places.length])

  const pick = (p) => { setFocus(p); setExplored((s) => new Set(s).add(p.key)) }
  const year = mine?.year || new Date().getFullYear()
  const t = mine?.totals || {}
  const share = async () => {
    const url = `${window.location.origin}/year`
    try {
      if (navigator.share) await navigator.share({ title: `My ${year} on VOIDAJ`, text: `Where did VOIDAJ take you in ${year}?`, url })
      else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800) }
    } catch { /* closed the share sheet */ }
  }

  const totalMembers = (everyone || []).reduce((n, c) => n + (Number(c.members) || 0), 0)
  // Stats sit beside the globe on a wide screen, under it on a phone.
  const stats = mode === 'me' && !empty && mine
    ? [[myPlaces.length, myPlaces.length === 1 ? 'city' : 'cities'], [t.events || 0, 'events'], [t.communities || 0, 'communities'], [t.people || 0, 'new connections']]
    : [[places.length, places.length === 1 ? 'city' : 'cities'], ...(totalMembers ? [[totalMembers, 'members']] : []), [explored.size, 'explored']]

  return (
    <div className="page yr-page">
      <div className="yr-layout">
        <aside className="yr-side">
          <header className="yr-head">
            <span className="yr-kicker">{mode === 'me' && !empty ? `Your ${year} on VOIDAJ` : 'VOIDAJ around the world'}</span>
            <h1>{mode === 'me' && !empty ? 'Where did VOIDAJ take you this year?' : 'Where is VOIDAJ?'}</h1>
            <p>Drag the globe, or tap a place. <span className="yr-count">{explored.size}/{places.length} explored</span></p>
          </header>

          {user && (
            <div className="seg yr-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={mode === 'me'} className={mode === 'me' ? 'on' : ''} onClick={() => setMode('me')}>Your year</button>
              <button type="button" role="tab" aria-selected={mode === 'all'} className={mode === 'all' ? 'on' : ''} onClick={() => setMode('all')}>Everyone</button>
            </div>
          )}

          {empty && <p className="yr-empty">Nothing on your globe for {year} yet. Join an event, a community or connect with someone, and their city lands here. Meanwhile, here’s where VOIDAJ is.</p>}

          <section className={`yr-stats n${stats.length}`}>
            {stats.map(([n, label]) => <div key={label}><b>{n}</b><span>{label}</span></div>)}
          </section>

          {focus ? (
            <section className="yr-card" aria-live="polite">
              <div className="yr-card-head">
                {focus.photo && <img src={focus.photo} alt="" />}
                <div>
                  <h2>{focus.name}{focus.home ? <span className="yr-home">Home</span> : null}</h2>
                  <p className="meta-dim">{summary(focus)}</p>
                </div>
                <button type="button" className="yr-close" onClick={() => setFocus(null)} aria-label="Back to all places"><Icon name="x" size={16} /></button>
              </div>
              {focus.items.length > 0 && (
                <ul className="yr-items">{focus.items.slice(0, 8).map((i) => (
                  <li key={`${i.kind}-${i.id}`}><Link to={i.link}>
                    <span className="yr-item-face" style={{ background: i.color || '#1f2a44' }}>{i.photo ? <img src={i.photo} alt="" loading="lazy" /> : i.title.slice(0, 1)}</span>
                    <span><b>{i.title}</b><em>{KIND[i.kind]}</em></span>
                  </Link></li>
                ))}</ul>
              )}
              {!focus.items.length && <Link className="btn ghost small" to={`/explore?q=${encodeURIComponent(focus.name)}`}>Explore {focus.name}</Link>}
            </section>
          ) : places.length > 0 && (
            <section className="yr-places" aria-label="Places">
              <h2>{mode === 'me' && !empty ? 'Your places' : 'Cities on VOIDAJ'}</h2>
              <ul>{places.slice(0, 8).map((p) => (
                <li key={p.key}><button type="button" className={explored.has(p.key) ? 'seen' : ''} onClick={() => pick(p)}>
                  <span className="yr-item-face" style={{ background: '#1d3f8f' }}>{p.photo ? <img src={p.photo} alt="" loading="lazy" /> : <Icon name="map-pin" size={15} />}</span>
                  <span><b>{p.name}{p.home ? <span className="yr-home">Home</span> : null}</b><em>{summary(p)}</em></span>
                  <Icon name="chevron-right" size={16} />
                </button></li>
              ))}</ul>
            </section>
          )}

          <div className="yr-actions">
            {user ? <button type="button" className="btn primary" onClick={share}><Icon name="share" size={15} /> {copied ? 'Link copied' : 'Share'}</button>
              : <Link className="btn primary" to="/auth">Join VOIDAJ</Link>}
            <Link className="btn ghost" to="/events">Find events</Link>
          </div>
        </aside>

        <div className="yr-globe-col">
          <Globe places={places} focus={focus} onPick={pick} explored={explored} />
        </div>
      </div>
    </div>
  )
}
