// The map behind Home's hero (Nuel, Nov 27: use the hero's background as a
// map, with a way to see it clear). A Google/Apple-style street map: OpenFreeMap's
// "liberty" style by day and its dark style at night. Both are free,
// with no key and no account. Loaded only on Home, after the page is up.
import { useEffect, useRef } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'

const STYLES = { light: 'https://tiles.openfreemap.org/styles/liberty', dark: 'https://tiles.openfreemap.org/styles/dark' }
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// An event pin: a small pill with a calendar mark and the event's name.
function eventPin(ev, onOpen) {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'hm-ev'
  el.setAttribute('aria-label', `${ev.title}, ${ev.date}`)
  el.innerHTML = '<span class="hm-ev-pill"><i></i><b></b></span><span class="hm-ev-dot"></span>'
  el.querySelector('b').textContent = ev.title.length > 26 ? `${ev.title.slice(0, 25)}…` : ev.title
  el.title = `${ev.title} · ${ev.date}${ev.time ? `, ${ev.time}` : ''}`
  el.addEventListener('click', (e) => { e.stopPropagation(); onOpen?.(ev) })
  return el
}

export default function HeroMap({ lon, lat, zoom = 11.6, mode = 'light', label, events = [], onOpenEvent, showMe = false, stay = false }) {
  const box = useRef(null)
  const map = useRef(null)
  const me = useRef(null)
  // Looking at another city (Explore → Places): stay there. Finding where you
  // really are moves the map, which pulled it away from Kano (Nuel, Dec 25).
  const staying = useRef(stay)
  staying.current = stay

  useEffect(() => {
    const m = new maplibregl.Map({
      container: box.current, style: STYLES[mode] || STYLES.light, center: [lon, lat], zoom: zoom - 1.2,
      attributionControl: false, dragRotate: false, pitchWithRotate: false, maxPitch: 0,
      // The page keeps scrolling over the map until it is revealed (CSS turns pointer events on).
      cooperativeGestures: false,
    })
    map.current = m
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right')
    // The map's credit stays folded to a small (i) that opens it (Nuel, Dec 3:
    // "there's gotta be a way to remove [it] or kinda hide it"). The credit
    // itself has to stay: OpenStreetMap's licence asks for it. MapLibre opens
    // it on load, so fold it back, as the city map does.
    const fold = () => box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
    // It opens again whenever the map resizes, so fold it then too.
    fold(); m.once('load', fold); m.once('idle', fold); m.on('resize', fold)
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    // Where you really are (David, Dec 2): the old dot sat in the middle of
    // your profile city, so someone abroad looked like they were in Lagos.
    // Now the dot only appears once the browser shares your location, from
    // the locate button, or straight away if you've already allowed it.
    const locate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: false, timeout: 10000 },
      fitBoundsOptions: { maxZoom: Math.max(zoom, 11) }, trackUserLocation: false, showAccuracyCircle: false,
    })
    m.addControl(locate, 'top-right')
    me.current = locate
    m.once('load', () => {
      navigator.permissions?.query({ name: 'geolocation' })
        .then((p) => { if (p.state === 'granted' && map.current === m && !staying.current) locate.trigger() })
        .catch(() => {})
    })
    // Ease in to the city, so it arrives with a little life.
    m.once('load', () => m.easeTo({ center: [lon, lat], zoom, duration: reduced() ? 0 : 1800 }))
    return () => { m.remove(); map.current = null }
  }, [lon, lat, mode]) // eslint-disable-line react-hooks/exhaustive-deps

  // "See map" shows where you are, as a beating point (Nuel, Dec 24), without
  // having to find the small locate button. The browser asks first, once.
  useEffect(() => {
    if (!showMe) return
    let tries = 0
    // The control takes a moment to get ready after the map does.
    const t = setInterval(() => { if (me.current?.trigger() || ++tries > 20) clearInterval(t) }, 250)
    return () => clearInterval(t)
  }, [showMe])

  // Events on the map (David, Nov 28): one pin per event with a place.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const pins = events.filter((e) => Number.isFinite(e.lat) && Number.isFinite(e.lon))
      .map((e) => new maplibregl.Marker({ element: eventPin(e, onOpenEvent), anchor: 'bottom' }).setLngLat([e.lon, e.lat]).addTo(m))
    return () => pins.forEach((p) => p.remove())
  }, [events, lon, lat, mode]) // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="hero-map" role="region" aria-label={label || 'Map of your city'} />
}
