// Hub: the one place to make anything. A card for posting, then short lists
// grouped by what they're for, each row with its own coloured icon and no
// photos (Nuel, Dec 28). Post opens the composer right here, on top of the
// page; everything else opens as a page of its own.
import { useEffect } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { Icon, IconTile } from '../components/Icons.jsx'
import { FeedComposer } from '../components/Feed.jsx'
import { FEATURES } from '../features.js'
import PageTip from '../components/PageTip.jsx'
import { Overlay } from '../components/Overlay.jsx'

const GROUPS = [
  { title: 'Bring people together', rows: [
    { id: 'event', icon: 'calendar', tone: 'pink', title: 'Create an event', sub: 'Host an experience', to: '/events/new' },
    { id: 'community', icon: 'community', tone: 'teal', title: 'Start a community', sub: 'Connect people with a shared interest', to: '/communities/new' },
  ] },
  { title: 'Create opportunities', rows: [
    { id: 'job', icon: 'briefcase', tone: 'orange', title: 'Post a job', sub: 'Find the right people', to: '/jobs/new' },
    { id: 'service', icon: 'hand-coins', tone: 'red', title: 'Offer a service', sub: 'Show what you can do', to: '/services/new' },
    { id: 'business', icon: 'store', tone: 'green', title: 'Add a business', sub: 'Give it a page of its own', to: '/business/new' },
  ] },
  { title: 'More of you', rows: [
    { id: 'voice', icon: 'megaphone', tone: 'blue', title: 'Add a voice', sub: 'A page for one side of who you are', to: '/voices/new', on: FEATURES.vis },
  ].filter((r) => r.on !== false) },
].filter((g) => g.rows.length)
const SOON = [
  { id: 'trip', icon: 'car', tone: 'indigo', title: 'Trip', sub: 'Offer or find a ride — road trips and carpools', on: FEATURES.trips },
  { id: 'organization', icon: 'layers', tone: 'yellow', title: 'Organization', sub: 'Schools, NGOs, churches, associations', on: FEATURES.organization },
].filter((r) => r.on !== false)

// Drawn here, so it takes the colours of whatever theme is on.
function PostArt() {
  return (
    <svg className="hub-art" viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="54" className="hub-art-disc" />
      <g transform="rotate(-14 60 60)">
        <rect x="30" y="20" width="60" height="80" rx="12" className="hub-art-card" />
        <rect x="38" y="29" width="44" height="36" rx="6" className="hub-art-photo" />
        <circle cx="71" cy="39" r="5" className="hub-art-lit" />
        <path d="M38 61l13-15 10 10 7-7 14 13v0a6 6 0 0 1-6 3H44a6 6 0 0 1-6-4z" className="hub-art-lit" />
        <path d="M40 77h40M40 87h26" className="hub-art-line" />
      </g>
      <path d="M104 14v20M94 24h20" className="hub-art-line" />
    </svg>
  )
}

function Sheet({ title, icon, tone, onClose, children }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <Overlay className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <IconTile name={icon} tone={tone} size={36} />
          <strong>{title}</strong>
          <button className="icon-btn subtle" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </div>
        {children}
      </div>
    </Overlay>
  )
}

export default function AddHub() {
  const { user, loading } = useApp()
  const navigate = useNavigate()
  // ?pick=post (from Home's icons) opens the composer; the old event link goes to its page.
  const [params, setParams] = useSearchParams()
  const picking = params.get('pick') === 'post' ? 'post' : null
  const open = (id) => setParams(id ? { pick: id } : {}, { replace: !id })
  const close = () => setParams({}, { replace: true })

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />

  if (params.get('pick') === 'event') return <Navigate to="/events/new" replace />

  return (
    <div className="page addhub2">
      <PageTip id="create" title="Make something">Pick what you want to share. Posts open right here; the rest take you to their own page.</PageTip>
      <header className="page-head addhub-head">
        <h1>What are you making{user.name ? `, ${user.name.split(' ')[0]}` : ''}?</h1>
        <p className="meta-dim">Every connection starts somewhere.</p>
      </header>

      <button type="button" className="hub-post" onClick={() => open('post')}>
        <span className="hub-post-text">
          <Icon name="edit" size={26} />
          <b>Share something</b>
          <span>A thought, a moment or an idea.</span>
          <span className="hub-post-go">Create post <Icon name="arrow" size={15} /></span>
        </span>
        <PostArt />
      </button>

      {GROUPS.map((g) => (
        <section key={g.title} className="hub-group">
          <h2>{g.title}</h2>
          <div className="card hub-rows">
            {g.rows.map((r) => (
              <Link key={r.id} to={r.to} className="hub-row">
                <IconTile name={r.icon} tone={r.tone} size={46} iconSize={21} />
                <span className="hub-row-text"><b>{r.title}</b><span>{r.sub}</span></span>
                <Icon name="chevron-right" size={18} />
              </Link>
            ))}
          </div>
        </section>
      ))}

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

      {picking === 'post' && (
        <Sheet title="New post" icon="edit" tone="violet" onClose={close}>
          <FeedComposer start defaultAudience="public" onCancel={close} onPosted={(p) => navigate(`/post/${p.id}`)} />
        </Sheet>
      )}
    </div>
  )
}
