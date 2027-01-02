// Ads — local businesses that back the city. The rail is its own bar
// down the right side of the screen, top to bottom, with "Post advert"
// at its foot. The page makes room for it
// rather than sliding under it.
// One ad is enlarged at a time for 5s, then minimizes as the next
// takes its turn, looping continuously. Businesses pay to be listed;
// payment is simulated (no real processor wired up in this prototype).
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { uploadBlob, withRetry } from '../upload.js'
import { Icon } from './Icons.jsx'
import { compressPhoto } from './Media.jsx'
import { ADS_CLICKABLE } from '../features.js'
import { SHOW_SAMPLES } from '../data/seed.js'
import { COUNTRIES, findCountry, priceText } from '../countries.js'
import { STATE_NAMES } from '../../server/regions.js'
import { sizePrice, DETAILS_MAX } from '../../server/ad-sizes.js'
import { Overlay } from './Overlay.jsx'
import { SiteNote, useNotes } from './Notes.jsx'

const ACCENTS = ['#C0342A', '#1F5FA8', '#1B7F3B', '#6B3FA0', '#B45309', '#0F6E6E']

// Advertisers pick their own accent, and a light one (a yellow, say) left
// the white monogram unreadable. Pick ink or white from the accent's
// luminance so the initials stay legible whatever colour they choose.
function inkOn(hex) {
  const m = /^#?([a-f\d]{6})$/i.exec(String(hex || '').trim())
  if (!m) return '#ffffff'
  const n = parseInt(m[1], 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  // Contrast against white vs against near-black; take whichever reads better.
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.0931) ? '#ffffff' : '#0A0A0A'
}

// Pictures for the example ads, taken from images already in the project,
// so they look like real businesses until real advertisers sign up. Each
// uses a different picture, and none of them is the Lagos skyline.
const SAMPLE_COVERS = {
  'Kola Foods': '/images/communities/balogun-market-hub.jpg',
  'Adire by Funke': '/images/events/ev-market-popup.jpg',
  'SunHome Solar': '/images/events/ev-solar-workshop.jpg',
  'Folake Bakes': '/images/events/ev-farm-tour.jpg',
  'Naija Devs Bootcamp': '/images/events/ev-js-study.jpg',
  'Green Roots Nursery': '/images/events/ev-balcony-farm.jpg',
  'AfroRoam Travel': '/images/city/abuja.jpg',
  'CodeBridge Africa': '/images/communities/naija-devs.jpg',
  'Pure Water Co.': '/images/jobs/plumbing.jpg',
  'Arewa Threads': '/images/city/kaduna.jpg',
  'Capital Fitness': '/images/events/ev-pitch-night.jpg',
  'Garden City Grills': '/images/city/benin-city.jpg',
  'Kano Spice House': '/images/city/kano.jpg',
  'Ibadan Print Hub': '/images/city/ibadan.jpg',
}

// An ad with no cover of its own, and no example picture, still gets a
// photo rather than a bare gradient. Which one is picked from the business
// name, so an ad always shows the same picture and neighbours differ.
const DEFAULT_COVERS = [
  '/images/communities/lagos-entrepreneurs.jpg',
  '/images/communities/african-startup-network.jpg',
  '/images/events/ev-asn-demo-day.jpg',
  '/images/events/ev-photo-walk.jpg',
  '/images/city/enugu.jpg',
]
const defaultCover = (name) => DEFAULT_COVERS[[...String(name || '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % DEFAULT_COVERS.length]
export const coverOf = (ad) => ad.cover || SAMPLE_COVERS[ad.businessName] || defaultCover(ad.businessName)

// The advertiser's logo if they gave one, otherwise a monogram from the
// name in their own accent colour, inside a ring like a profile picture.
export function AdMark({ ad, size }) {
  const initials = ad.businessName.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  const dim = size ? { width: size, height: size, fontSize: Math.round(size * 0.36) } : undefined
  if (ad.logo) return <span className="ad-mark has-logo" style={dim} aria-hidden="true"><img src={ad.logo} alt="" /></span>
  return <span className="ad-mark" style={{ background: `linear-gradient(145deg, ${ad.accent}, color-mix(in srgb, ${ad.accent} 62%, #000))`, color: inkOn(ad.accent), ...dim }} aria-hidden="true">{initials}</span>
}

// Shown when the API is unreachable or no ads exist yet, so the panel is
// never empty. These are examples, not paying advertisers.
export const FALLBACK_ADS = [
  { id: 'fallback-1', businessName: 'Kola Foods', tagline: 'Snacks made from grandma’s recipes', ctaLabel: 'Order now', accent: '#B4472A' },
  { id: 'fallback-2', businessName: 'Adire by Funke', tagline: 'Modern cuts, hand-dyed textiles', ctaLabel: 'Shop the drop', accent: '#A8306A' },
  { id: 'fallback-3', businessName: 'SunHome Solar', tagline: 'Off the generator in 3 weeks', ctaLabel: 'Get a quote', accent: '#7A5A0F' },
  { id: 'fallback-4', businessName: 'Folake Bakes', tagline: 'Small-chops for every occasion', ctaLabel: 'See menu', accent: '#8F5513' },
  { id: 'fallback-5', businessName: 'Naija Devs Bootcamp', tagline: 'Learn to code, get mentored, get hired', ctaLabel: 'Enroll now', accent: '#0F6E6E' },
  { id: 'fallback-6', businessName: 'Green Roots Nursery', tagline: 'Seedlings and soil for your balcony farm', ctaLabel: 'Visit us', accent: '#1B7F3B' },
]

// Where an ad goes when tapped (Nuel, Dec 3: "Even the advert also" didn't
// open). A real ad opens the advertiser's link, or its page on VOIDAJ. The
// built-in example ads lead nowhere real, so tapping one offers the
// "Advertise your business" form instead (`onExample`).
// A link to a page on VOIDAJ itself (a post, an event) opens in place.
// A page of ours only when it's plainly one: "voidaj.com/\other.site" could
// lead away from here without looking like it.
export const adTarget = (ad) => {
  const own = /^https?:\/\/(www\.)?voidaj\.com(\/(?!\/)[^\s\\]*)?$/i.exec(ad.link || '')
  return own ? (own[2] || '/') : (ad.link || `/business/${ad.id}`)
}
const isExample = (ad) => String(ad.id).startsWith('fallback')
const shownAds = new Set()

// One ad, as a card: cover, logo, name, line, and the button.
// `still`: the preview in the Advertise form, never a link.
// `small`: the smallest size, a banner with no picture.
function AdCard({ ad, active, onExample, still, small = false }) {
  // Each real advert counts as shown once per visit (Founder Dashboard).
  useEffect(() => {
    if (still || isExample(ad) || shownAds.has(ad.id)) return
    shownAds.add(ad.id); api.track('ad_impression', ad.id)
  }, [ad.id, still]) // eslint-disable-line react-hooks/exhaustive-deps
  const cover = coverOf(ad)
  const body = small ? (
    <>
      <AdMark ad={ad} size={34} />
      <span className="ad-bar-text"><strong>{ad.businessName}</strong><span>{ad.tagline}</span></span>
      <span className="ad2-tag">Advert</span>
    </>
  ) : (
    <>
      <span className="ad2-cover" style={cover ? { '--img': `url(${cover})` } : undefined}>
        {/* A short silent video loops in place of the photo (Nuel, Dec 20). */}
        {ad.video && <video className="ad2-video" src={ad.video} muted loop autoPlay playsInline preload="metadata" aria-hidden="true" />}
        <span className="ad2-tag">Advert</span>
      </span>
      <span className="ad2-body">
        <AdMark ad={ad} size={40} />
        <strong>{ad.businessName}</strong>
        <span className="ad2-line">{ad.tagline}</span>
        {ad.details && <span className="ad2-more">{ad.details}</span>}
        <span className="ad2-cta">{ad.ctaLabel || 'Learn more'}</span>
      </span>
    </>
  )
  const clickable = ADS_CLICKABLE && !still && (!isExample(ad) || onExample)
  const cls = `ad2${small ? ' ad2-small' : ''}${ad.size === 'premium' ? ' ad2-top' : ''}${active ? ' enlarged' : ''}${clickable ? ' clickable' : ''}`
  const style = { '--accent': ad.accent }
  if (!clickable) return <div className={cls} style={style} aria-label={`Advert: ${ad.businessName}`}>{body}</div>
  if (isExample(ad)) return <button type="button" className={cls} style={style} onClick={onExample} aria-label={`Example advert: ${ad.businessName}. Advertise your business`}>{body}</button>
  const to = adTarget(ad)
  const tapped = () => api.track('ad_click', ad.id)
  return /^https?:/.test(to)
    ? <a className={cls} style={style} href={to} target="_blank" rel="noopener noreferrer sponsored" onClick={tapped}>{body}</a>
    : <Link className={cls} style={style} to={to} onClick={tapped}>{body}</Link>
}

// A logo or cover picked from the device, kept as a small JPEG data URL.
function ImagePick({ label, hint, value, onChange, round }) {
  const [error, setError] = useState('')
  const pick = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError('')
    try { onChange((await compressPhoto(f)).src) } catch (err) { setError(err.message) }
  }
  return (
    <label className={`adform-pick${round ? ' round' : ''}${value ? ' has' : ''}`}>
      {value ? <img src={value} alt="" /> : <span><Icon name="camera" size={18} /><b>{label}</b><em>{hint}</em></span>}
      <input type="file" accept="image/*" hidden onChange={pick} />
      {error && <em className="auth-error">{error}</em>}
    </label>
  )
}

// A short video for the ad: 15 seconds at most, played without sound.
const AD_VIDEO_SECONDS = 15
function VideoPick({ value, onChange, onBusy }) {
  const [state, setState] = useState('')
  const pick = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    const seconds = await new Promise((resolve) => {
      const v = document.createElement('video')
      v.preload = 'metadata'
      v.onloadedmetadata = () => { resolve(v.duration); URL.revokeObjectURL(v.src) }
      v.onerror = () => resolve(0)
      v.src = URL.createObjectURL(f)
    })
    if (seconds > AD_VIDEO_SECONDS + 0.5) { setState(`Keep it to ${AD_VIDEO_SECONDS} seconds or less.`); return }
    setState('Uploading…'); onBusy(true)
    try { onChange(await withRetry('Uploading video', () => uploadBlob(f, f.type, 'ad'))); setState('') } catch (err) { setState(err.message) }
    onBusy(false)
  }
  return (
    <div className="adform-video">
      <label className="btn ghost small">
        <Icon name="video" size={14} /> {value ? 'Change video' : 'Add a short video (optional)'}
        <input type="file" accept="video/mp4,video/webm,video/quicktime" hidden onChange={pick} />
      </label>
      {value && <button type="button" className="link-btn" onClick={() => onChange('')}>Remove</button>}
      <span className="meta-dim">{state || `Up to ${AD_VIDEO_SECONDS} seconds. It plays without sound.`}</span>
    </div>
  )
}

// Who sees an advert, in words.
export const adWhere = (a) => (a.reach === 'city' ? a.city : a.reach === 'region' ? `${a.region} State` : a.reach === 'country' ? findCountry(a.country)?.name || a.country : 'Everywhere')
const naira = (kobo) => `₦${(kobo / 100).toLocaleString('en-NG')}`
const REACH = [['city', 'One city'], ['region', 'One state'], ['country', 'One country'], ['universal', 'Everywhere']]

// "Post an advert": a request that the VOIDAJ team reviews before it goes
// live (server/ads.js). They pick how long and where; we never promise how
// many people will see it (Nuel, Dec 23). Nothing is charged here: once it's
// approved they pay from Your adverts.
// A page of its own (/adverts/new, src/pages/Create.jsx). It used to open on
// top of another page, which shook as the phone's keyboard came and went.
export function AdvertiseForm({ onClose }) {
  const notes = useNotes('ads.buy')
  const { user } = useApp()
  const [form, setForm] = useState({
    businessName: '', tagline: '', ctaLabel: 'Learn more', accent: ACCENTS[1],
    contactEmail: user?.email || '', phone: '', link: '', logo: '', cover: '', video: '',
    size: 'basic', details: '', days: 14, reach: 'city', city: user?.city || '', region: '', country: user?.country || 'NG',
  })
  const [offer, setOffer] = useState(null)
  useEffect(() => { api.prices().then(setOffer).catch(() => setOffer({ prices: {} })) }, [])
  const sizes = offer?.adSizes || []
  const base = offer?.prices[`ad_${form.reach}_${form.days}`]
  const costOf = (id) => sizePrice(base, id, Object.fromEntries(sizes.map((s) => [s.id, s.times])), offer?.currency)
  const cost = costOf(form.size)
  const offSale = form.size !== 'basic' && !cost
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }))

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await api.createAd(form); setSent(true) } catch (err) { setError(err.message) }
    setBusy(false)
  }
  const preview = { ...form, businessName: form.businessName || 'Your business', tagline: form.tagline || 'One line about what you offer', id: 'preview' }

  return (
      <div className="adform">
        {sent ? (
          <div className="card adform-sent" role="status">
            <Icon name="check" size={28} />
            <b>Request sent</b>
            <p className="meta-dim">We’ll look at it and email you at {form.contactEmail}, usually within a day. {cost ? `Once it’s approved you pay ${priceText(cost, offer.currency)} from Your adverts, and it goes live.` : 'You can follow it in Your adverts.'}</p>
            <Link to="/adverts" replace className="btn primary small">Your adverts</Link>
          </div>
        ) : (
          <form className="adform-steps" onSubmit={submit}>
            <section className="card adform-step">
              <h2>Your business</h2>
              <label className="field"><span>Business name</span><input value={form.businessName} onChange={set('businessName')} maxLength={60} required /></label>
              <label className="field"><span>One line about it</span><input value={form.tagline} onChange={set('tagline')} placeholder="Fresh bread, baked every morning" maxLength={90} /></label>
            </section>
            <section className="card adform-step">
              <h2>How it looks</h2>
              <div className="adform-media">
                <ImagePick round label="Logo" hint="Square" value={form.logo} onChange={set('logo')} />
                <ImagePick label="Cover photo" hint="Shows at the top of your ad" value={form.cover} onChange={set('cover')} />
              </div>
              <VideoPick value={form.video} onChange={set('video')} onBusy={setBusy} />
              <div className="field"><span>Colour</span>
                <span className="adform-swatches" role="radiogroup" aria-label="Brand colour">
                  {ACCENTS.map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={form.accent === c} className={form.accent === c ? 'on' : ''} style={{ background: c }} onClick={() => set('accent')(c)} aria-label={c} />
                  ))}
                </span>
              </div>
            </section>
            <section className="card adform-step">
              <h2>Where people go</h2>
              <label className="field"><span>Website or page (optional)</span><input value={form.link} onChange={set('link')} inputMode="url" autoCapitalize="none" maxLength={200} /></label>
              <label className="field"><span>Words on the button</span><input value={form.ctaLabel} onChange={set('ctaLabel')} placeholder="Order now" maxLength={20} /></label>
              <label className="field"><span>Your email, so we can reach you</span><input type="email" value={form.contactEmail} onChange={set('contactEmail')} autoComplete="email" required /></label>
              <label className="field"><span>Phone or WhatsApp (optional)</span><input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" maxLength={30} /></label>
            </section>
            <section className="card adform-step">
              <h2>Who sees it, and for how long</h2>
            {sizes.length > 1 && (
              <fieldset className="adform-choice"><legend>What size?</legend>
                <div className="adform-sizes">
                  {sizes.map((s) => (
                    <button key={s.id} type="button" aria-pressed={form.size === s.id} className={form.size === s.id ? 'on' : ''} onClick={() => set('size')(s.id)}>
                      <b>{s.name}{costOf(s.id) ? <em>{priceText(costOf(s.id), offer.currency)}</em> : null}</b><span>{s.gets}</span>
                    </button>
                  ))}
                </div>
                {form.size !== 'basic' && <textarea className="job-input" rows={3} value={form.details} onChange={set('details')} maxLength={DETAILS_MAX} placeholder="Describe what you offer" aria-label="Description" />}
              </fieldset>
            )}
            <fieldset className="adform-choice"><legend>How long should it run?</legend>
              <div className="chip-row">
                {[7, 14, 30].map((n) => <button key={n} type="button" aria-pressed={form.days === n} className={form.days === n ? 'on' : ''} onClick={() => set('days')(n)}>{n} days</button>)}
              </div>
            </fieldset>
            <fieldset className="adform-choice"><legend>Who should see it?</legend>
              <div className="chip-row">
                {REACH.map(([id, label]) => <button key={id} type="button" aria-pressed={form.reach === id} className={form.reach === id ? 'on' : ''} onClick={() => set('reach')(id)}>{label}</button>)}
              </div>
              {form.reach === 'city' && <input className="job-input" value={form.city} onChange={set('city')} placeholder="City, e.g. Lagos" maxLength={40} aria-label="City" required />}
              {form.reach === 'region' && (
                <select className="job-select" value={form.region} onChange={set('region')} aria-label="State" required>
                  <option value="" disabled>Pick a state in Nigeria</option>
                  {STATE_NAMES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              )}
              {form.reach === 'country' && (
                <select className="job-select" value={form.country} onChange={set('country')} aria-label="Country">
                  {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              )}
            </fieldset>
            {offer && <p className="adform-cost" role="status">{offSale ? 'That size isn’t on sale for this choice yet. Pick another.' : cost ? <><b>{priceText(cost, offer.currency)}</b> for {form.days} days. You pay after it’s approved.</> : <><b>Free for now.</b> {form.days} days, once it’s approved.</>}</p>}
            </section>
            <section className="card adform-step adform-preview">
              <h2>How it will look</h2>
              <AdCard ad={sizes.length > 1 && form.size === 'basic' ? { ...preview, details: '' } : preview} still small={sizes.length > 1 && form.size === 'basic'} />
            </section>
            <SiteNote place="ads.buy" />
            {error && <p className="auth-error">{error}</p>}
            <div className="composer-foot">
              <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>
              <button className="btn primary small" disabled={busy || offSale || notes.blocked || form.businessName.trim().length < 2}>{busy ? 'Sending…' : 'Send request'}</button>
            </div>
          </form>
        )}
      </div>
  )
}

// Real ads only. The example ads are sample content, hidden with the rest
// (src/data/seed.js SHOW_SAMPLES); with none, the panel just invites
// businesses to advertise.
const EXAMPLES = SHOW_SAMPLES ? FALLBACK_ADS : []
const useRailAds = () => {
  const [ads, setAds] = useState([])
  useEffect(() => {
    api.listAds().then((a) => setAds(a.length ? a : EXAMPLES)).catch(() => setAds(EXAMPLES))
  }, [])
  return ads
}

// The panel shows a few ads at a time and rotates through the rest.
const RAIL_SHOWN = 3
const windowOf = (list, start, n) => (list.length <= n ? list : Array.from({ length: n }, (_, k) => list[(start + k) % list.length]))

export function AdsRail() {
  const { user } = useApp()
  const { pathname } = useLocation()
  const ads = useRailAds()
  // Paying members see fewer (David, Dec 27).
  const shown = user?.planGives?.fewerAds ? 1 : RAIL_SHOWN
  const [active, setActive] = useState(0)
  // The panel floats beside the page and can be closed (Nuel, Nov 11: "Can
  // this float also I want it to be that it can be removed if we wanted to
  // without causing any difference"). Closing it gives the page its full
  // width; a small Ads button brings it back. Remembered on this device.
  const [closed, setClosed] = useState(() => { try { return localStorage.getItem('voidaj_ads_closed') === '1' } catch { return false } })
  const setAdsClosed = (v) => { setClosed(v); try { localStorage.setItem('voidaj_ads_closed', v ? '1' : '0') } catch { /* private mode */ } }

  useEffect(() => {
    if (ads.length <= shown) return
    const t = setInterval(() => setActive((i) => (i + 1) % ads.length), 6000)
    return () => clearInterval(t)
  }, [ads.length, shown])

  const navigate = useNavigate()
  // Not beside chats, admin, or the full-screen sign-in and welcome pages.
  // No adverts beside a legal page.
  const hidden = ['/chats', '/map', '/admin', '/auth', '/welcome', '/privacy', '/terms'].some((p) => pathname.startsWith(p))

  // The bar is part of the layout, so the page needs to know to make room.
  useEffect(() => {
    if (hidden || closed) return
    document.body.classList.add('has-ads-rail')
    return () => document.body.classList.remove('has-ads-rail')
  }, [hidden, closed])

  // Once the page is scrolled the adverts slip away, so they don't sit over
  // what's being read; they come back at the top of the page (David, Dec 19).
  useEffect(() => {
    if (hidden || closed) return
    // Hide past 60px, bring back under 20px, so widening the page into the
    // freed space can't make it flicker at the edge.
    const onScroll = () => {
      const on = document.body.classList.contains('ads-scrolled')
      if (!on && window.scrollY > 60) document.body.classList.add('ads-scrolled')
      else if (on && window.scrollY < 20) document.body.classList.remove('ads-scrolled')
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); document.body.classList.remove('ads-scrolled') }
  }, [hidden, closed, pathname])

  if (hidden) return null
  if (closed) {
    return (
      <button className="ads-reopen" onClick={() => setAdsClosed(false)} aria-label="Show adverts">
        <Icon name="tag" size={13} /> Adverts
      </button>
    )
  }

  return (
    <aside className="ads-rail ads-float" aria-label="Adverts">
      <div className="ads-rail-head">
        <div className="ads-rail-label"><Icon name="tag" size={12} /> Adverts</div>
        <button className="ads-close" onClick={() => setAdsClosed(true)} aria-label="Close adverts" title="Close"><Icon name="x" size={16} /></button>
      </div>
      <div className="ads-stack">
        {windowOf(ads, active, shown).map((ad, i) => <AdCard key={ad.id} ad={ad} small={ad.size === 'basic'} active={i === 0} onExample={() => navigate(user ? '/adverts/new' : '/auth')} />)}
      </div>
      <div className="ads-rail-foot">
        {user ? <Link to="/adverts" className="meta-dim">Your adverts</Link> : <span className="meta-dim">Your business here</span>}
        <button className="btn brand-outline small ads-rail-cta" onClick={() => navigate(user ? '/adverts/new' : '/auth')}>
          <Icon name="plus" size={13} /> Advertise
        </button>
      </div>
    </aside>
  )
}

// Ads inside the page itself, for phones, which have no room for the rail
// (My City). The highlighted one rotates like the rail.
export function HomeAds({ max: most = 4 }) {
  const { user } = useApp()
  const max = user?.planGives?.fewerAds ? 1 : most
  const navigate = useNavigate()
  const all = useRailAds()
  const [i, setI] = useState(0)
  const [open, setOpen] = useState(null)
  // They stay put while a finger is on one or one is open, so a slow tap
  // opens the advert that was tapped (QA robot, Dec 28).
  const [touching, setTouching] = useState(false)
  const held = touching || !!open
  useEffect(() => {
    if (!touching) return
    const off = () => setTouching(false)
    const ends = ['pointerup', 'pointercancel', 'blur']
    ends.forEach((e) => window.addEventListener(e, off))
    return () => ends.forEach((e) => window.removeEventListener(e, off))
  }, [touching])
  useEffect(() => {
    if (all.length <= max || held) return
    const t = setInterval(() => setI((n) => (n + 1) % all.length), 5000)
    return () => clearInterval(t)
  }, [all.length, max, held])
  const advertise = () => { setOpen(null); navigate(user ? '/adverts/new' : '/auth') }
  return (
    // Nuel, Nov 28: "We need to make this stand out a bit." Dec 19: "I'm
    // having design issues with this", so on phones each advert is a slim
    // bar edge to edge (name and line); tapping one opens the whole ad.
    <div className="partners-panel ads-standout ads-bars" aria-label="Adverts">
      <div className="ads-standout-head">
        <span className="ads-standout-tag"><Icon name="tag" size={12} /> Adverts</span>
        <button type="button" className="ads-bars-add" onClick={advertise}><Icon name="plus" size={12} /> Advertise</button>
      </div>
      {all.length === 0 && <button type="button" className="ad-bar ad-bar-empty" onClick={advertise}><Icon name="store" size={18} /><span className="ad-bar-text"><strong>Your business here</strong><span>Reach people near you. Tap to advertise.</span></span><Icon name="chevron-right" size={16} /></button>}
      <div className="ads-bars-list" onPointerDown={() => setTouching(true)}>
        {/* One button per place, not per advert, so none is swapped out from
            under a tap. */}
        {windowOf(all, i, max).map((ad, place) => (ad.size === 'premium' ? <AdCard key={ad.id} ad={ad} active /> :
          <button key={`place-${place}`} type="button" className="ad-bar" style={{ '--accent': ad.accent }} onClick={() => setOpen(ad)} aria-label={`Advert: ${ad.businessName}. Tap to see the full advert`}>
            <AdMark ad={ad} size={34} />
            <span className="ad-bar-text">
              <strong>{ad.businessName}</strong>
              <span>{ad.tagline}</span>
            </span>
            <Icon name="chevron-right" size={16} />
          </button>
        ))}
      </div>
      {open && (
        <Overlay onClick={() => setOpen(null)}>
          <div className="ad-full" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="ads-close ad-full-x" onClick={() => setOpen(null)} aria-label="Close advert"><Icon name="x" size={16} /></button>
            <AdCard ad={open} active onExample={advertise} />
          </div>
        </Overlay>
      )}
    </div>
  )
}

// Ads in search. When someone searches, one ad sits under the real
// matches: an ad whose name or tagline matches the search if there is
// one, otherwise one of the paying advertisers in turn. It is always
// labelled.
let adsCache = null
export function useAds() {
  const [ads, setAds] = useState(adsCache || EXAMPLES)
  useEffect(() => {
    if (adsCache) return
    api.listAds().then((a) => { adsCache = a.length ? a : EXAMPLES; setAds(adsCache) }).catch(() => {})
  }, [])
  return ads
}

export function pickSearchAd(ads, term) {
  if (!ads.length || term.length < 2) return null
  const words = term.toLowerCase().split(/\s+/).filter((w) => w.length > 1)
  const hit = ads.find((a) => words.some((w) => `${a.businessName} ${a.tagline}`.toLowerCase().includes(w)))
  if (hit) return hit
  const n = [...term].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)
  return ads[n % ads.length]
}

export function SearchAd({ ad }) {
  return (
    <div className="search-ad" style={{ '--accent': ad.accent }}>
      <AdMark ad={ad} />
      <div className="search-ad-text">
        <strong>{ad.businessName}</strong>
        <span>{ad.tagline}</span>
      </div>
      <span className="search-ad-tag">Advert</span>
    </div>
  )
}

// An advert inside the feed (Nuel, Dec 6–7; redesigned Dec 23: "Remove
// sponsored and write advert. Remove the .com"): the picture first with an
// Advert label on it, then who it's from, their line and one wide button.
export function SponsoredPost({ ad }) {
  useEffect(() => {
    if (shownAds.has('feed:' + ad.id)) return
    shownAds.add('feed:' + ad.id); api.track('ad_impression', ad.id)
  }, [ad.id])
  const cover = coverOf(ad)
  const to = adTarget(ad)
  const tapped = () => api.track('ad_click', ad.id)
  const inner = (
    <>
      <span className="sp-cover" style={cover ? { backgroundImage: `url(${cover})` } : undefined}>
        <span className="sp-label">Advert</span>
      </span>
      <span className="sp-body">
        <span className="sp-head"><AdMark ad={ad} size={40} /><strong>{ad.businessName}</strong></span>
        {ad.tagline && <span className="sp-line">{ad.tagline}</span>}
        <span className="sp-cta">{ad.ctaLabel || 'Learn more'} <Icon name="arrow" size={15} /></span>
      </span>
    </>
  )
  return /^https?:/.test(to)
    ? <a className="card sponsored-post" style={{ '--accent': ad.accent }} href={to} target="_blank" rel="noopener noreferrer sponsored" onClick={tapped}>{inner}</a>
    : <Link className="card sponsored-post" style={{ '--accent': ad.accent }} to={to} onClick={tapped}>{inner}</Link>
}
// The biggest size also pops up now and then: a card at the foot of the page
// that doesn't block it, with a line that shrinks as its time runs out and a
// close button. Founders set how long, how soon and how often a day. Never
// while someone is typing, looking at something open, or anywhere they sign
// up, pay, chat, post or change settings: only on the pages listed here.
const POPUP_PAGES = ['/home', '/explore', '/events', '/communities', '/jobs', '/services', '/businesses']
const OPENED = Date.now()
const popupKey = (id) => `voidaj_adpop_${id}`
const popupsToday = (id) => { try { const [day, n] = (localStorage.getItem(popupKey(id)) || '').split('|'); return day === new Date().toDateString() ? Number(n) || 0 : 0 } catch { return Infinity } }
const occupied = () => document.hidden || /[?&](paystack|reference)=/.test(window.location.search)
  || !!document.querySelector('[role="dialog"], [role="alertdialog"], .story-viewer, .feed-composer.open')
  || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || !!document.activeElement?.isContentEditable
  || [...document.querySelectorAll('textarea')].some((t) => t.value.trim())

export function AdPopup() {
  const { user } = useApp()
  const { pathname } = useLocation()
  const [now, setNow] = useState(null) // { ad, seconds }
  const [left, setLeft] = useState(1)
  const [held, setHeld] = useState(false)
  const here = !!user && !user.planGives?.fewerAds && POPUP_PAGES.includes(pathname)
  useEffect(() => {
    if (!here) { setNow(null); return undefined }
    let feed = null
    let asked = false
    const t = setInterval(async () => {
      if (occupied() || asked) return
      if (!feed) { asked = true; feed = await api.adFeed().catch(() => null); asked = false }
      const count = popupsToday(user.id)
      if (!feed?.popup || count >= feed.popup.perDay) return clearInterval(t)
      if (Date.now() - OPENED < feed.popup.wait * 1000 || occupied()) return
      const tops = feed.ads.filter((a) => a.size === 'premium')
      clearInterval(t)
      try { localStorage.setItem(popupKey(user.id), `${new Date().toDateString()}|${count + 1}`) } catch { return }
      setLeft(1); setHeld(false); setNow({ ad: tops[(new Date().getDate() + count) % tops.length], seconds: feed.popup.seconds })
    }, 2500)
    return () => clearInterval(t)
  }, [here, user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!now || held) return undefined
    const t = setInterval(() => { if (!document.hidden) setLeft((x) => x - 0.05 / now.seconds) }, 50)
    return () => clearInterval(t)
  }, [now, held])
  useEffect(() => { if (left <= 0) setNow(null) }, [left])
  if (!now) return null
  return (
    <aside className="ad-pop card" aria-label={`Advert: ${now.ad.businessName}`} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <span className="ad-pop-line" role="timer" aria-label={`Closes in ${Math.max(1, Math.ceil(left * now.seconds))} seconds`}><i style={{ width: `${Math.max(0, left) * 100}%` }} /></span>
      <button type="button" className="ads-close ad-full-x" onClick={() => setNow(null)} aria-label="Close advert"><Icon name="x" size={16} /></button>
      <AdCard ad={now.ad} active />
    </aside>
  )
}

// Adverts that run between posts: every size but the smallest.
export const feedAdsOf = (ads) => realAds(ads).filter((a) => a.size !== 'basic')
export const realAds = (ads) => ads.filter((a) => !isExample(a))
