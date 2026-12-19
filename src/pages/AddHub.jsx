// Add Hub — "Add to VOIDAJ", the one place to create anything, laid out
// like Nuel's mockup: a list of rows, each with its own coloured icon.
// Post opens the composer right here, on top of the page (it used to jump
// to a community picker at the bottom — Nuel: "it just takes me to a
// weird spot down the bottom"), and can go to Public, your City or a
// community. Event opens its form the same way, and can be Public, City
// or a community too (Nuel, Oct 28: "post an event without going through
// community route").
import { useEffect } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { Icon, IconTile } from '../components/Icons.jsx'
import { FeedComposer } from '../components/Feed.jsx'
import { EventForm } from '../components/EventForm.jsx'
import { FEATURES } from '../features.js'
import PageTip from '../components/PageTip.jsx'

// Each tile's colour, used for its glow (Nuel, Nov 18: "give us something
// cool here"). Post and Event are the big ones: they're made most often.
const TONE = { violet: '#7C3AED', pink: '#DB2777', orange: '#EA580C', red: '#DC2626', teal: '#0D9488', green: '#16A34A', blue: '#2563EB' }
const ROWS = [
  { id: 'post', icon: 'edit', tone: 'violet', title: 'Post', big: true, eg: 'A photo, a thought, a question', sub: 'Share photos, updates and ideas — public, your city or a community', sheet: true },
  { id: 'event', icon: 'calendar', tone: 'pink', title: 'Event', big: true, eg: 'Meetups, classes, parties', sub: 'A meetup, class or gathering — public, your city or a community', sheet: true },
  { id: 'job', icon: 'briefcase', tone: 'orange', title: 'Job', sub: 'Find help — paid work, volunteering, free help or a skill swap', to: '/jobs?post=1' },
  { id: 'service', icon: 'hand-coins', tone: 'red', title: 'Service', sub: 'Show what you can do, proof of past work and when you’re free', to: '/services?new=1' },
  { id: 'community', icon: 'community', tone: 'teal', title: 'Community', sub: 'Bring people together around a place or a passion', to: '/communities/new' },
  { id: 'business', icon: 'store', tone: 'green', title: 'Business', sub: 'Showcase your business, services or products', to: '/business/new' },
  { id: 'voice', icon: 'megaphone', tone: 'blue', title: 'Voice', sub: 'A focused page for one side of who you are', to: '/voices/new', on: FEATURES.vis },
].filter((r) => r.on !== false)
const SOON = [
  { id: 'trip', icon: 'car', tone: 'indigo', title: 'Trip', sub: 'Offer or find a ride — road trips and carpools', on: FEATURES.trips },
  { id: 'organization', icon: 'layers', tone: 'yellow', title: 'Organization', sub: 'Schools, NGOs, churches, associations', on: FEATURES.organization },
].filter((r) => r.on !== false)

// A picture for what each thing is, washed in the card's own colour so the
// colours still tell them apart (Nuel, Dec 6: "image representing what it's
// about but still with the colour concept").
const PHOTO = {
  post: '/images/communities/lagos-lens-collective.jpg',
  event: '/images/events/ev-pitch-night.jpg',
  job: '/images/jobs/plumbing.jpg',
  service: '/images/jobs/carpentry.jpg',
  community: '/images/communities/african-startup-network.jpg',
  business: '/images/communities/balogun-market-hub.jpg',
}

function Sheet({ title, icon, tone, onClose, children }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div className="modal-backdrop sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <IconTile name={icon} tone={tone} size={36} />
          <strong>{title}</strong>
          <button className="icon-btn subtle" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export default function AddHub() {
  const { user, loading } = useApp()
  const navigate = useNavigate()
  // ?pick=post or ?pick=event (from Home's icons) opens that sheet.
  const [params, setParams] = useSearchParams()
  const picking = ['post', 'event'].includes(params.get('pick')) ? params.get('pick') : null
  const open = (id) => setParams(id ? { pick: id } : {}, { replace: !id })
  const close = () => setParams({}, { replace: true })

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />

  return (
    <div className="page addhub2">
      <PageTip id="create" title="Make something">Pick what you want to share. Posts and events open right here; the rest take you to their own form.</PageTip>
      <header className="page-head addhub-head">
        <span className="addhub-eyebrow"><Icon name="sparkle" size={13} /> Create</span>
        <h1>What are you making{user.name ? `, ${user.name.split(' ')[0]}` : ''}?</h1>
        <p className="meta-dim">Share, create and connect opportunities.</p>
      </header>

      <div className="addhub-bento stagger">
        {ROWS.map((r) => {
          const body = (
            <>
              <span className="addhub-glow" aria-hidden="true" />
              {PHOTO[r.id] && <span className="addhub-photo" aria-hidden="true"><img src={PHOTO[r.id]} alt="" loading="lazy" decoding="async" /></span>}
              <IconTile name={r.icon} tone={r.tone} size={r.big ? 58 : 46} iconSize={r.big ? 26 : 21} />
              <span className="addhub-tile-text">
                <b>{r.title}</b>
                <em>{r.sub}</em>
                {r.eg && <span className="addhub-eg">{r.eg}</span>}
              </span>
              <span className="addhub-go" aria-hidden="true"><Icon name="arrow" size={16} /></span>
            </>
          )
          const props = { className: `addhub-tile${r.big ? ' big' : ''}`, style: { '--tone': TONE[r.tone] || 'var(--brand)' } }
          return r.to
            ? <Link key={r.id} to={r.to} {...props}>{body}</Link>
            : <button key={r.id} type="button" {...props} onClick={() => open(r.id)}>{body}</button>
        })}
      </div>

      {SOON.length > 0 && (
        <>
          <h2 className="addhub-soon-head">Coming soon</h2>
          <div className="addhub-list soon">
            {SOON.map((r) => (
              <div key={r.id} className="card addhub-row soon" aria-disabled="true">
                <IconTile name={r.icon} tone={r.tone} size={48} iconSize={22} />
                <span className="addhub-row-text"><b>{r.title} <span className="soon-badge">Coming soon</span></b><em>{r.sub}</em></span>
              </div>
            ))}
          </div>
        </>
      )}

      <section className="addhub-banner">
        <div>
          <strong>Collab. Create. Grow.</strong>
          <span>Turn your ideas into opportunities with VOIDAJ.</span>
          <Link to="/communities/new" className="btn small addhub-banner-btn">Start a community <Icon name="arrow" size={14} /></Link>
        </div>
        <Icon name="rocket" size={64} className="addhub-banner-art" />
      </section>

      {picking === 'post' && (
        <Sheet title="New post" icon="edit" tone="violet" onClose={close}>
          <FeedComposer start defaultAudience="public" onCancel={close} onPosted={(p) => navigate(`/post/${p.id}`)} />
        </Sheet>
      )}
      {picking === 'event' && (
        <Sheet title="New event" icon="calendar" tone="pink" onClose={close}>
          <EventForm onCancel={close} onCreated={(ev) => navigate(`/event/${ev.id}`)} />
        </Sheet>
      )}
    </div>
  )
}
