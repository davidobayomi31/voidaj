// Profile — laid out like Nuel's mockup: a cover photo, the profile photo
// in a glowing ring with a verified tick, name, @username, headline and
// location, then Posts · Followers · Following · Connections, actions,
// badges, the VOIDAJ ID card, and tabs: Posts · About · Communities ·
// Activity · Badges (· Saved on your own).
// Followers and connections are different things (Nuel, Oct 25):
// followers are anyone who follows you; connections are the people you
// pick out — "I would wanna check out your connections not your followers".
// Works for everyone: your own (/profile/me), any member (/profile/:id)
// and shareable links (/u/:handle). Your own adds the VIS tabs, location
// privacy, editing, and your private job tracker.
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { useParams, Link, Navigate, useSearchParams, useNavigate } from 'react-router-dom'
import * as api from '../api.js'
import { useApp } from '../state.jsx'
import { COMMUNITIES } from '../data/seed.js'
import { useSeo, isSampleId } from '../seo.js'
import { useCommunities } from '../communities.js'
import { Icon, IconTile } from '../components/Icons.jsx'
import { Avatar, CommunityCard, TagPills, FavoriteButton } from '../components/bits.jsx'
import { toast } from '../components/Toast.jsx'
import { VoidajMark } from '../components/VoidajMark.jsx'
import { CoverPicker } from '../components/CoverPicker.jsx'
import { FeedPost } from '../components/Feed.jsx'
import { useCheckedFavorites } from '../favorites.js'
import { PortfolioSection } from '../components/Portfolio.jsx'
import { JobHistory } from '../components/JobHistory.jsx'
import { VoicesSection, CopyLink, SECTION_CATALOG } from '../components/Voices.jsx'
import { VoiceSections } from './Voice.jsx'
import { FEATURES } from '../features.js'
import { BadgeArt } from './Badges.jsx'
import { AboutSection } from '../components/Socials.jsx'
import { OCCUPATIONS } from '../components/JobPeople.jsx'
import { ReviewsPanel, ProfileMore } from '../components/Trust.jsx'
import { showVerifiedTick, verifiedLabel, verifiedLongLabel } from '../verification.js'
import { flagOf } from '../countries.js'
import { findCity } from '../places.js'
import { GENDER_OPTIONS, isGenderCode, genderLabel } from '../gender.js'
import { NameBadges, BlueCheck, PlanBadge, DecorBadge } from '../components/Badges.jsx'
import { hasBlueCheck, BLUE_CHECK_NOTE } from '../verification.js'
import { ForwardButton } from '../components/ForwardButton.jsx'
import { Overlay } from '../components/Overlay.jsx'

const PRIVACY_LEVELS = [
  { id: 'exact', label: 'Exact area' },
  { id: 'city-only', label: 'City only' },
  { id: 'hidden', label: 'Hidden' },
]
const TABS = [
  { id: 'posts', label: 'Posts' },
  { id: 'about', label: 'About' },
  { id: 'communities', label: 'Communities' },
  { id: 'activity', label: 'Activity' },
  { id: 'badges', label: 'Badges' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'saved', label: 'Saved', mine: true },
]
const LISTS = [
  { id: 'followers', label: 'Followers' },
  { id: 'following', label: 'Following' },
  { id: 'connections', label: 'Connections' },
]
const listOfWords = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean)
const ACTIVITY_ICON = { post: 'chat', community: 'community', event: 'calendar', job: 'wrench' }

// "Active now", or roughly when they were last around.
function presenceText(user) {
  if (user.active) return 'Active now'
  if (!user.lastSeenAt) return null
  const m = Math.floor((Date.now() - user.lastSeenAt) / 60000)
  if (m < 60) return `Active ${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `Active ${h}h ago`
  const d = Math.floor(h / 24)
  return d < 7 ? `Active ${d}d ago` : null
}
const ago = (ts) => {
  const m = Math.floor((Date.now() - ts) / 60000)
  if (m < 60) return `${Math.max(1, m)}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  return d < 30 ? `${d}d ago` : new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
const joined = (ts) => (ts ? new Date(ts).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : null)

function locationFor(user, isMe) {
  if (isMe) {
    if (user.privacy === 'hidden') return 'Location hidden'
    if (user.privacy === 'city-only') return user.city
    return [user.area, user.city].filter(Boolean).join(', ')
  }
  return [user.area, user.city].filter(Boolean).join(', ') || 'Location hidden'
}

// Your own VIS, as tabs above your profile: Main is the full profile, the
// other shows exactly what that VIS's @username shows. A VIS is never
// listed on anyone else's view of you.
function useMyVoices(enabled) {
  const [voices, setVoices] = useState([])
  const [max, setMax] = useState(2)
  useEffect(() => {
    if (!enabled) return
    api.listVoices().then((d) => { setVoices(d.voices); setMax(d.max) }).catch(() => {})
  }, [enabled])
  return { voices, max }
}

function useResolvedVoice(handle) {
  const [voice, setVoice] = useState(null)
  useEffect(() => {
    setVoice(null)
    if (!handle) return
    let live = true
    api.getVoice(handle).then((d) => { if (live) setVoice(d.voice) }).catch(() => {})
    return () => { live = false }
  }, [handle])
  return voice
}

// Your VIS (Voice Identity Sets): Main is the profile everyone sees; each
// VIS is another side of you with its own @handle that only the people you
// give it to can open. Nuel (Oct 29) circled the old tabs as unfinished, so
// they're now a labelled switcher with a line saying what they are.
function VoiceTabs({ voices, max, active, onPick }) {
  return (
    <div className="vis-switch">
      <div className="vis-switch-head">
        <b><Icon name="layers" size={14} /> Your VIS</b>
        <span className="meta-dim">Different sides of you, each with its own @handle</span>
      </div>
      <div className="vis-tabs" role="tablist" aria-label="Your VIS">
        <button type="button" role="tab" aria-selected={active === 'main'} className={active === 'main' ? 'on' : ''} onClick={() => onPick('main')}><Icon name="user" size={14} /> Main</button>
        {voices.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={active === v.id} className={active === v.id ? 'on' : ''} onClick={() => onPick(v.id)}><Icon name="sparkle" size={14} /> {v.name}</button>
        ))}
        {voices.length + 1 < max && (
          <Link to="/voices/new" className="vis-add" aria-label="Add a VIS"><Icon name="plus" size={14} /> New VIS</Link>
        )}
      </div>
    </div>
  )
}

// One VIS, on your own profile: what it is, who sees it, what's in it,
// and what you could still add to make it fuller.
function VoicePanel({ voice, resolved }) {
  const used = new Set(voice.sections)
  const missing = SECTION_CATALOG.filter((s) => !used.has(s.id))
  return (
    <section className="vis-panel" role="tabpanel">
      <div className="card vis-head">
        <span className="vis-mark"><Icon name="sparkle" size={22} /></span>
        <div className="vis-head-text">
          <b>{voice.name}</b>
          <span className="vis-handle">@{voice.handle}</span>
          {voice.headline && <p>{voice.headline}</p>}
          <span className="meta-dim vis-seen"><Icon name="eye" size={13} /> Seen only by people you give <strong>@{voice.handle}</strong></span>
        </div>
        <div className="vis-actions">
          <Link to={`/v/${voice.handle}`} className="btn ghost small"><Icon name="eye" size={13} /> View as others</Link>
          <CopyLink handle={voice.handle} />
          <Link to={`/voices/${voice.id}`} className="btn primary small"><Icon name="edit" size={13} /> Edit</Link>
        </div>
      </div>
      <div className="card vis-body">
        {resolved ? <VoiceSections voice={resolved} /> : <p className="meta-dim vv-empty">Loading…</p>}
      </div>
      {missing.length > 0 && (
        <div className="card vis-more">
          <b>Make {voice.name} fuller</b>
          <span className="meta-dim">Add what people who follow this side of you would want to see.</span>
          <div className="vis-more-grid">
            {missing.map((s) => (
              <Link key={s.id} to={`/voices/${voice.id}`} className="vis-more-item">
                <Icon name={s.icon} size={16} /><span><b>{s.label}</b><em>{s.blurb}</em></span><Icon name="plus" size={14} />
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

// Share: the phone's share sheet where there is one, otherwise copy.
function ShareButton({ user }) {
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}${user.handle ? `/u/${user.handle.replace(/^@/, '')}` : `/profile/${user.id}`}`
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: `${user.name} on VOIDAJ`, url }); return } catch { /* cancelled */ } }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { window.prompt('Copy this link:', url) }
  }
  return (
    <button type="button" className="btn ghost" onClick={share}>
      <Icon name={copied ? 'check' : 'send'} size={15} /> {copied ? 'Link copied' : 'Share'}
    </button>
  )
}

// The same, as a row in the ••• menu: share sheet on phones, else copy.
function ShareMenuItem({ user }) {
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}${user.handle ? `/u/${user.handle.replace(/^@/, '')}` : `/profile/${user.id}`}`
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: `${user.name} on VOIDAJ`, url }); return } catch { /* cancelled */ } }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { window.prompt('Copy this link:', url) }
  }
  return <button type="button" role="menuitem" onClick={share}><Icon name={copied ? 'check' : 'link'} size={14} /> {copied ? 'Link copied' : 'Share profile'}</button>
}

// The cover: their photo if they've added one, otherwise a city at night
// in their colour.
function Cover({ user }) {
  return (
    <div className="pf2-cover" data-look={user.profileLook} style={{ '--pf': user.color || '#3B82F6' }} aria-hidden="true">
      {user.cover ? <img src={user.cover} alt="" /> : user.profileLook ? null : (
        <svg viewBox="0 0 400 140" preserveAspectRatio="xMidYMax slice">
          <defs><linearGradient id="pfsky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0B1F3B" /><stop offset="0.6" stopColor="var(--pf)" /><stop offset="1" stopColor="#7C3AED" /></linearGradient></defs>
          <rect width="400" height="140" fill="url(#pfsky)" />
          <circle cx="320" cy="34" r="40" fill="rgba(255,255,255,0.10)" />
          {[[10, 70, 26], [40, 52, 20], [64, 84, 30], [98, 40, 18], [120, 62, 26], [150, 30, 20], [174, 74, 28], [206, 46, 22], [232, 66, 30], [266, 36, 20], [290, 80, 26], [320, 54, 24], [348, 70, 30], [380, 44, 20]].map(([x, y, w], i) => (
            <rect key={i} x={x} y={y} width={w} height={140 - y} fill="rgba(3,8,23,0.55)" />
          ))}
        </svg>
      )}
    </div>
  )
}

// Followers, following or connections, as a sheet with a search box.
function PeopleSheet({ user, list, onList, onClose }) {
  const { user: me, profile, follow } = useApp()
  const navigate = useNavigate()
  const [people, setPeople] = useState(null)
  const [q, setQ] = useState('')
  useEffect(() => { setPeople(null); api.people(user.id, list).then(setPeople).catch(() => setPeople([])) }, [user.id, list])
  const term = q.trim().toLowerCase()
  const shown = (people || []).filter((p) => !term || `${p.name} ${p.handle} ${p.title}`.toLowerCase().includes(term))
  return (
    <Overlay className="sheet-backdrop" onClick={onClose}>
      <div className="sheet people-sheet" role="dialog" aria-label={`${user.name}’s ${list}`} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <strong>{user.name}</strong>
          <button className="icon-btn subtle" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </div>
        <div className="seg" role="tablist">
          {LISTS.map((l) => <button key={l.id} role="tab" aria-selected={list === l.id} className={list === l.id ? 'on' : ''} onClick={() => onList(l.id)}>{l.label}</button>)}
        </div>
        {list === 'connections' && <p className="meta-dim people-note">People {user.id === me?.id ? 'you’ve' : `${user.name.split(' ')[0]} has`} picked out from everyone they follow and meet.</p>}
        <label className="search-pill"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" /></label>
        <ul className="people-list">
          {people === null && <li className="meta-dim">Loading…</li>}
          {people && shown.length === 0 && <li className="meta-dim">{term ? 'No one matches that.' : 'No one here yet.'}</li>}
          {shown.map((p) => {
            const following = (profile.following ?? []).includes(p.id)
            return (
              <li key={p.id}>
                <Link to={`/profile/${p.id}`} onClick={onClose} className="people-row">
                  <Avatar user={p} size={42} />
                  <span><b>{p.name}<NameBadges user={p} size={13} /></b><em>{p.title || p.handle}</em></span>
                </Link>
                {p.id !== me?.id && (
                  <button className={`btn small ${following ? 'ghost' : 'primary'}`} onClick={() => (me ? follow(p.id, p.name) : navigate('/auth'))}>
                    {following ? 'Following' : 'Follow'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </Overlay>
  )
}

// Edit everything on the profile in one sheet.
function EditSheet({ onClose }) {
  const { profile, saveProfile } = useApp()
  const [f, setF] = useState({
    name: profile.name, title: profile.title || '', worksAt: profile.worksAt || '', bio: profile.bio || '', area: profile.area || '', city: profile.city || '',
    interests: (profile.interests || []).join(', '), skills: (profile.skills || []).join(', '), goals: (profile.goals || []).join(', '),
    photo: profile.photo || '', cover: profile.cover || '',
    gender: profile.gender || '', genderPublic: !!profile.genderPublic,
  })
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await saveProfile({ ...f, interests: listOfWords(f.interests), skills: listOfWords(f.skills), goals: listOfWords(f.goals) })
      onClose()
    } catch (err) { setError(err.message) }
    setBusy(false)
  }
  return (
    <Overlay className="sheet-backdrop" onClick={onClose}>
      <form className="sheet edit-sheet" onSubmit={save} onClick={(e) => e.stopPropagation()} aria-label="Edit profile">
        <div className="sheet-head">
          <IconTile name="edit" tone="grad" size={36} />
          <strong>Edit profile</strong>
          <button type="button" className="icon-btn subtle" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </div>
        <div className="edit-photos">
          <CoverPicker value={f.photo} onChange={(v) => setF((x) => ({ ...x, photo: v }))} kind="avatar" onBusy={setUploading} label="Profile photo" />
          <CoverPicker value={f.cover} onChange={(v) => setF((x) => ({ ...x, cover: v }))} kind="profile-cover" onBusy={setUploading} label="Cover photo" />
        </div>
        <label className="field"><span>Name</span><input value={f.name} onChange={set('name')} maxLength={60} /></label>
        <label className="field"><span>Headline</span><input value={f.title} onChange={set('title')} placeholder="e.g. Plumber in Yaba · Photographer" maxLength={80} /></label>
        <label className="field"><span>Works at <em>optional</em></span><input value={f.worksAt} onChange={set('worksAt')} placeholder="Company, school or your own business" maxLength={80} /></label>
        <label className="field"><span>Bio</span><textarea value={f.bio} onChange={set('bio')} rows={3} maxLength={300} placeholder="A line or two about you" /></label>
        <div className="field-row">
          <label className="field"><span>Area</span><input value={f.area} onChange={set('area')} placeholder="e.g. Yaba" /></label>
          <label className="field"><span>City</span><input value={f.city} onChange={set('city')} placeholder="Your city" /></label>
        </div>
        <label className="field"><span>Gender <em>optional</em></span>
          <select value={isGenderCode(f.gender) || !f.gender ? f.gender : 'self'} onChange={(e) => setF((x) => ({ ...x, gender: e.target.value === 'self' ? ' ' : e.target.value }))}>
            <option value="">Not set</option>
            {GENDER_OPTIONS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            <option value="self">Describe in my own words</option>
          </select>
        </label>
        {f.gender && !isGenderCode(f.gender) && (
          <label className="field"><span>In your own words</span><input value={f.gender.trim() ? f.gender : ''} onChange={(e) => setF((x) => ({ ...x, gender: e.target.value || ' ' }))} maxLength={30} placeholder="e.g. Genderqueer" /></label>
        )}
        {f.gender && f.gender !== 'prefer-not' && (
          <label className="check-row"><input type="checkbox" checked={f.genderPublic} onChange={(e) => setF((x) => ({ ...x, genderPublic: e.target.checked }))} /> Show on my profile</label>
        )}
        <label className="field"><span>Interests <em>separate with commas</em></span><input value={f.interests} onChange={set('interests')} placeholder="music, art, tech" /></label>
        <label className="field"><span>Skills</span><input value={f.skills} onChange={set('skills')} placeholder="photography, web design" /></label>
        <label className="field"><span>Goals</span><input value={f.goals} onChange={set('goals')} placeholder="Meet people, find work" /></label>
        {error && <p className="auth-error">{error}</p>}
        <div className="composer-foot">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || uploading}>{busy ? 'Saving…' : uploading ? 'Uploading photo…' : 'Save'}</button>
        </div>
      </form>
    </Overlay>
  )
}

// Work, interests, skills and goals, each editable right where they are
// (Nuel: "there is no edit for this").
// The bell: get a notification each time this person posts (Nuel, Dec 5).
function BellButton({ userId, name }) {
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { let live = true; api.getBell(userId).then((v) => live && setOn(!!v)).catch(() => {}); return () => { live = false } }, [userId])
  const flip = async () => {
    if (busy) return
    setBusy(true)
    try {
      const v = await api.toggleBell(userId)
      setOn(v)
      toast(v ? `You’ll be told when ${name.split(' ')[0]} posts` : `Notifications from ${name.split(' ')[0]} are off`, v ? 'bell' : 'x')
    } catch { /* leave it as it was */ } finally { setBusy(false) }
  }
  return (
    <button type="button" className={`btn ghost icon-only bell-btn ${on ? 'on' : ''}`} onClick={flip} aria-pressed={on}
      aria-label={on ? `Turn off notifications from ${name}` : `Get notified when ${name} posts`} title={on ? 'Notifications on' : 'Notify me when they post'}>
      <Icon name="bell" size={16} />
    </button>
  )
}

function FactsCard({ user, isMe }) {
  const { saveProfile } = useApp()
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState({})
  const [busy, setBusy] = useState(false)
  const start = () => { setF({ title: user.title || '', worksAt: user.worksAt || '', interests: (user.interests || []).join(', '), skills: (user.skills || []).join(', '), goals: (user.goals || []).join(', ') }); setEditing(true) }
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await saveProfile({ title: f.title, worksAt: f.worksAt, interests: listOfWords(f.interests), skills: listOfWords(f.skills), goals: listOfWords(f.goals) }); setEditing(false) } catch { /* keep the form open */ }
    setBusy(false)
  }
  if (editing) {
    return (
      <form className="card pf-facts editing" onSubmit={save}>
        <div className="pf-facts-head"><strong>Work & interests</strong></div>
        <label className="field"><span><Icon name="briefcase" size={14} /> Work</span><input value={f.title} onChange={set('title')} placeholder="What you do" /></label>
        <label className="field"><span><Icon name="store" size={14} /> Works at</span><input value={f.worksAt} onChange={set('worksAt')} placeholder="Company, school or your own business" maxLength={80} /></label>
        <label className="field"><span><Icon name="heart" size={14} /> Interests</span><input value={f.interests} onChange={set('interests')} placeholder="music, art" /></label>
        <label className="field"><span><Icon name="zap" size={14} /> Skills</span><input value={f.skills} onChange={set('skills')} placeholder="photography" /></label>
        <label className="field"><span><Icon name="sparkle" size={14} /> Goals</span><input value={f.goals} onChange={set('goals')} placeholder="Meet people, find opportunities" /></label>
        <div className="composer-foot">
          <button type="button" className="btn ghost small" onClick={() => setEditing(false)}>Cancel</button>
          <button className="btn primary small" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    )
  }
  return (
    <section className="card pf-facts">
      <div className="pf-facts-head">
        <strong>Work & interests</strong>
        {isMe && <button className="btn ghost small" onClick={start}><Icon name="edit" size={13} /> Edit</button>}
      </div>
      <div><Icon name="briefcase" size={16} /><div><strong>Work</strong><span>{user.title || 'Not set yet'}</span></div></div>
      {(user.worksAt || isMe) && <div><Icon name="store" size={16} /><div><strong>Works at</strong><span>{user.worksAt || 'Not set yet'}</span></div></div>}
      {user.jobSkills?.length > 0 && (
        <div><Icon name="wrench" size={16} /><div><strong>Does quick jobs</strong><span>{user.jobSkills.map((s) => OCCUPATIONS[s]?.role ?? s).join(', ')}</span></div></div>
      )}
      <div><Icon name="heart" size={16} /><div><strong>Interests</strong>{user.interests?.length ? <TagPills tags={user.interests} max={10} /> : <span>Not set yet</span>}</div></div>
      <div><Icon name="zap" size={16} /><div><strong>Skills</strong><span>{user.skills?.length ? user.skills.join(', ') : 'Not set yet'}</span></div></div>
      <div><Icon name="sparkle" size={16} /><div><strong>Goals</strong><span>{user.goals?.length ? user.goals.join(' · ') : 'Not set yet'}</span></div></div>
      {joined(user.joinedAt) && <div><Icon name="calendar" size={16} /><div><strong>Joined</strong><span>{joined(user.joinedAt)}</span></div></div>}
    </section>
  )
}

// Who sees your Activity tab (Nuel, Nov 27: "Other people should not be able
// to see other people's activity… they can turn it off and on").
function ActivityPrivacyCard() {
  const { user, setUser } = useApp()
  const [busy, setBusy] = useState(false)
  const shown = !!user?.settings?.activityPublic
  const set = async (next) => {
    setBusy(true)
    try { setUser(await api.patchMe({ settings: { activityPublic: next } })) } finally { setBusy(false) }
  }
  return (
    <section className="card privacy-card">
      <div className="side-card-head"><Icon name="lock" size={15} /> Who sees this</div>
      <p className="meta-dim">Only you can see your activity unless you choose to show it on your profile.</p>
      <div className="privacy-toggle" role="radiogroup" aria-label="Activity visibility">
        <button role="radio" aria-checked={!shown} disabled={busy}
          className={`toggle-seg ${shown ? '' : 'active'}`} onClick={() => set(false)}>
          Only me
        </button>
        <button role="radio" aria-checked={shown} disabled={busy}
          className={`toggle-seg ${shown ? 'active' : ''}`} onClick={() => set(true)}>
          Everyone
        </button>
      </div>
    </section>
  )
}

// Work visibility. Job history was always private; this covers the part
// other people can see — the Find people directory on Quick Jobs.
function WorkPrivacyCard() {
  const { user, setUser } = useApp()
  const [busy, setBusy] = useState(false)
  const hidden = !!user?.settings?.workPrivate
  const set = async (next) => {
    setBusy(true)
    try { setUser(await api.patchMe({ settings: { workPrivate: next } })) } finally { setBusy(false) }
  }
  return (
    <section className="card privacy-card">
      <div className="side-card-head"><Icon name="briefcase" size={15} /> Work visibility</div>
      <p className="meta-dim">
        Your job history — what you applied to and who hired you — is private to you either way.
        This controls whether other people can find you by the work you do.
      </p>
      <div className="privacy-toggle" role="radiogroup" aria-label="Work visibility">
        <button role="radio" aria-checked={!hidden} disabled={busy}
          className={`toggle-seg ${hidden ? '' : 'active'}`} onClick={() => set(false)}>
          Show my work
        </button>
        <button role="radio" aria-checked={hidden} disabled={busy}
          className={`toggle-seg ${hidden ? 'active' : ''}`} onClick={() => set(true)}>
          Keep it private
        </button>
      </div>
      <p className="meta-dim" style={{ marginTop: 8 }}>
        {hidden
          ? 'You won’t appear under Find people on Quick Jobs. You can still apply to and post jobs.'
          : 'You can appear under Find people on Quick Jobs, so people looking to hire can reach you.'}
      </p>
    </section>
  )
}

// The VOIDAJ ID, right on the profile, as in the mockup.
function IdMini({ user, isMe }) {
  const [qr, setQr] = useState('')
  const url = `${window.location.origin}${user.handle ? `/u/${user.handle.replace(/^@/, '')}` : `/profile/${user.id}`}`
  useEffect(() => {
    QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0B1F3Bff', light: '#ffffffff' } }).then(setQr).catch(() => {})
  }, [url])
  const since = user.joinedAt ? new Date(user.joinedAt).getFullYear() : null
  const card = (
    <>
      <div className="idm-left">
        <span className="idm-label"><Icon name="badge-check" size={12} /> VOIDAJ ID</span>
        <VoidajMark size={14} light />
        <strong>{user.name}</strong>
        <span>{user.handle}{since ? ` · Member since ${since}` : ''}</span>
      </div>
      <div className="idm-qr" dangerouslySetInnerHTML={{ __html: qr }} aria-label="QR code to this profile" />
    </>
  )
  return isMe ? <Link to="/id" className="pf2-idcard" data-look={user.look}>{card}</Link> : <div className="pf2-idcard" data-look={user.look}>{card}</div>
}

function SavedTab() {
  const saved = useCheckedFavorites().filter((f) => !f.gone)
  if (!saved.length) return <p className="meta-dim">Nothing saved yet. Tap the bookmark on a post, event or person to keep it here.</p>
  return (
    <ul className="card pf-saved">
      {saved.map((f) => (
        <li key={`${f.kind}-${f.id}`}><Link to={f.href}><Icon name={{ post: 'chat', event: 'calendar', person: 'user', community: 'community', job: 'wrench' }[f.kind] ?? 'bookmark'} size={15} /><span><b>{f.title}</b>{f.subtitle && <em>{f.subtitle}</em>}</span></Link></li>
      ))}
    </ul>
  )
}

// The flag follows the city when we know where the city is (Nuel, Nov 29:
// "Abuja 🇨🇦" — his phone guessed Canada at sign-up). Otherwise the country
// they picked.
const placeCountry = (u) => findCity(u.city, u.country)?.country || u.country

export default function Profile() {
  const { id: idParam, handle } = useParams()
  const { profile, user: me, loading, saveProfile, connect, follow } = useApp()
  const navigate = useNavigate()
  const key = handle ? `@${handle}` : idParam
  const isMe = key === 'me' || (!!me && (key === me.id || key?.toLowerCase() === me.handle?.toLowerCase()))
  const [person, setPerson] = useState(null)
  useSeo(person && !isMe ? { title: person.name, description: person.bio, noindex: isSampleId(person.id) || !!person.sample } : {})
  const [missing, setMissing] = useState(false)
  const [retry, setRetry] = useState(0)
  const [params, setParams] = useSearchParams()
  // Someone else's Activity tab only shows if they chose to share it.
  const visibleTabs = TABS.filter((t) => (!t.mine || isMe) && !(t.id === 'activity' && !isMe && person?.activityHidden))
  const tab = visibleTabs.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'posts'
  const setTab = (t) => setParams((p) => { t === 'posts' ? p.delete('tab') : p.set('tab', t); return p }, { replace: true })
  const { all: allCommunities } = useCommunities()
  const [list, setList] = useState(null)
  const [editing, setEditing] = useState(false)
  const [posts, setPosts] = useState(null)
  const [followers, setFollowers] = useState(null)

  const { voices, max } = useMyVoices(FEATURES.vis && isMe && !loading && profile.onboarded)
  const [activeVoice, setActiveVoice] = useState('main')
  const picked = isMe ? voices.find((v) => v.id === activeVoice) : null
  const resolved = useResolvedVoice(picked?.handle)

  // Everyone's profile comes from the server: counts, activity, and (for
  // other people) only what their privacy settings allow.
  useEffect(() => {
    setPerson(null); setMissing(false); setFollowers(null)
    const target = isMe ? me?.id : key
    if (!target) return
    // Only a real "not found" says the person is gone; anything else (the
    // server busy, a dropped connection) tries once more, then offers a
    // retry (Dec 3: profiles from Explore said "couldn't find" when the
    // server was only busy).
    let live = true
    const load = (again) => api.getUser(target).then((p) => live && setPerson(p)).catch((e) => {
      if (!live) return
      if (e.status === 404) setMissing('gone')
      else if (again) setTimeout(() => live && load(false), 800)
      else setMissing('error')
    })
    load(true)
    return () => { live = false }
  }, [key, isMe, me?.id, retry])
  useEffect(() => {
    setPosts(null)
    if (person?.id) api.listPosts({ author: person.id }).then(setPosts).catch(() => setPosts([]))
  }, [person?.id])

  if (isMe && loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (key === 'me' && !me) return <Navigate to="/auth?mode=login" replace />
  if (isMe && !profile.onboarded) return <Navigate to="/welcome" replace />
  if (missing) {
    return (
      <div className="page">
        <div className="card ghost-card left" style={{ marginTop: 40 }}>
          <Icon name="user" size={22} />
          {missing === 'gone'
            ? <p><strong>We couldn’t find that person.</strong><br />The link may be old, or they may have left VOIDAJ. <Link to="/explore?type=people">Find people in Explore</Link>.</p>
            : <p><strong>This profile didn’t load.</strong><br />Something went wrong on our end. <button type="button" className="link-btn" onClick={() => setRetry((n) => n + 1)}>Try again</button></p>}
        </div>
      </div>
    )
  }
  if (!person && !isMe) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>

  // Your own view uses your live account (so edits show at once), with the
  // server's counts and activity on top.
  const user = isMe ? { ...person, ...profile, stats: person?.stats, activity: person?.activity, joinedAt: person?.joinedAt ?? profile.createdAt } : person
  const stats = user.stats ?? { connections: profile.connections.length, followers: 0, following: (profile.following ?? []).length, communities: profile.communities.length, events: 0, posts: 0, jobsPosted: 0, jobsDone: 0 }
  const seen = presenceText(user)
  const connected = !isMe && profile.connections.includes(user.id)
  const following = !isMe && (profile.following ?? []).includes(user.id)
  const memberOf = [...COMMUNITIES, ...allCommunities.filter((c) => !COMMUNITIES.some((s) => s.id === c.id))]
    .filter((c) => (user.communities ?? []).includes(c.id))
  const recentlyActive = user.active || (user.lastSeenAt && Date.now() - user.lastSeenAt < 7 * 24 * 3600 * 1000)
  // Verification badges (Nuel, Dec 14): account, business and Verified Pro
  // come from approved requests; the years badge counts from joining.
  const kinds = user.verifiedKinds || []
  const pro = kinds.find((k) => String(k).startsWith('pro:'))
  const years = user.joinedAt ? Math.floor((Date.now() - user.joinedAt) / (365.25 * 24 * 3600 * 1000)) : 0
  const badges = [
    kinds.includes('account') && { id: 'v-account', icon: 'check', label: 'Verified', tone: 'blue', note: BLUE_CHECK_NOTE },
    kinds.includes('business') && { id: 'v-business', icon: 'store', label: 'Verified business', tone: 'green', note: 'Business verified by the VOIDAJ team' },
    pro && { id: 'v-pro', icon: 'wrench', label: `Verified Pro · ${pro.slice(4)}`, tone: 'orange', note: 'Trade checked by the VOIDAJ team' },
    years >= 1 && { id: 'years', icon: 'star', label: `VOIDAJ ${years} yr${years > 1 ? 's' : ''}`, tone: 'violet', note: `On VOIDAJ for ${years} year${years > 1 ? 's' : ''}` },
    showVerifiedTick() && user.idVerified && { id: 'verified', icon: 'badge-check', label: 'ID checked · real person', tone: 'green', note: verifiedLongLabel() },
    recentlyActive && { id: 'active', icon: 'zap', label: 'Active', tone: 'blue', note: 'Around this week' },
    stats.posts >= 5 && { id: 'top', icon: 'star', label: 'Top Contributor', tone: 'yellow', note: '5 or more posts' },
    (followers ?? stats.followers) >= 10 && { id: 'known', icon: 'users', label: 'Well Known', tone: 'violet', note: '10+ followers' },
    stats.communities >= 3 && { id: 'connector', icon: 'community', label: 'Connector', tone: 'teal', note: 'In 3+ communities' },
    user.jobSkills?.length > 0 && { id: 'pro', icon: 'wrench', label: OCCUPATIONS[user.jobSkills[0]]?.role ?? 'Pro', tone: 'orange', note: 'Does quick jobs' },
  ].filter(Boolean)
  const short = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n)
  const counts = [
    { id: 'posts', n: stats.posts, label: 'Posts', onClick: () => setTab('posts') },
    { id: 'followers', n: followers ?? stats.followers ?? 0, label: 'Followers', onClick: () => setList('followers') },
    { id: 'following', n: isMe ? (profile.following ?? []).length : (stats.following ?? 0), label: 'Following', onClick: () => setList('following') },
    { id: 'connections', n: isMe ? profile.connections.length : stats.connections, label: 'Connections', onClick: () => setList('connections') },
  ]
  const doFollow = async () => {
    if (!me) return navigate('/auth')
    const r = await follow(user.id, user.name).catch(() => null)
    if (r) setFollowers(r.followers)
  }

  return (
    <div className="page profile-page pf pf2">
      <div className="pf2-side">
      <section className="card pf2-hero">
        <Cover user={user} />
        {isMe && <button className="pf2-cover-edit" onClick={() => setEditing(true)} aria-label="Change cover photo"><Icon name="camera" size={15} /></button>}
        <div className="pf2-photo">
          <Avatar user={user} size={112} level />
          {showVerifiedTick() && user.idVerified && <span className="pf-tick" title={verifiedLongLabel()}><Icon name="badge-check" size={18} /></span>}
        </div>
        <div className="pf2-id">
          <h1>{user.name}{hasBlueCheck(user) && <BlueCheck size={22} />}<DecorBadge user={user} /> <PlanBadge user={user} /> {isMe && <span className="you-badge">You</span>}</h1>
          <div className="pf-handle">{picked ? `@${picked.handle}` : user.handle}</div>
          {user.customTitle && !picked && <span className="custom-title-chip" title="Custom title, a referral unlock"><Icon name="star" size={12} /> {user.customTitle}</span>}
          {(picked?.headline || user.title) && <p className="pf-headline">{picked ? picked.headline || user.title : user.title}</p>}
          {user.bio && !picked && <p className="pf2-bio">{user.bio}</p>}
          <div className="pf-meta">
            {user.worksAt && !picked && <span><Icon name="briefcase" size={13} /> Works at {user.worksAt}</span>}
            {!user.locked && <span><Icon name="map-pin" size={13} /> {locationFor(user, isMe)}{user.country && (isMe ? user.privacy !== 'hidden' : true) && ` ${flagOf(placeCountry(user))}`}</span>}
            {genderLabel(user.gender) && <span><Icon name="user" size={13} /> {genderLabel(user.gender)}</span>}
            {joined(user.joinedAt) && <span><Icon name="calendar" size={13} /> Joined {joined(user.joinedAt)}</span>}
            {seen && <span className={`presence-text ${user.active ? 'on' : ''}`}>{user.active && <span className="presence-dot" aria-hidden="true" />}{seen}</span>}
          </div>
        </div>

        {person?.businesses?.length > 0 && (
          <div className="pf-business" aria-label="Businesses">
            {person.businesses.slice(0, 3).map((b) => (
              <Link key={b.id} to={`/business/${b.id}`}>
                {b.logo ? <img src={b.logo} alt="" loading="lazy" /> : <Icon name="store" size={16} />}
                <span><em>{isMe ? 'Your business' : 'Runs a business'}</em><b>{b.name}</b></span><Icon name="chevron-right" size={16} />
              </Link>
            ))}
          </div>
        )}

        {/* Nuel, Dec 2: Connections sit apart from Posts · Followers · Following. */}
        {!user.locked && <div className="pf2-counts">
          <div className="pf2-stats three">
            {counts.filter((c) => c.id !== 'connections').map((c) => <button key={c.id} onClick={c.onClick}><b>{short(c.n)}</b><span>{c.label}</span></button>)}
          </div>
          {counts.filter((c) => c.id === 'connections').map((c) => (
            <button key={c.id} className="pf2-conn-count" onClick={c.onClick}><Icon name="users" size={15} /><b>{short(c.n)}</b><span>{c.label}</span></button>
          ))}
        </div>}

        <div className="pf2-actions">
          {isMe ? (
            <>
              {/* No Settings cog here — Settings is in the left sidebar. */}
              <button type="button" className="btn primary" onClick={() => setEditing(true)}><Icon name="edit" size={15} /> Edit profile</button>
              <Link className="btn ghost" to="/year"><Icon name="globe" size={15} /> Your year</Link>
              <ShareButton user={user} />
            </>
          ) : (
            <>
              {/* Nuel, Dec 2: Follow and Connect as two separate buttons, and
                  the ••• menu (Send profile, Save, Block) moved up
                  to the corner of the card. */}
              <button type="button" className={`btn ${following ? 'ghost' : 'primary'}`} onClick={doFollow}>
                <Icon name={following ? 'check' : 'user-plus'} size={15} /> {following ? 'Following' : 'Follow'}
              </button>
              <button type="button" className={`btn ${connected ? 'ghost connected' : 'brand-outline'}`} onClick={() => (me ? connect(user.id, user.name) : navigate('/auth'))}
                title={connected ? 'Remove from your connections' : 'Add to your connections — the people you pick out'}>
                <Icon name={connected ? 'user-check' : 'users'} size={15} /> {connected ? 'Connected' : 'Connect'}
              </button>
              {/* Its own button, not inside the ••• menu (Nuel, Dec 26). */}
              <Link className="btn ghost" to={me ? `/chats?dm=${user.id}&from=profile` : '/auth'}><Icon name="message-circle" size={15} /> Message</Link>
              {me && <BellButton userId={user.id} name={user.name} />}
              <span className="pf2-corner">
                <ProfileMore user={user} blocked={user.blockedByMe} canBlock={!!me}>
                  <Link role="menuitem" to={me ? `/chats?share=${user.id}` : '/auth'}>
                    <Icon name="send" size={14} /> Send profile to…
                  </Link>
                  {/* Nuel, Dec 17: "Share profile url also". */}
                  <ShareMenuItem user={user} />
                  <ForwardButton path={user.handle ? `/u/${user.handle.replace(/^@/, '')}` : `/profile/${user.id}`} title={user.name} label="Send profile in chat" className="" />
                  <FavoriteButton item={{ kind: 'person', id: user.id, title: user.name, subtitle: user.title, href: `/profile/${user.id}` }} label />
                </ProfileMore>
              </span>
            </>
          )}
        </div>

        {badges.length > 0 && (
          <div className="pf-badges">
            {badges.slice(0, 4).map((b) => (
              <span key={b.id} className={`pf2-badge itone-${b.tone}`} title={b.note}><Icon name={b.icon} size={13} /> {b.label}</span>
            ))}
          </div>
        )}

        {/* Citizen level, and the mockup's My Stash · My Badges row. */}
        {user.journey && (
          <Link to={isMe ? '/badges' : '#'} className="pf-level" onClick={(e) => !isMe && e.preventDefault()}>
            <span className="pf-level-top"><b>{user.journey.level.name}</b>{user.journey.next && <em>{user.journey.toNext} pts to {user.journey.next.name}</em>}</span>
            <span className="lv-bar"><span style={{ width: `${Math.max(4, user.journey.progress)}%` }} /></span>
          </Link>
        )}
        {user.journey?.badges?.length > 0 && (
          <div className="pf-badge-row" aria-label="Badges">
            {user.journey.badges.slice(0, 6).map((b) => <span key={b.id} title={`${b.name} — ${b.how}`}><BadgeArt badge={b} size={34} /></span>)}
            {user.journey.badges.length > 6 && <em>+{user.journey.badges.length - 6}</em>}
          </div>
        )}
        {isMe && (
          <div className="pf-quick">
            <Link to="/saved"><Icon name="bookmark" size={17} /> My Stash</Link>
            <Link to="/tickets"><Icon name="ticket" size={17} /> My tickets</Link>
            <Link to="/badges"><Icon name="award" size={17} /> My Badges</Link>
            <Link to="/journey"><Icon name="rocket" size={17} /> VOIDAJ Journey</Link>
            <Link to="/id"><Icon name="badge-check" size={17} /> VOIDAJ ID</Link>
          </div>
        )}
      </section>

      {!user.locked && <IdMini user={user} isMe={isMe} />}
      </div>

      <div className="pf2-content">
      {FEATURES.vis && isMe && <VoiceTabs voices={voices} max={max} active={picked ? picked.id : 'main'} onPick={setActiveVoice} />}

      {picked ? (
        <VoicePanel voice={picked} resolved={resolved} />
      ) : user.locked ? (
        <div className="card ghost-card left pf-locked">
          <Icon name="lock" size={22} />
          <p><strong>{user.locked === 'members' ? 'Only members can see this profile.' : 'This profile is private.'}</strong><br />
            {user.locked === 'members' ? <><Link to="/auth">Sign in or join VOIDAJ</Link> to see it.</> : `Only people ${user.name.split(' ')[0]} has connected with can see their posts and details.`}</p>
        </div>
      ) : <>
        <nav className="pf-tabs pf2-tabs" role="tablist" aria-label="Profile">
          {visibleTabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </nav>

        {tab === 'posts' && (
          <div className="pf-panel feed-list">
            {posts === null && <p className="meta-dim">Loading…</p>}
            {posts?.length === 0 && <p className="meta-dim">{isMe ? <>You haven’t posted yet. <Link to="/add?pick=post">Share something</Link>.</> : 'No posts yet.'}</p>}
            {posts?.map((p) => <FeedPost key={p.id} post={p} />)}
          </div>
        )}

        {tab === 'about' && (
          <div className="pf-panel">
            <AboutSection bio={user.bio} socials={user.socials} editable={isMe} onSave={saveProfile} />
            <FactsCard user={user} isMe={isMe} />

            {isMe && (
              <section className="card privacy-card">
                <div className="side-card-head"><Icon name="eye" size={15} /> Location privacy</div>
                <p className="meta-dim">Control what other members see. The server only sends other people what this setting allows.</p>
                <div className="privacy-toggle" role="radiogroup" aria-label="Location privacy level">
                  {PRIVACY_LEVELS.map((p) => (
                    <button key={p.id} role="radio" aria-checked={profile.privacy === p.id}
                      className={`toggle-seg ${profile.privacy === p.id ? 'active' : ''}`} onClick={() => saveProfile({ privacy: p.id })}>
                      {p.label}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {isMe && <WorkPrivacyCard />}

            <PortfolioSection items={user.portfolio} editable={isMe} onSave={(portfolio) => saveProfile({ portfolio })} />
            {FEATURES.vis && isMe && <VoicesSection profile={profile} />}
          </div>
        )}

        {tab === 'activity' && (
          <div className="pf-panel">
            {isMe && <ActivityPrivacyCard />}
            <section className="card pf-activity">
              <div className="side-card-head"><Icon name="clock" size={15} /> Recent activity</div>
              {user.activity?.length ? (
                <ul>
                  {user.activity.map((a, i) => (
                    <li key={i}>
                      <span className="pf-activity-icon"><Icon name={ACTIVITY_ICON[a.kind] ?? 'zap'} size={14} /></span>
                      <Link to={a.to}>{a.text}</Link>
                      <span className="meta-dim">{ago(a.at)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="meta-dim">Nothing yet. Posts, communities joined and events will show here.</p>}
            </section>
            {isMe && <JobHistory profile={profile} />}
          </div>
        )}

        {tab === 'communities' && (
          <div className="pf-panel">
            {memberOf.length ? (
              <div className="card-grid three">{memberOf.map((c) => <CommunityCard key={c.id} community={c} compact />)}</div>
            ) : <p className="meta-dim">{isMe ? <>You haven’t joined a community yet. <Link to="/communities">Find one</Link>.</> : 'No communities yet.'}</p>}
          </div>
        )}

        {tab === 'badges' && (
          <div className="pf-panel">
            <div className="pf2-badge-grid">
              {badges.length ? badges.map((b) => (
                <div key={b.id} className="card pf2-badge-card"><IconTile name={b.icon} tone={b.tone} size={46} /><b>{b.label}</b><span className="meta-dim">{b.note}</span></div>
              )) : <p className="meta-dim">No badges yet. Verify your ID, post, and join communities to earn them.</p>}
            </div>
            <div className="pf-impact">
              {[
                ['chat', stats.posts, 'Posts'],
                ['calendar', stats.events, 'Events hosted'],
                ['community', stats.communities, 'Communities'],
                ['users', stats.connections, 'Connections'],
                ['briefcase', stats.jobsPosted, 'Jobs posted'],
                ['wrench', stats.jobsDone, 'Jobs done'],
              ].map(([icon, n, label]) => (
                <div key={label} className="pf-impact-tile"><span className="pf-impact-ico"><Icon name={icon} size={20} /></span><b>{n}</b><span>{label}</span></div>
              ))}
            </div>
            <Link to="/vision" className="card vision-teaser">
              <div className="vision-banner-tag"><Icon name="sparkle" size={13} /> Coming next</div>
              <div>
                <strong>Reviews and reputation</strong>
                <p className="meta-dim">Ratings from people you’ve worked with, contributions to communities, and badges you earn, all shown here.</p>
              </div>
              <Icon name="arrow" size={18} />
            </Link>
          </div>
        )}

        {tab === 'reviews' && <div className="pf-panel"><ReviewsPanel userId={user.id} /></div>}

        {tab === 'saved' && isMe && <div className="pf-panel"><SavedTab /></div>}
      </>}
      </div>

      {list && <PeopleSheet user={user} list={list} onList={setList} onClose={() => setList(null)} />}
      {editing && <EditSheet onClose={() => setEditing(false)} />}
    </div>
  )
}
