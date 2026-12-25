// VOIDAJ Badges — screens 12–14 of Nuel's mockup v2.0 (Nov 2):
// "Recognize, reward and express your journey on VOIDAJ."
//   My Badges — what you've earned and made, plus your citizen level.
//   Discover  — every badge and how to earn it.
//   Create    — make your own (name + style). Earn · Gift · Buy along the
//               top: Gift and Buy wait for payments, so they say so.
// Tapping a badge opens its details, where you can show or hide it.
import { useEffect, useRef, useState } from 'react'
import { compressPhoto } from '../components/Media.jsx'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from '../components/Icons.jsx'
import { Avatar } from '../components/bits.jsx'
import { Overlay } from '../components/Overlay.jsx'

export const BADGE_STYLES = ['violet', 'blue', 'teal', 'gold', 'red', 'green', 'orange', 'silver']
const ICON = { origin: 'globe', 'early-explorer': 'compass', verified: 'badge-check', 'first-post': 'edit', 'top-contributor': 'star', thinker: 'chat', supporter: 'heart', connector: 'community', 'community-builder': 'users', 'event-host': 'calendar', weaver: 'shuffle', 'trusted-hand': 'wrench', 'well-known': 'award', recruiter: 'user-plus', ambassador: 'megaphone' }

// The badge itself: a glossy shield in its colour.
export function BadgeArt({ badge, size = 64, locked = false }) {
  return (
    <span className={`bd-art bd-${badge.style || 'violet'} ${locked ? 'locked' : ''} ${badge.image ? 'has-img' : ''}`} style={{ '--s': `${size}px` }} aria-hidden="true">
      {badge.image ? <img src={badge.image} alt="" loading="lazy" /> : <Icon name={badge.custom ? 'star' : ICON[badge.id] || 'award'} size={Math.round(size * 0.42)} />}
    </span>
  )
}

export function LevelCard({ j, compact = false }) {
  if (!j) return null
  return (
    <div className={`card lv-card ${compact ? 'compact' : ''}`}>
      <div className="lv-top">
        <span className="lv-rank">{j.level.level + 1}</span>
        <span className="lv-text">
          <b>{j.level.title}</b>
          <em>{j.next ? `${j.toNext} points to ${j.next.name}` : 'Top of the city'} · {j.points} points</em>
        </span>
      </div>
      <div className="lv-bar" role="progressbar" aria-valuenow={j.progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(4, j.progress)}%` }} /></div>
      {!compact && (
        <ol className="lv-steps">
          {j.levels.map((l) => (
            <li key={l.level} className={l.level < j.level.level ? 'done' : l.level === j.level.level ? 'now' : ''}>
              <b>{l.name}</b><em>{l.at} pts · {l.blurb}</em>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

// Invite friends (Nuel, Nov 12: "create something whereby people can refer
// other people to join and that increases their status… the more people
// they refer the bar increases to a new status"). Each friend who joins
// from your link is worth points towards your next citizen level, once
// they're active (Dec 23), and counts towards referral unlocks (/invite).
export const REFERRAL_POINTS = 10
export function InviteCard({ user, count, label = 'joined' }) {
  const [copied, setCopied] = useState(false)
  const link = `${location.origin}/auth?ref=${encodeURIComponent(user.id)}`
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Join me on VOIDAJ', text: 'Connect. Discover. Grow. Join me on VOIDAJ:', url: link })
      else { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    } catch { /* closed */ }
  }
  return (
    <section className="card bd-section bd-invite">
      <div className="row-head"><h2>Invite friends, rise faster</h2><span className="meta-dim">{count} {label}</span></div>
      <p className="meta-dim">Every active friend adds <b>{REFERRAL_POINTS} points</b> to your bar and counts towards your unlocks: extras at 5, 15, 30 and 50 friends. A friend counts once they confirm their email and post or join a community in their first week. <Link to="/invite">See what you unlock</Link></p>
      <div className="bd-invite-row">
        <input readOnly value={link} aria-label="Your invite link" onFocus={(e) => e.target.select()} />
        <button className="btn primary small" onClick={share}><Icon name={copied ? 'check' : 'share'} size={14} /> {copied ? 'Copied' : 'Share link'}</button>
      </div>
    </section>
  )
}

// Which badge shows on your photo, wherever your photo appears (Nuel,
// Nov 27 and Dec 3). "Usual" keeps the level number on your profile only.
function PhotoBadge({ user, setUser, badges, level }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const now = user.photoBadge?.kind === 'badge' ? user.photoBadge.id : user.photoBadge?.kind || ''
  const pick = async (id) => {
    if (id === now || busy) return
    setBusy(id || 'usual'); setError('')
    try { setUser(await api.setPhotoBadge(id)) } catch (e) { setError(e.message) }
    setBusy('')
  }
  const options = [
    { id: '', name: 'Usual', art: <span className="pb-word">Lv {level.level + 1}</span>, hint: 'Your level, on your profile only' },
    { id: 'level', name: 'Level, everywhere', art: <span className="pb-level">{level.level + 1}</span> },
    ...badges.map((b) => ({ id: b.id, name: b.name, art: <BadgeArt badge={b} size={40} /> })),
    { id: 'none', name: 'Nothing', art: <Icon name="x" size={20} /> },
  ]
  return (
    <section className="card bd-section pb-card">
      <div className="pb-head">
        <Avatar user={user} size={72} level />
        <span><h2>On your photo</h2><p className="meta-dim">Pick a badge or your level to show on your profile photo, wherever people see it.</p></span>
      </div>
      <div className="pb-options" role="radiogroup" aria-label="What shows on your photo">
        {options.map((o) => (
          <button key={o.id || 'usual'} type="button" role="radio" aria-checked={now === o.id} title={o.hint} className={now === o.id ? 'on' : ''} disabled={!!busy} onClick={() => pick(o.id)}>
            <span className="pb-art">{o.art}</span><span>{o.name}</span>
          </button>
        ))}
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  )
}

function BadgeSheet({ badge, mine, onClose, onChange }) {
  const [busy, setBusy] = useState(false)
  const toggle = async () => { setBusy(true); try { onChange(await api.setBadgeHidden(badge.id, !badge.hidden)) } finally { setBusy(false); onClose() } }
  const remove = async () => { setBusy(true); try { onChange(await api.deleteBadge(badge.id)) } finally { setBusy(false); onClose() } }
  return (
    <Overlay className="sheet-backdrop" onClick={onClose}>
      <div className="sheet bd-detail" role="dialog" aria-label={badge.name} onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn subtle bd-close" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        <BadgeArt badge={badge} size={112} locked={!badge.earned && !badge.custom} />
        <h2>{badge.name}</h2>
        <span className={`bd-state ${badge.earned || badge.custom ? 'on' : ''}`}>{badge.custom ? 'Made by you' : badge.earned ? 'Earned' : 'Not earned yet'}</span>
        <p className="meta-dim">{badge.custom ? 'A badge you created to show on your profile.' : `Awarded for: ${badge.how.toLowerCase()}.`}</p>
        {mine && (badge.earned || badge.custom) && (
          <div className="bd-detail-actions">
            <button className="btn primary" disabled={busy} onClick={toggle}><Icon name="eye" size={15} /> {badge.hidden ? 'Show on my profile' : 'Hide from my profile'}</button>
            {badge.custom && <button className="btn ghost" disabled={busy} onClick={remove}><Icon name="trash" size={15} /> Delete</button>}
          </div>
        )}
      </div>
    </Overlay>
  )
}

export default function Badges() {
  const { user, setUser } = useApp()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = ['mine', 'discover', 'create'].includes(params.get('tab')) ? params.get('tab') : 'mine'
  const setTab = (t) => setParams(t === 'mine' ? {} : { tab: t }, { replace: true })
  const [j, setJ] = useState(null)
  const [open, setOpen] = useState(null)
  const [mode, setMode] = useState('create')
  const [name, setName] = useState('')
  const [style, setStyle] = useState('violet')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [image, setImage] = useState('')
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef(null)
  const pickImage = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true); setError('')
    try { setImage(await api.uploadImage((await compressPhoto(file)).src, 'badge')) } catch (err) { setError(err.message) }
    setUploading(false)
  }

  useEffect(() => { if (user) api.journey('me').then(setJ).catch(() => {}) }, [user?.id])
  if (!user) {
    return (
      <div className="page"><div className="card feed-empty">
        <BadgeArt badge={{ id: 'early-explorer', style: 'violet' }} size={72} />
        <strong>Badges show your journey on VOIDAJ</strong>
        <button className="btn primary small" onClick={() => navigate('/auth')}>Step in to start earning</button>
      </div></div>
    )
  }
  // Making badges comes with the paid plans (server/plans.js).
  const room = j ? j.canMakeBadge : null
  const mine = j ? [...j.badges, ...j.custom] : []
  const create = async (e) => {
    e.preventDefault(); setBusy(true); setError('')
    try { setJ(await api.createBadge(name, style, image)); setName(''); setImage(''); setTab('mine') } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <div className="page bd-page">
      <header className="bd-hero">
        <span className="bd-hero-mark"><Icon name="award" size={30} /></span>
        <h1>VOIDAJ Badges</h1>
        <p className="meta-dim">Recognise, reward and express your journey on VOIDAJ.</p>
      </header>

      <div className="seg float-bar" role="tablist">
        {[['mine', 'My Badges'], ['discover', 'Discover'], ['create', 'Create']].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {!j && <p className="meta-dim">Loading…</p>}

      {j && tab === 'mine' && (
        <>
          <LevelCard j={j} />
          <PhotoBadge user={user} setUser={setUser} badges={mine.filter((b) => !b.hidden)} level={j.level} />
          <InviteCard user={user} count={j.stats?.referrals ?? 0} label="active" />
          <section className="card bd-section">
            <div className="row-head"><h2>Your badges ({mine.length})</h2><button className="link-btn" onClick={() => setTab('discover')}>See all</button></div>
            {mine.length === 0 ? <p className="meta-dim">No badges yet. Post, spark, join communities and host events to earn them.</p> : (
              <div className="bd-grid">
                {mine.map((b) => (
                  <button key={b.id} className={`bd-tile ${b.hidden ? 'is-hidden' : ''}`} onClick={() => setOpen(b)}>
                    <BadgeArt badge={b} size={64} />
                    <b>{b.name}</b>
                    {b.hidden && <em><Icon name="eye" size={11} /> Hidden</em>}
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {j && tab === 'discover' && (
        <section className="card bd-section">
          <div className="row-head"><h2>Every badge</h2><span className="meta-dim">{j.catalog.filter((b) => b.earned).length} of {j.catalog.length} earned</span></div>
          <div className="bd-list">
            {j.catalog.map((b) => (
              <button key={b.id} className="bd-row" onClick={() => setOpen({ ...b, hidden: j.badges.find((x) => x.id === b.id)?.hidden })}>
                <BadgeArt badge={b} size={46} locked={!b.earned} />
                <span><b>{b.name}</b><em>{b.how}</em></span>
                {b.earned ? <span className="bd-chip on"><Icon name="check" size={12} /> Earned</span> : <span className="bd-chip"><Icon name="lock" size={12} /> Locked</span>}
              </button>
            ))}
          </div>
        </section>
      )}

      {j && tab === 'create' && (
        <section className="card bd-section bd-create">
          <h2>Get or create badges</h2>
          <div className="seg small" role="tablist">
            {[['earn', 'Earn'], ['gift', 'Gift'], ['buy', 'Buy'], ['create', 'Create']].map(([id, label]) => (
              <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? 'on' : ''} onClick={() => setMode(id)}>{label}</button>
            ))}
          </div>
          {mode === 'earn' && <p className="meta-dim">Badges are earned by taking part. <button className="link-btn" onClick={() => setTab('discover')}>See how to earn each one</button>.</p>}
          {(mode === 'gift' || mode === 'buy') && (
            <div className="bd-soon"><Icon name="clock" size={18} /><span><b>Coming soon</b><em>{mode === 'gift' ? 'Send a badge to someone (they accept it before it shows).' : 'Exclusive badges you can buy.'} This opens when payments go live.</em></span></div>
          )}
          {mode === 'create' && room === false && (
            <div className="bd-soon"><Icon name="lock" size={18} /><span><b>{j.custom.length ? 'You’ve made the badges your plan allows' : 'Make your own badge with a paid plan'}</b><em>{j.custom.length ? 'Yours stay. Delete one to make another. ' : 'Pro and Business each let you design one badge for your profile. '}<Link to="/settings/plan">See plans</Link></em></span></div>
          )}
          {mode === 'create' && room && (
            <form onSubmit={create} className="bd-form">
              <BadgeArt badge={{ custom: true, style, image }} size={110} />
              <div className="bd-field"><span>Picture (optional)</span>
                <div className="bd-img-row">
                  <button type="button" className="btn ghost small" onClick={() => fileInput.current?.click()} disabled={uploading}>
                    <Icon name={uploading ? 'clock' : 'camera'} size={14} /> {uploading ? 'Uploading…' : image ? 'Change picture' : 'Upload your own picture'}
                  </button>
                  {image && <button type="button" className="link-btn" onClick={() => setImage('')}>Remove</button>}
                </div>
                <em className="meta-dim">A square picture works best. It sits inside the badge shield, coloured by the style you pick.</em>
                <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden onChange={pickImage} />
              </div>
              <label className="bd-field"><span>Badge name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Team Lead" maxLength={32} />
              </label>
              <div className="bd-field"><span>Style</span>
                <div className="bd-styles" role="radiogroup" aria-label="Style">
                  {BADGE_STYLES.map((s) => (
                    <button key={s} type="button" role="radio" aria-checked={style === s} aria-label={s} className={`bd-swatch bd-${s} ${style === s ? 'on' : ''}`} onClick={() => setStyle(s)}><Icon name="star" size={16} /></button>
                  ))}
                </div>
              </div>
              {error && <p className="auth-error">{error}</p>}
              <button className="btn primary" disabled={busy || uploading || name.trim().length < 2}>{busy ? 'Creating…' : 'Create badge'}</button>
            </form>
          )}
        </section>
      )}

      <Link to="/profile/me" className="btn ghost small bd-back"><Icon name="user" size={14} /> Back to my profile</Link>
      {open && <BadgeSheet badge={open} mine onClose={() => setOpen(null)} onChange={setJ} />}
    </div>
  )
}
