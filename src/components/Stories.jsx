// ── Status ───────────────────────────────────────────────────────────
// Nuel: "introduce individual status upload". A row of rings at the top
// of Home, like the mockup's "Add Story" row. Each person's statuses play
// one after another, five seconds each; tap the right side to skip, the
// left to go back. A status is a photo, a video of up to 30 seconds or some
// text on a gradient, and it disappears after 24 hours. People you follow,
// who follow you or who you've chatted with see it, and nobody else.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { compressPhoto, videoTypeOf } from './Media.jsx'
import { uploadBlob, withRetry } from '../upload.js'
import { useUnlocks, LockedNoteFor } from '../unlocks.jsx'
import { Overlay } from './Overlay.jsx'

const BACKGROUNDS = [
  'linear-gradient(135deg, #3B82F6, #8B5CF6)',
  'linear-gradient(135deg, #00C896, #3B82F6)',
  'linear-gradient(135deg, #F97316, #EC4899)',
  'linear-gradient(135deg, #0B1F3B, #2563EB)',
  'linear-gradient(135deg, #7C3AED, #EC4899)',
]
// Status extras (Neighbour, a referral unlock): four more backgrounds and
// a status that stays up for 48 hours.
const EXTRA_BACKGROUNDS = [
  'linear-gradient(135deg, #D4A017, #F97316)',
  'linear-gradient(135deg, #111827, #6B7280)',
  'linear-gradient(135deg, #14B8A6, #A3E635)',
  'linear-gradient(135deg, #BE123C, #7C3AED)',
]
const STEP_MS = 5000
const TEXT_MAX = 500
const VIDEO_S = 30
// Long enough to read: five seconds, and more for longer words.
const readFor = (s) => Math.min(20000, Math.max(STEP_MS, (s?.text?.length || 0) * 55))
// Quick reactions on someone's status (Nuel, Nov 27).
const REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏']

export function StoriesRow() {
  const { user } = useApp()
  const navigate = useNavigate()
  const [groups, setGroups] = useState([])
  const [open, setOpen] = useState(null) // index into groups
  const [adding, setAdding] = useState(false)
  const load = () => api.listStatuses().then(setGroups).catch(() => setGroups([]))
  useEffect(() => { load() }, [user?.id])

  const mine = groups.find((g) => g.mine)
  const others = groups.filter((g) => !g.mine)

  // Arrows to slide through the row on a computer, where there's no swipe
  // (Nuel, Nov 27). Each shows only when there's more that way.
  const track = useRef(null)
  const [edge, setEdge] = useState({ left: false, right: false })
  const measure = () => {
    const el = track.current
    if (!el) return
    setEdge({ left: el.scrollLeft > 24, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 24 })
  }
  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [groups.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const slide = (dir) => track.current?.scrollBy({ left: dir * Math.max(160, track.current.clientWidth * 0.8), behavior: 'smooth' })

  return (
    <div className="stories" aria-label="Status">
      {edge.left && <button type="button" className="stories-arrow left" onClick={() => slide(-1)} aria-label="Earlier statuses"><Icon name="chevron-left" size={18} /></button>}
      {edge.right && <button type="button" className="stories-arrow right" onClick={() => slide(1)} aria-label="More statuses"><Icon name="chevron-right" size={18} /></button>}
      <div className="stories-track" ref={track} onScroll={measure}>
        <button className="story story-add" onClick={() => (user ? (mine ? setOpen(groups.indexOf(mine)) : setAdding(true)) : navigate('/auth'))}>
          <span className={`story-ring ${mine ? '' : 'none'}`}>
            {user ? <Avatar user={user} size={58} /> : <span className="story-blank"><Icon name="user" size={24} /></span>}
            <span className="story-plus" onClick={(e) => { e.stopPropagation(); user ? setAdding(true) : navigate('/auth') }} role="button" aria-label="Add a status">
              <Icon name="plus" size={13} />
            </span>
          </span>
          <span className="story-name">{mine ? 'Your status' : 'Add status'}</span>
        </button>
        {others.map((g) => (
          <button key={g.user.id} className="story" onClick={() => setOpen(groups.indexOf(g))}>
            <span className={`story-ring ${g.seen ? 'seen' : ''}`}>
              <StoryThumb group={g} />
            </span>
            <span className="story-name">{g.user.name.split(' ')[0]}</span>
          </button>
        ))}
      </div>
      {open !== null && groups[open] && (
        <StoryViewer groups={groups} start={open} onClose={() => { setOpen(null); load() }} onAdd={() => { setOpen(null); setAdding(true) }} />
      )}
      {adding && <AddStatus onClose={() => setAdding(false)} onPosted={() => { setAdding(false); load() }} />}
    </div>
  )
}

// The ring shows their latest photo if there is one, otherwise their face.
function StoryThumb({ group }) {
  const last = group.statuses[group.statuses.length - 1]
  if (last.video) return <video className="story-thumb" src={`${last.video}#t=0.1`} preload="metadata" muted playsInline />
  if (last.image) return <img className="story-thumb" src={last.image} alt="" loading="lazy" />
  return <Avatar user={group.user} size={58} />
}

function StoryViewer({ groups, start, onClose, onAdd }) {
  const { user } = useApp()
  const navigate = useNavigate()
  const [g, setG] = useState(start)
  const [i, setI] = useState(0)
  // Held down (pressing the status) and busy (typing a reply, or looking at
  // who's seen it) are kept apart: lifting your finger used to un-pause the
  // status while you were still typing, so it moved on and lost your reply
  // (Dec 3: "be able to send a reply to stories").
  const [holding, setHolding] = useState(false)
  const [busy, setBusy] = useState(false)
  const paused = holding || busy
  const [elapsed, setElapsed] = useState(0)
  const group = groups[g]
  const status = group?.statuses[i]

  const next = () => {
    if (i < group.statuses.length - 1) { setI(i + 1); setElapsed(0) }
    else if (g < groups.length - 1) { setG(g + 1); setI(0); setElapsed(0) }
    else onClose()
  }
  const prev = () => {
    if (i > 0) { setI(i - 1); setElapsed(0) }
    else if (g > 0) { setG(g - 1); setI(groups[g - 1].statuses.length - 1); setElapsed(0) }
  }

  // Count each one as seen.
  useEffect(() => { if (status && user && !group.mine) api.viewStatus(status.id).catch(() => {}) }, [status?.id]) // eslint-disable-line

  // A video sets its own pace; photos and words use the clock below.
  const video = useRef(null)
  const [length, setLength] = useState(0)
  const [quiet, setQuiet] = useState(false)
  const lasts = status?.video ? length || VIDEO_S * 1000 : readFor(status)
  useEffect(() => { setLength(0) }, [status?.id])
  useEffect(() => {
    const v = video.current
    if (!v) return
    // Without a tap first, some phones only play a video that makes no sound.
    if (paused) v.pause()
    else v.play().catch(() => { v.muted = true; setQuiet(true); v.play().catch(() => {}) })
  }, [status?.id, paused])

  // The progress bar and auto-advance.
  const tick = useRef(null)
  useEffect(() => {
    if (paused || !status || status.video) return
    const began = Date.now() - elapsed
    tick.current = setInterval(() => {
      const e = Date.now() - began
      if (e >= lasts) { clearInterval(tick.current); next() } else setElapsed(e)
    }, 50)
    return () => clearInterval(tick.current)
  }, [g, i, paused]) // eslint-disable-line

  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose(); if (e.target.closest?.('input, textarea')) return; if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev() }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  if (!status) return null
  const remove = async () => {
    if (!confirm('Delete this status?')) return
    await api.deleteStatus(status.id).catch(() => {})
    onClose()
  }

  return (
    <div className="story-viewer" role="dialog" aria-label={`${group.user.name}’s status`}>
      <div className="story-stage" style={status.image || status.video ? undefined : { background: status.bg || BACKGROUNDS[0] }}
        onPointerDown={() => setHolding(true)} onPointerUp={() => setHolding(false)} onPointerLeave={() => setHolding(false)}>
        {status.image && <img className="story-photo" src={status.image} alt="" />}
        {status.video && (
          <video key={`video-${status.id}`} ref={video} className="story-photo" src={status.video} playsInline muted={quiet} preload="auto"
            onLoadedMetadata={(e) => setLength((Number.isFinite(e.target.duration) ? e.target.duration : VIDEO_S) * 1000)}
            onTimeUpdate={(e) => setElapsed(e.target.currentTime * 1000)} onEnded={next} onError={() => setTimeout(next, 1500)} />
        )}
        {status.text && <p className={`story-text ${status.image || status.video ? 'caption' : ''} ${status.text.length > 160 ? 'long' : ''}`}>{status.text}</p>}

        <div className="story-bars">
          {group.statuses.map((s, n) => (
            <span key={s.id}><i style={{ width: n < i ? '100%' : n === i ? `${Math.min(100, (elapsed / lasts) * 100)}%` : '0%' }} /></span>
          ))}
        </div>
        <div className="story-head">
          <button className="story-who" onClick={() => navigate(`/profile/${group.mine ? 'me' : group.user.id}`)}>
            <Avatar user={group.user} size={34} />
            <span><b>{group.mine ? 'You' : group.user.name}</b><em>{status.ago} ago</em></span>
          </button>
          <div className="story-tools">
            {status.video && <button onClick={() => setQuiet((x) => !x)} aria-label={quiet ? 'Turn sound on' : 'Turn sound off'}><Icon name={quiet ? 'volume-off' : 'volume'} size={18} /></button>}
            {group.mine && <button onClick={onAdd} aria-label="Add another status"><Icon name="plus" size={18} /></button>}
            {group.mine && <button onClick={remove} aria-label="Delete this status"><Icon name="trash" size={18} /></button>}
            <button onClick={onClose} aria-label="Close"><Icon name="x" size={20} /></button>
          </div>
        </div>
        <button className="story-tap left" onClick={prev} aria-label="Previous" />
        <button className="story-tap right" onClick={next} aria-label="Next" />
        {user && (group.mine
          ? <SeenBy key={status.id} statusId={status.id} onOpen={setBusy} />
          : <StoryRespond key={status.id} status={status} owner={group.user} onFocus={setBusy} />)}
      </div>
    </div>
  )
}

// Under someone else's status: tap an emoji to react, or write a reply that
// goes to your chat with them, with the status attached.
function StoryRespond({ status, owner, onFocus }) {
  const [mine, setMine] = useState(status.myReaction || null)
  const [text, setText] = useState('')
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  const react = async (emoji) => {
    const next = mine === emoji ? null : emoji
    setMine(next)
    try { setMine(await api.reactToStatus(status.id, next)); status.myReaction = next } catch { setMine(mine) }
  }
  const reply = async (e) => {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      await api.sendMessage(owner.id, text.trim(), [], { kind: 'status', id: status.id })
      setText(''); setSent('Reply sent'); onFocus(false)
      setTimeout(() => setSent(''), 2500)
    } catch (err) { setSent(err.message) }
    setBusy(false)
  }
  return (
    <div className="story-respond" onPointerDown={(e) => e.stopPropagation()}>
      <div className="story-reacts" role="group" aria-label="React">
        {REACTIONS.map((r) => (
          <button key={r} type="button" className={mine === r ? 'on' : ''} aria-pressed={mine === r} onClick={() => react(r)}>{r}</button>
        ))}
      </div>
      <form className="story-reply" onSubmit={reply}>
        <input value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} placeholder={sent || 'Send a reply'}
          onFocus={() => onFocus(true)} onBlur={() => !text && onFocus(false)} aria-label="Reply to this status" autoComplete="off" data-1p-ignore />
        <button className="story-send" disabled={!text.trim() || busy} aria-label="Send reply"><Icon name="send" size={17} /></button>
      </form>
    </div>
  )
}

// Under your own status: who has seen it, and their reactions.
function SeenBy({ statusId, onOpen }) {
  const [viewers, setViewers] = useState(null)
  const [open, setOpen] = useState(false)
  useEffect(() => { api.statusViewers(statusId).then(setViewers).catch(() => setViewers([])) }, [statusId])
  const toggle = () => { setOpen((o) => !o); onOpen(!open) }
  if (!viewers) return null
  return (
    <div className="story-seen" onPointerDown={(e) => e.stopPropagation()}>
      {open && (
        <ul className="story-seen-list">
          {viewers.length ? viewers.map((v) => (
            <li key={v.id}><Avatar user={v} size={30} /><b>{v.name}</b>{v.reaction && <span className="story-seen-react">{v.reaction}</span>}</li>
          )) : <li className="meta-dim">No one yet.</li>}
        </ul>
      )}
      <button type="button" className="story-seen-btn" onClick={toggle} aria-expanded={open}>
        <Icon name="eye" size={15} /> Seen by {viewers.length}
        {viewers.some((v) => v.reaction) && <span> · {viewers.filter((v) => v.reaction).map((v) => v.reaction).slice(0, 3).join('')}</span>}
      </button>
    </div>
  )
}

function AddStatus({ onClose, onPosted }) {
  const fileRef = useRef(null)
  const [image, setImage] = useState('')
  const [video, setVideo] = useState('')
  const [uploading, setUploading] = useState('')
  const [text, setText] = useState('')
  const [bg, setBg] = useState(BACKGROUNDS[0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const unlocks = useUnlocks()
  const extras = unlocks.has('status-extras')
  const [keepFor, setKeepFor] = useState(24)
  const [showLock, setShowLock] = useState(false)

  const pick = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError('')
    if (/^video\//.test(f.type) || videoTypeOf(f)) return pickVideo(f)
    try { setImage((await compressPhoto(f)).src); setVideo('') } catch (err) { setError(err.message) }
  }
  const pickVideo = async (f) => {
    const url = URL.createObjectURL(f)
    const seconds = await new Promise((resolve) => {
      const v = document.createElement('video')
      v.preload = 'metadata'
      v.onloadedmetadata = () => resolve(v.duration)
      v.onerror = () => resolve(0)
      v.src = url
    })
    URL.revokeObjectURL(url)
    if (seconds > VIDEO_S + 0.5) return setError(`Status videos can be up to ${VIDEO_S} seconds. This one is ${Math.round(seconds)}.`)
    setUploading('Uploading video…')
    try { setVideo(await withRetry('Uploading video', () => uploadBlob(f, videoTypeOf(f) || f.type, 'status'))); setImage('') } catch (err) { setError(err.message) }
    setUploading('')
  }
  const share = async () => {
    if (busy || (!image && !video && !text.trim())) return
    setBusy(true); setError('')
    try { await api.postStatus({ image, video, text, bg: image || video ? '' : bg, ...(extras && keepFor === 48 ? { keepFor: 48 } : {}) }); onPosted() }
    catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <Overlay onClick={onClose}>
      <div className="card modal-card status-composer" onClick={(e) => e.stopPropagation()}>
        <div className="side-card-head"><Icon name="plus-circle" size={16} /> New status <span className="meta-dim">· disappears after {extras ? keepFor : 24} hours</span></div>
        <div className="status-preview" style={image || video ? undefined : { background: bg }}>
          {image && <img src={image} alt="" />}
          {video && <video src={`${video}#t=0.1`} muted playsInline preload="metadata" />}
          <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, TEXT_MAX))} rows={image || video ? 2 : 4} maxLength={TEXT_MAX}
            placeholder={image || video ? 'Add a caption…' : 'What’s on your mind?'} className={`${image || video ? 'caption' : ''} ${text.length > 160 ? 'long' : ''}`} autoFocus />
        </div>
        <div className="status-tools">
          <input ref={fileRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" hidden onChange={pick} />
          <button type="button" className="btn ghost small" disabled={!!uploading} onClick={() => fileRef.current?.click()}><Icon name="image" size={15} /> {uploading || (image || video ? 'Change' : 'Photo or video')}</button>
          {(image || video) && <button type="button" className="btn ghost small" onClick={() => { setImage(''); setVideo('') }}><Icon name="x" size={14} /> Text only</button>}
          {!image && !video && (
            <span className="status-swatches" role="radiogroup" aria-label="Background">
              {BACKGROUNDS.map((b, i) => <button key={b} type="button" role="radio" aria-label={`Background ${i + 1}`} aria-checked={bg === b} className={bg === b ? 'on' : ''} style={{ background: b }} onClick={() => setBg(b)} />)}
              {EXTRA_BACKGROUNDS.map((b) => (
                <button key={b} type="button" role="radio" aria-checked={bg === b} aria-label={extras ? 'Extra background' : 'Extra background, locked'}
                  className={`${bg === b ? 'on' : ''} ${extras ? '' : 'locked'}`} style={{ background: b, opacity: extras ? 1 : 0.45 }}
                  onClick={() => (extras ? setBg(b) : setShowLock(true))} />
              ))}
            </span>
          )}
        </div>
        <div className="status-tools">
          <span className="seg small" role="radiogroup" aria-label="How long it stays up">
            {[24, 48].map((h) => (
              <button key={h} type="button" role="radio" aria-checked={(extras ? keepFor : 24) === h} className={(extras ? keepFor : 24) === h ? 'on' : ''}
                onClick={() => (h === 24 || extras ? setKeepFor(h) : setShowLock(true))}>
                {h === 48 && !extras && <Icon name="lock" size={11} />} {h} hours
              </button>
            ))}
          </span>
        </div>
        <p className="meta-dim status-who"><Icon name="eye" size={13} /> Seen by people you follow, people who follow you and people you’ve chatted with. {text.length > TEXT_MAX - 100 ? `${TEXT_MAX - text.length} characters left.` : ''}</p>
        {showLock && !extras && <LockedNoteFor data={unlocks.data} id="status-extras" compact />}
        {error && <p className="auth-error">{error}</p>}
        <div className="composer-foot">
          <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>
          <button className="btn primary small" onClick={share} disabled={busy || !!uploading || (!image && !video && !text.trim())}>{busy ? 'Sharing…' : 'Share status'}</button>
        </div>
      </div>
    </Overlay>
  )
}
