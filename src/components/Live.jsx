// VOIDAJ Live: audio and video rooms in a community (server/live.js). The
// room itself (LiveRoom.jsx, with LiveKit) is only downloaded when someone
// goes in.
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { CategoryTag } from './Categories.jsx'
import { tagOf } from '../categories.js'
import { useUnlocks, LockedNoteFor } from '../unlocks.jsx'

const LiveRoom = lazy(() => import('./LiveRoom.jsx'))

export function LiveBadge() {
  return <span className="live-badge"><span className="live-dot" /> LIVE</span>
}
const watching = (n) => `${n} ${n === 1 ? 'person' : 'people'} here`

function StartForm({ community, onStart }) {
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('video')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try { onStart(await api.startLive(community.id, { title: title.trim() || `${community.name}, live now`, kind })) } catch (x) { setError(x.message); setBusy(false) }
  }
  return (
    <form className="live-start" onSubmit={start}>
      <div className="chip-row" role="radiogroup" aria-label="Kind of room">
        {[['video', 'video', 'Video'], ['audio', 'mic', 'Audio only']].map(([id, icon, label]) => (
          <button key={id} type="button" role="radio" aria-checked={kind === id} className={kind === id ? 'on' : ''} onClick={() => setKind(id)}><Icon name={icon} size={14} /> {label}</button>
        ))}
      </div>
      <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="What’s it about?" aria-label="What’s it about?" />
      <button className="btn primary" disabled={busy}><Icon name="radio" size={15} /> {busy ? 'Starting…' : 'Go live'}</button>
      <p className="meta-dim">Your browser will ask to use your {kind === 'video' ? 'camera and microphone' : 'microphone'}. Rooms last up to 2 hours and aren’t recorded by VOIDAJ.</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </form>
  )
}

export function LiveTab({ community, isMember }) {
  const { user } = useApp()
  const [state, setState] = useState(null) // { stream, ready }
  const [inside, setInside] = useState(null) // the room you're in
  const [note, setNote] = useState('')
  const unlocks = useUnlocks()
  const canHost = !unlocks.ready || unlocks.has('live-first')

  const load = () => api.getCommunityLive(community.id).then(setState).catch(() => setState((s) => s || { stream: null, ready: true }))
  useEffect(() => {
    if (inside) return undefined
    load()
    const t = setInterval(() => { if (!document.hidden) load() }, 10000)
    return () => clearInterval(t)
  }, [community.id, !!inside]) // eslint-disable-line react-hooks/exhaustive-deps

  if (inside) {
    return (
      <Suspense fallback={<div className="card ghost-card"><p>Opening the room…</p></div>}>
        <LiveRoom stream={inside} community={community} onLeave={(why) => { setInside(null); setNote(why || '') }} />
      </Suspense>
    )
  }
  if (!state) return <p className="meta-dim">Loading…</p>
  const { stream, ready } = state
  const said = note && <p className="live-note" role="status">{note}</p>

  if (!stream) {
    return (
      <div className="card ghost-card live-empty">
        {said}
        <Icon name="radio" size={26} />
        {!ready ? <p><strong>Live rooms are coming soon.</strong><br />Talk or show your face to your community, right here.</p>
          : <p><strong>No one’s live right now.</strong><br />{!isMember ? 'Join this community to go live.' : canHost ? 'Start a room and people can drop in.' : 'Members who’ve unlocked Live can start a room here.'}</p>}
        {ready && isMember && !canHost && <LockedNoteFor data={unlocks.data} id="live-first" compact />}
        {ready && isMember && canHost && <StartForm community={community} onStart={(s) => { setNote(''); setInside(s) }} />}
      </div>
    )
  }
  const mine = user && stream.host.id === user.id
  return (
    <div className="card live-room live-door">
      {said}
      <header className="lr-top"><LiveBadge /><span className="lr-count"><Icon name="users" size={13} /> {watching(stream.viewerCount)}</span></header>
      <figure className="lr-tile lr-main plain"><Avatar user={stream.host} size={96} /><figcaption><span>{stream.host.name} · Host</span></figcaption></figure>
      <div className="lr-about"><h2>{stream.title}</h2><p>{community.name}</p>
        <div className="lr-chips"><span className="cat-tag"><Icon name={stream.kind === 'audio' ? 'mic' : 'video'} size={11} /> {stream.kind === 'audio' ? 'Audio only' : 'Live video'}</span><CategoryTag id={tagOf(community)} short={false} /></div></div>
      {!user ? <Link to="/auth" className="btn primary">Sign in to join</Link>
        : <button className="btn primary" onClick={() => { setNote(''); setInside(stream) }}><Icon name="radio" size={15} /> {mine ? 'Go back in' : 'Join the room'}</button>}
      {user && !mine && <p className="meta-dim">You’ll come in listening. No one sees or hears you unless you ask to speak and the host lets you.</p>}
    </div>
  )
}

export function LiveNowRow() {
  const [streams, setStreams] = useState([])
  useEffect(() => {
    const load = () => api.listLive().then(setStreams).catch(() => {})
    load()
    const t = setInterval(() => { if (!document.hidden) load() }, 30000)
    return () => clearInterval(t)
  }, [])
  if (!streams.length) return null
  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2 className="section-title"><Icon name="radio" size={18} /> Live now</h2>
          <p className="section-sub">Rooms you can drop into</p>
        </div>
      </div>
      <div className="live-row">
        {streams.map((s) => (
          <Link key={s.id} to={`/community/${s.community.id}?tab=live`} className="card live-row-card" style={{ '--accent': s.community.accent }}>
            <div className="live-thumb"><Icon name={s.kind === 'audio' ? 'mic' : 'video'} size={22} /><LiveBadge /></div>
            <div className="card-title">{s.title}</div>
            <div className="meta-dim">{s.host.name} · {s.community.name}</div>
            <span className="meta-dim"><Icon name="users" size={12} /> {watching(s.viewerCount)}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}
