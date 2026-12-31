// Chats — Direct Messages (one-to-one) and Group Chats (private rooms),
// laid out as a familiar two-pane inbox: conversations on the left, the
// open thread on the right. Group chats stay separate from Communities:
// Communities are public forums with posts and voting; groups here are
// private, member-only message streams.
// Every conversation shows where it came from (Nuel, Oct 25: "make it
// known where someone is communicating to you from… from community, for a
// job, about an event"): a label in the inbox, a "Re:" card at the top of
// the chat, and a small card on the message that started it. Links from a
// job, post, event, community or profile open the chat with ?job=, ?post=,
// ?event=, ?community= or ?from=profile.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { EVENTS } from '../data/seed.js'
import { StoriesRow } from '../components/Stories.jsx'
import * as api from '../api.js'
import { Icon, IconTile } from '../components/Icons.jsx'
import { useUnlocks, LockedNoteFor } from '../unlocks.jsx'
import { MediaButtons, MediaTray, MediaView } from '../components/Media.jsx'
import { showVerifiedTick } from '../verification.js'
import { moneyTalk } from '../money-words.js'
import PageTip from '../components/PageTip.jsx'
import { LinkCard } from '../components/LinkCard.jsx'
import { ChatInfo } from '../components/ChatInfo.jsx'
import { askConfirm } from '../components/ConfirmHost.jsx'
import { GroupPeople } from '../components/GroupPeople.jsx'
import { NameBadges } from '../components/Badges.jsx'
import { BadgeArt } from './Badges.jsx'
import { findCommunity } from '../communities.js'
import { toast } from '../components/Toast.jsx'
import { Overlay } from '../components/Overlay.jsx'
import { SiteNote } from '../components/Notes.jsx'

// ── Helpers ────────────────────────────────────────────────────────────
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
// "now", "5m", "3h", "2d", "1w" — the compact form inbox lists use.
function shortAgo(t) {
  const d = Date.now() - t
  if (d < MIN) return 'now'
  if (d < HOUR) return `${Math.floor(d / MIN)}m`
  if (d < DAY) return `${Math.floor(d / HOUR)}h`
  if (d < 7 * DAY) return `${Math.floor(d / DAY)}d`
  return `${Math.floor(d / (7 * DAY))}w`
}
// Divider label between message groups.
function stamp(t) {
  const d = new Date(t), today = new Date()
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === today.toDateString()) return time
  if (Date.now() - t < 7 * DAY) return `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`
}
// How each kind of origin looks.
const ORIGIN = {
  job: { icon: 'wrench', tone: 'orange', label: 'Job', re: 'You’re chatting about this job' },
  post: { icon: 'edit', tone: 'violet', label: 'Post', re: 'You’re chatting about this post' },
  event: { icon: 'calendar', tone: 'pink', label: 'Event', re: 'You’re chatting about this event' },
  community: { icon: 'community', tone: 'teal', label: 'Community', re: 'You met in this community' },
  profile: { icon: 'user', tone: 'blue', label: 'Profile', re: 'Started from their profile' },
  map: { icon: 'map-pin', tone: 'green', label: 'My City', re: 'Started from My City' },
  business: { icon: 'store', tone: 'green', label: 'Business', re: 'An enquiry about this business' },
  person: { icon: 'user', tone: 'blue', label: 'Shared profile', re: 'Shared profile · tap to view' },
  status: { icon: 'image', tone: 'violet', label: 'Status', re: 'A reply to a status' },
}

// Only these say something useful; a chat started from someone's profile
// doesn't need a card (Nuel, Nov 28: "reduced… or to only certain activities").
const SHOWN = ['job', 'post', 'event', 'community', 'business', 'person', 'status']
// A status reply sits on its message only, not as a banner over the chat.
const BANNER = SHOWN.filter((k) => k !== 'status')

// The "Re:" card: what this conversation is about, with a way back to it.
function OriginCard({ context, compact = false }) {
  if (!SHOWN.includes(context?.kind)) return null
  const o = ORIGIN[context.kind] ?? ORIGIN.post
  const inside = (
    <>
      {context.image && !context.expired ? <img src={context.image} alt="" /> : <IconTile name={o.icon} tone={o.tone} size={compact ? 26 : 40} />}
      <span>
        <b>{context.kind === 'person' ? context.title : `Re: ${context.title}`}</b>
        <em>{compact ? (context.kind === 'status' ? (context.expired ? 'Status expired' : o.label) : [o.label, context.sub].filter(Boolean).join(' · ')) : o.re}</em>
      </span>
      {context.link && <Icon name="chevron-right" size={18} />}
    </>
  )
  if (context.expired) return <div className={`dm-origin gone ${compact ? 'compact' : ''}`}>{inside}</div>
  // A status plays from the row on Home, so there's no page to open.
  if (!context.link) return <div className={`dm-origin ${compact ? 'compact' : ''}`}>{inside}</div>
  return <Link to={context.link} className={`dm-origin ${compact ? 'compact' : ''}`}>{inside}</Link>
}

// A quiet note under messages about paying outside VOIDAJ or "I've paid
// you" alerts (moneyTalk in src/money-words.js), and on job chats.
function MoneyNote() {
  return <SiteNote place="chat.money" className="dm-money-note" />
}

// The chip under a name in the inbox.
function OriginChip({ context }) {
  if (!context) return null
  const o = ORIGIN[context.kind] ?? ORIGIN.post
  return <span className={`dm-origin-chip tone-${o.tone}`}><Icon name={o.icon} size={11} /> {o.label}{context.kind !== 'profile' ? ` · ${context.title}` : ''}</span>
}

const initials = (name = '?') => name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()

function Face({ user, size = 44, group }) {
  return (
    <span className="dm-face" style={{ width: size, height: size, fontSize: size * 0.36, '--c': user?.color || user?.accent || '#8a8177' }}>
      {group ? <Icon name="users" size={Math.round(size * 0.42)} /> : user?.photo ? <img className="dm-face-photo" src={user.photo} alt="" loading="lazy" /> : initials(user?.name)}
    </span>
  )
}

// A face in the list, with the badge they chose to show on their photo.
function InboxFace({ user }) {
  const badge = user?.photoBadge?.kind === 'badge' ? user.photoBadge : null
  return (
    <span className="dm-face-wrap">
      <Face user={user} size={56} />
      {badge && <span className="avatar-badge" title={badge.name}><BadgeArt badge={badge} size={21} /></span>}
    </span>
  )
}

// Consecutive messages from one sender within 5 minutes form a group; a
// time divider appears when an hour or more has passed.
function buildRows(messages, meId) {
  const rows = []
  messages.forEach((m, i) => {
    const prev = messages[i - 1], next = messages[i + 1]
    const sender = m.fromId ?? m.author?.id
    const prevSender = prev && (prev.fromId ?? prev.author?.id)
    const nextSender = next && (next.fromId ?? next.author?.id)
    if (!prev || m.createdAt - prev.createdAt >= HOUR) rows.push({ kind: 'stamp', id: `s-${m.id}`, at: m.createdAt })
    const joinsPrev = prev && prevSender === sender && m.createdAt - prev.createdAt < 5 * MIN
    const joinsNext = next && nextSender === sender && next.createdAt - m.createdAt < 5 * MIN
    rows.push({ kind: 'msg', id: m.id, m, mine: sender === meId, first: !joinsPrev, last: !joinsNext })
  })
  return rows
}

// The time under each group of bubbles, and on your own messages the
// delivery ticks (Nuel, Oct 29: "show read and delivered sign"): one grey
// tick while sending, two grey ticks once delivered, two blue once read.
function Delivery({ m, mine, isGroup }) {
  const time = new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (!mine || isGroup) return <span className="dm-meta">{time}</span>
  const state = m.pending ? 'sending' : m.read ? 'read' : 'delivered'
  const label = state === 'read' ? 'Read' : state === 'delivered' ? 'Delivered' : 'Sending'
  return (
    <span className={`dm-meta ${state}`} title={label}>
      {time}
      <svg className="dm-ticks" viewBox="0 0 18 11" width="17" height="11" aria-label={label} role="img">
        <path d="M1 6l3.2 3.2L11 2" />
        {state !== 'sending' && <path d="M7.5 8.6l.6.6L15 2" />}
      </svg>
    </span>
  )
}

// What you can do with one message: react, reply, copy, and change your own
// for the first 15 minutes (server/chat-extras.js).
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏']
const REACTION_NAMES = { '👍': 'Thumbs up', '❤️': 'Heart', '😂': 'Laughing', '😮': 'Surprised', '😢': 'Sad', '🙏': 'Thank you' }
const EDIT_MS = 15 * MIN
function MessageMenu({ m, mine, canReply, onReact, onReply, onEdit, onDelete, onClose }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
    ref.current?.focus({ preventScroll: true })
    const away = (e) => { if (!ref.current?.contains(e.target) && !e.target.closest?.('.dm-more, .dm-bubble')) onClose() }
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const my = m.reactions?.find((x) => x.mine)?.emoji
  const act = (fn) => () => { onClose(); fn() }
  const copy = () => navigator.clipboard?.writeText(m.body).then(() => toast('Copied.')).catch(() => {})
  return (
    <div className="dm-menu" ref={ref} tabIndex={-1} role="group" aria-label="Message options">
      {canReply && !m.deleted && (
        <div className="dm-menu-emoji">
          {REACTIONS.map((e) => <button key={e} type="button" aria-pressed={my === e} className={my === e ? 'on' : ''} aria-label={REACTION_NAMES[e]} onClick={act(() => onReact(m, my === e ? null : e))}>{e}</button>)}
        </div>
      )}
      <div className="dm-menu-acts">
        {canReply && !m.deleted && <button type="button" onClick={act(() => onReply(m))}><Icon name="reply" size={15} /> Reply</button>}
        {canReply && mine && m.body && Date.now() - m.createdAt < EDIT_MS && <button type="button" onClick={act(() => onEdit(m))}><Icon name="edit" size={15} /> Edit</button>}
        {m.body && <button type="button" onClick={act(copy)}><Icon name="file-text" size={15} /> Copy</button>}
        <button type="button" className="danger" onClick={act(() => onDelete(m, mine))}><Icon name="trash" size={15} /> Delete</button>
      </div>
    </div>
  )
}

// The message being answered, above the reply. Tapping it goes there.
function Quote({ to, meId, onOpen }) {
  if (to.gone) return <span className="dm-quote gone">This message is no longer here</span>
  return <button type="button" className="dm-quote" onClick={() => onOpen(to.id)}><b>{to.fromId === meId ? 'You' : to.name}</b><span>{to.text}</span></button>
}

// ── Thread ─────────────────────────────────────────────────────────────
function Thread({ messages, meId, other, isGroup, intro, canReply = true, look, onReact, onReply, onEdit, onDelete }) {
  const boxRef = useRef(null)
  const [menu, setMenu] = useState(null)
  const goTo = (id) => {
    const el = document.getElementById(`m-${id}`)
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    el.classList.add('flash')
    setTimeout(() => el.classList.remove('flash'), 1400)
  }
  // Open on the newest message. scrollIntoView was swallowed by the site's
  // smooth scrolling; setting the container's own scrollTop before paint isn't.
  useLayoutEffect(() => {
    const box = boxRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [messages.length])
  const rows = useMemo(() => buildRows(messages, meId), [messages, meId])

  return (
    <div className="dm-thread" data-look={look || undefined} ref={boxRef}>
      {intro}
      {rows.map((r) => {
        if (r.kind === 'stamp') return <div key={r.id} className="dm-stamp">{stamp(r.at)}</div>
        const { m, mine, first, last } = r
        const author = m.author ?? other
        return (
          <div key={r.id} id={`m-${m.id}`} className={`dm-row ${menu === m.id ? 'menu-open' : ''} ${mine ? 'mine' : 'theirs'} ${first ? 'first' : ''} ${last ? 'last' : ''}`}>
            {!mine && <span className="dm-row-face">{last && <Face user={author} size={28} />}</span>}
            <div className="dm-bubble-col">
              {isGroup && !mine && first && <span className="dm-sender">{author?.name}</span>}
              {m.context && <OriginCard context={m.context} compact />}
              {m.replyTo && <Quote to={m.replyTo} meId={meId} onOpen={goTo} />}
              {m.media?.length > 0 && <div className="dm-media" title={stamp(m.createdAt)}><MediaView media={m.media} /></div>}
              {m.deleted && <button type="button" className="dm-bubble dm-deleted" onClick={() => setMenu((x) => (x === m.id ? null : m.id))}><Icon name="trash" size={13} /> {mine ? 'You deleted this message' : 'This message was deleted'}</button>}
              {m.body && <div className="dm-bubble" title={stamp(m.createdAt)} onClick={() => { if (!String(window.getSelection?.() || '')) setMenu((x) => (x === m.id ? null : m.id)) }}>{m.body}</div>}
              {m.reactions?.length > 0 && (
                <span className="dm-reactions">
                  {m.reactions.map((x) => <button key={x.emoji} type="button" className={x.mine ? 'on' : ''} disabled={!canReply} aria-pressed={!!x.mine} aria-label={`${REACTION_NAMES[x.emoji] || 'Reaction'}, ${x.count}`} onClick={() => onReact(m, x.mine ? null : x.emoji)}>{x.emoji}{x.count > 1 && <em>{x.count}</em>}</button>)}
                </span>
              )}
              {m.expiresAt && <span className="dm-vanish-mark" title={`Disappears ${stamp(m.expiresAt)}`}><Icon name="clock" size={11} /> Disappears after {VANISH_LABEL[Math.round((m.expiresAt - m.createdAt) / 1000)] || 'a while'}</span>}
              {m.body && <LinkCard text={m.body} />}
              {!isGroup && !mine && moneyTalk(m.body) && <MoneyNote />}
              {(last || m.editedAt) && <span className="dm-foot">{m.editedAt && <span className="dm-meta">Edited</span>}{last && <Delivery m={m} mine={mine} isGroup={isGroup} />}</span>}
              {menu === m.id && <MessageMenu m={m} mine={mine} canReply={canReply} onReact={onReact} onReply={onReply} onEdit={onEdit} onDelete={onDelete} onClose={() => setMenu(null)} />}
            </div>
            <button type="button" className="dm-more" aria-label="Message options" aria-expanded={menu === m.id} onClick={() => setMenu((x) => (x === m.id ? null : m.id))}><Icon name="smile" size={16} /></button>
          </div>
        )
      })}
    </div>
  )
}

function Composer({ onSend, placeholder = 'Type a message…', pending, onDropPending, reply, editing, onDropDraft, onSaveEdit }) {
  const [text, setText] = useState('')
  const [media, setMedia] = useState([])
  const [sending, setSending] = useState(false)
  const inputRef = useRef(null)
  // Editing puts the old words in the box, and puts back whatever was being
  // typed when it's done or cancelled.
  const kept = useRef('')
  const typing = useRef('')
  typing.current = text
  useEffect(() => {
    if (!editing) return
    kept.current = typing.current
    setText(editing.body)
    return () => setText(kept.current)
  }, [editing?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (reply || editing) inputRef.current?.focus() }, [reply?.id, editing?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e) => {
    e.preventDefault()
    const body = text.trim()
    if (editing) {
      if (!body || sending) return
      setSending(true)
      try { await onSaveEdit(body) } catch (err) { alert(err.message) }
      setSending(false)
      return
    }
    if ((!body && !media.length) || sending) return
    setSending(true)
    try {
      await onSend(body, media)
      setText(''); setMedia([])
    } catch (err) { alert(err.message) }
    setSending(false)
    inputRef.current?.focus()
  }
  return (
    <form className="dm-composer" onSubmit={submit}>
      {pending && (
        <div className="dm-pending">
          <Icon name={ORIGIN[pending.kind]?.icon ?? 'link'} size={14} />
          <span>Your message will say it’s about <b>{pending.title || ORIGIN[pending.kind]?.label}</b></span>
          <button type="button" className="dm-icon-btn" onClick={onDropPending} aria-label="Don’t attach this"><Icon name="x" size={14} /></button>
        </div>
      )}
      {(editing || reply) && (
        <div className="dm-pending dm-draft">
          <Icon name={editing ? 'edit' : 'reply'} size={14} />
          <span><b>{editing ? 'Edit message' : `Reply to ${reply.who}`}</b> {editing ? '' : reply.text}</span>
          <button type="button" className="dm-icon-btn" onClick={onDropDraft} aria-label={editing ? 'Stop editing' : 'Don’t reply to this'}><Icon name="x" size={14} /></button>
        </div>
      )}
      {!editing && <MediaTray media={media} setMedia={setMedia} large />}
      <div className="dm-composer-pill">
        {!editing && <MediaButtons media={media} setMedia={setMedia} className="dm-composer-icons" />}
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label="Message" />
        <button type="submit" className="dm-send-round" disabled={sending || (!text.trim() && (editing || !media.length))} aria-label={editing ? 'Save' : 'Send'}>
          <Icon name={editing ? 'check' : 'send'} size={18} />
        </button>
      </div>
    </form>
  )
}

// ── New message picker ──────────────────────────────────────────────────
function NewMessage({ profile, onPick, onClose }) {
  const [q, setQ] = useState('')
  // People you've talked to or are connected with; everyone else only when
  // you search for them (Nuel, Dec 23: don't list every member).
  const [known, setKnown] = useState(null)
  const [found, setFound] = useState(null)
  useEffect(() => { api.knownPeople().then(setKnown).catch(() => setKnown([])) }, [])
  const needle = q.trim().toLowerCase()
  useEffect(() => {
    setFound(null)
    if (!needle) return
    const t = setTimeout(() => api.searchPeople(needle).then(setFound).catch(() => setFound([])), 250)
    return () => clearTimeout(t)
  }, [needle])
  const mine = (known ?? []).filter((u) => !needle || `${u.name} ${u.handle || ''}`.toLowerCase().includes(needle))
  const have = new Set([profile.id, ...mine.map((u) => u.id)])
  const others = needle ? (found ?? []).filter((u) => !have.has(u.id)) : []
  const row = (u) => (
    <button key={u.id} className="dm-person" onClick={() => onPick(u.id)}>
      <Face user={u} size={44} />
      <span className="dm-person-text">
        <strong>{u.name}<NameBadges user={u} /></strong>
        <span className="dm-muted">{u.handle || u.title}</span>
      </span>
    </button>
  )
  return (
    <Overlay onClick={onClose}>
      <div className="dm-modal" role="dialog" aria-label="New message" onClick={(e) => e.stopPropagation()}>
        <div className="dm-modal-head">
          <span />
          <strong>New message</strong>
          <button className="dm-icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={20} /></button>
        </div>
        <label className="dm-modal-search">
          <span>To:</span>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or @username" />
        </label>
        <div className="dm-modal-list">
          {known === null || (needle && found === null && mine.length === 0) ? <p className="dm-muted dm-pick-note">Loading…</p>
            : mine.length + others.length === 0 && <p className="dm-muted dm-pick-note">{needle ? 'No one found.' : 'People you chat with or connect with show up here. To message anyone else, search for their name.'}</p>}
          {mine.length > 0 && <p className="dm-list-label">Your people</p>}
          {mine.map(row)}
          {others.length > 0 && <p className="dm-list-label">Others on VOIDAJ</p>}
          {others.map(row)}
        </div>
      </div>
    </Overlay>
  )
}

const pendingLink = (p) => ({ job: `/jobs?job=${p.id}`, post: `/post/${p.id}`, event: `/event/${p.id}`, community: `/community/${p.id}`, profile: `/profile/${p.id}`, map: '/home' }[p.kind])

// ── Inbox ──────────────────────────────────────────────────────────────
// Disappearing messages (Nuel, Dec 20): a timer for the whole conversation
// that both people see and either can change. Setting one is a Neighbour
// referral unlock when that lock is on (see /invite); Off always works.
const VANISH_LABEL = { 0: 'Off', 86400: '24 hours', 604800: '7 days', 7776000: '90 days' }
function VanishPicker({ value, onChange }) {
  const [open, setOpen] = useState(false)
  const unlocks = useUnlocks()
  const locked = unlocks.ready && !unlocks.has('disappearing-messages')
  return (
    <span className="dm-vanish">
      <button type="button" className={`dm-icon-btn${value ? ' on' : ''}`} aria-label="Disappearing messages" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="clock" size={22} />
      </button>
      {open && (
        <span className="dm-vanish-menu" role="menu">
          <b>Disappearing messages</b>
          <em>New messages in this chat vanish for both of you after:</em>
          {locked && <LockedNoteFor data={unlocks.data} id="disappearing-messages" compact />}
          {Object.entries(VANISH_LABEL).map(([secs, label]) => (
            <button key={secs} type="button" disabled={locked && secs !== '0'} role="menuitemradio" aria-checked={Number(secs) === value} className={Number(secs) === value ? 'on' : ''}
              onClick={() => { setOpen(false); onChange(Number(secs)) }}>
              {Number(secs) === value && <Icon name="check" size={14} />} {label}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

// Which chats the inbox shows. It was a row of seven pills that ran off the
// side; now one button says where you are and opens to show them all (David,
// Dec 24). Waiting requests keep a button of their own so they aren't missed.
const INBOXES = [
  ['all', 'All chats', 'message-circle'], ['direct', 'Direct', 'user'], ['groups', 'Groups', 'users'], ['jobs', 'Jobs', 'briefcase'],
  ['events', 'Events', 'calendar'], ['communities', 'Communities', 'community'], ['requests', 'Requests', 'mail'], ['archived', 'Archived', 'inbox'],
]
function InboxPicker({ value, unread, requests, onPick }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const button = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  const pick = (id) => { onPick(id); setOpen(false); button.current?.focus() }
  const count = { all: unread, requests }
  const [, label, icon] = INBOXES.find(([id]) => id === value) ?? INBOXES[0]
  return (
    <div className="dm-picker" ref={box}>
      <div className="dm-picker-row">
        <button ref={button} type="button" className="dm-picker-btn" aria-expanded={open} aria-controls="dm-picker-list" onClick={() => setOpen((o) => !o)}>
          <Icon name={icon} size={17} /> <b>{label}</b>
          {count[value] > 0 && <span className="dm-count">{count[value]}</span>}
          <Icon name="chevron-down" size={16} />
        </button>
        {requests > 0 && value !== 'requests' && !open && (
          <button type="button" className="dm-picker-req" onClick={() => pick('requests')}>{requests} {requests === 1 ? 'request' : 'requests'}</button>
        )}
      </div>
      {open && (
        <div className="dm-picker-list" id="dm-picker-list" role="group" aria-label="Show">
          {INBOXES.map(([id, name, ic]) => (
            <button key={id} type="button" aria-pressed={id === value} className={id === value ? 'on' : ''} onClick={() => pick(id)}>
              <Icon name={ic} size={17} /> <span>{name}</span>
              {count[id] > 0 && <span className="dm-count">{count[id]}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Whether a fresh copy of a chat says anything new: messages, ticks,
// reactions or edits.
const mark = (m) => `${m.id}|${m.deleted ? 1 : ''}|${m.context?.expired ? 1 : ''}|${m.context?.title || ''}|${m.read}|${m.editedAt || ''}|${m.replyTo?.gone ? 1 : ''}|${(m.reactions || []).map((r) => `${r.emoji}${r.count}${r.mine}`).join()}`
const sameMessages = (a, b) => a.length === b.length && a.every((m, i) => mark(m) === mark(b[i]))

export default function Chats() {
  const { user, profile, loading } = useApp()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState(params.get('tab') === 'groups' ? 'groups' : 'direct')
  const [conversations, setConversations] = useState([])
  const [chats, setChats] = useState([])
  const [chatsReady, setChatsReady] = useState(false)
  const [showPeople, setShowPeople] = useState(false)
  const [showInfo, setShowInfo] = useState(false)
  useEffect(() => { setShowInfo(false) }, [params]) // another chat, another page
  const [activeDm, setActiveDm] = useState(params.get('dm') || null)
  // ?chat=<id> opens that group straight away (an event's Event Circle).
  const [activeGroup, setActiveGroup] = useState(params.get('chat') || null)
  const [dmUser, setDmUser] = useState(null)
  const [dmGone, setDmGone] = useState(false)
  // Whether a block stands between you and the person in the open chat.
  const [block, setBlock] = useState({ blocked: false, blockedYou: false })
  const [vanish, setVanishState] = useState(0)
  const [messages, setMessages] = useState([])
  const [search, setSearch] = useState('')
  // Typing a name also finds people you haven't messaged yet.
  const [peopleHits, setPeopleHits] = useState([])
  useEffect(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) { setPeopleHits([]); return }
    const t = setTimeout(() => api.searchPeople(needle).then(setPeopleHits).catch(() => setPeopleHits([])), 250)
    return () => clearTimeout(t)
  }, [search])
  // Sending someone's profile: pick who gets it first.
  const [composing, setComposing] = useState(() => !!params.get('share') && !params.get('dm'))
  const [newGroup, setNewGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [filter, setFilter] = useState('all')
  // Where this chat was opened from, attached to the next message sent.
  const [pending, setPending] = useState(() => {
    const ev = params.get('event') && EVENTS.find((e) => e.id === params.get('event'))
    if (params.get('job')) return { kind: 'job', id: params.get('job'), title: '' }
    if (params.get('post')) return { kind: 'post', id: params.get('post'), title: '' }
    if (params.get('event')) return { kind: 'event', id: params.get('event'), title: ev?.title || '', sub: ev ? `${ev.date} · ${ev.time}` : '', image: ev?.cover || '' }
    if (params.get('community')) return { kind: 'community', id: params.get('community'), title: '' }
    if (params.get('business')) return { kind: 'business', id: params.get('business'), listing: params.get('listing') || undefined, title: '' }
    if (params.get('share')) return { kind: 'person', id: params.get('share'), title: '' }
    if (params.get('from') === 'profile') return { kind: 'profile', id: params.get('dm'), title: '' }
    return null
  })

  // A chat opened from a business or one of its listings: show what it's
  // about straight away (the server fills it in for real when you send).
  useEffect(() => {
    if (pending?.kind !== 'business' || pending.title) return
    api.getBusiness(pending.id).then((b) => {
      const l = b.listings.find((x) => x.id === pending.listing)
      setPending((p) => p && p.kind === 'business' ? { ...p, title: l?.title || b.name, sub: l ? b.name : 'Business', image: l?.image && !l.image.startsWith('data:') ? l.image : '' } : p)
    }).catch(() => {})
  }, [pending?.kind, pending?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Lists show in the order they were asked for. A slow one that set off
  // before a change (mute, archive) must not put the old state back.
  const asked = useRef(0)
  const shown = useRef({ dm: 0, group: 0 })
  const latest = (kind, load, set) => { const turn = ++asked.current; return load().then((d) => { if (turn > shown.current[kind]) { shown.current[kind] = turn; set(d) } }).catch(() => {}) }
  const loadConversations = () => latest('dm', api.listConversations, setConversations)
  const loadChats = () => latest('group', api.listChats, (c) => { setChats(c); setChatsReady(true) })
  useEffect(() => { if (user) { loadConversations(); loadChats() } }, [user]) // eslint-disable-line

  // Open a DM thread.
  useEffect(() => {
    if (tab !== 'direct' || !activeDm) return
    setMessages([])
    setDmGone(false)
    setBlock({ blocked: false, blockedYou: false })
    api.getThread(activeDm).then(({ other, messages, blocked, blockedYou, vanish: v }) => {
      setDmUser(other); setMessages(messages); setBlock({ blocked: !!blocked, blockedYou: !!blockedYou }); setVanishState(Number(v) || 0); loadConversations()
    }).catch(() => api.getUser(activeDm).then(setDmUser).catch((e) => { if (e.status === 404) { setDmUser(null); setDmGone(true) } }))
  }, [activeDm, tab]) // eslint-disable-line

  // While a chat is open, look for new messages and for the other person
  // reading yours, so the ticks turn blue without a refresh.
  useEffect(() => {
    if (tab !== 'direct' || !activeDm) return
    const tick = () => {
      if (document.hidden) return
      api.getThread(activeDm).then(({ messages: fresh }) => {
        setMessages((cur) => {
          return sameMessages(cur, fresh) ? cur : fresh
        })
      }).catch(() => {})
    }
    const t = setInterval(tick, 5000)
    return () => clearInterval(t)
  }, [activeDm, tab])

  // A reply or an edit in progress belongs to the chat it was started in.
  const [draft, setDraft] = useState(null) // {reply} or {editing}
  const chatKind = tab === 'groups' ? 'group' : 'dm'
  const chatId = tab === 'groups' ? activeGroup : activeDm
  useEffect(() => { setDraft(null) }, [chatKind, chatId])
  const swap = (msg) => setMessages((ms) => ms.map((m) => (m.id === msg.id ? { ...m, ...msg } : m)))
  const react = async (m, emoji) => { try { swap(await api.reactToMessage(chatKind, m.id, emoji)) } catch (e) { alert(e.message) } }
  const saveEdit = async (body) => { swap(await api.editMessage(chatKind, draft.editing.id, body)); setDraft(null); if (tab === 'groups') loadChats(); else loadConversations() }
  const startReply = (m) => setDraft({ reply: { id: m.id, who: (m.fromId ?? m.author?.id) === user.id ? 'yourself' : (m.author ?? dmUser)?.name?.split(' ')[0] || 'them', text: m.body || 'Photo or voice note' } })
  // Your own message can go for everyone; anything can go from your view.
  const [removing, setRemoving] = useState(null) // {m, mine}
  const removeMessage = async (forEveryone) => {
    const { m } = removing
    setRemoving(null)
    try {
      const left = await api.deleteMessage(chatKind, m.id, forEveryone)
      if (left) swap(left); else setMessages((ms) => ms.filter((x) => x.id !== m.id))
      if (tab === 'groups') loadChats(); else loadConversations()
    } catch (e) { alert(e.message) }
  }
  const deleteChat = async (kind, id, name) => {
    if (!(await askConfirm({ title: 'Delete this chat?', body: `Every message goes from your side and can’t be brought back. ${kind === 'dm' ? `${name} keeps their copy.` : 'Everyone else in the group keeps theirs, and you stay in it.'}`, confirm: 'Delete chat', danger: true }))) return
    await api.deleteChatForMe(kind, id)
    setShowInfo(false); setMessages([]); closeThread()
    if (kind === 'dm') loadConversations(); else loadChats()
  }
  const setPrefs = async (kind, id, prefs) => {
    const next = await api.setChatPrefs(kind, id, prefs)
    shown.current[kind] = ++asked.current
    if (kind === 'dm') setConversations((cs) => cs.map((c) => (c.other.id === id ? { ...c, ...next } : c)))
    else setChats((cs) => cs.map((c) => (c.id === id ? { ...c, ...next } : c)))
    if (kind === 'dm') loadConversations(); else loadChats()
  }

  // Name what the chat is about, for the banner above the composer.
  useEffect(() => {
    if (!pending || pending.title) return
    const name = (t) => setPending((p) => (p ? { ...p, title: t } : p))
    if (pending.kind === 'job') api.jobFlow(pending.id).then((d) => name(d.job.title || 'a job')).catch(() => name('a job'))
    if (pending.kind === 'post') api.getPost(pending.id).then((d) => name((d.post.title || d.post.body || 'a post').slice(0, 60))).catch(() => {})
    if (pending.kind === 'community') api.getCommunity(pending.id).then((c) => name(c.name)).catch(() => {})
    if (pending.kind === 'profile') name('their profile')
    if (pending.kind === 'person') api.getUser(pending.id).then((u) => setPending((p) => (p ? { ...p, title: u.name, sub: [u.handle, u.title].filter(Boolean).join(' · '), image: u.photo || '' } : p))).catch(() => name('a profile'))
  }, [pending?.kind, pending?.id]) // eslint-disable-line

  // Open a group thread.
  useEffect(() => {
    if (tab !== 'groups' || !activeGroup) return
    setMessages([])
    let live = true
    api.listChatMessages(activeGroup).then((ms) => { if (live) setMessages(ms) }).catch(() => {})
    // Groups stay up to date while they're open too.
    const t = setInterval(() => {
      if (document.hidden) return
      api.listChatMessages(activeGroup).then((fresh) => { if (live) setMessages((cur) => (sameMessages(cur, fresh) ? cur : fresh)) }).catch(() => {})
    }, 5000)
    return () => { live = false; clearInterval(t) }
  }, [activeGroup, tab])

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />
  if (!profile.onboarded) return <Navigate to="/welcome" replace />

  const switchTab = (t) => {
    setTab(t); setMessages([]); setSearch('')
    setParams(t === 'groups' ? { tab: 'groups' } : {}, { replace: true })
  }
  const openDm = (id) => { if (id !== activeDm && pending?.kind !== 'person') setPending(null); setTab('direct'); setActiveDm(id); setComposing(false); setParams({ dm: id }, { replace: true }) }
  const openGroup = (chat) => { setShowPeople(false); if (tab !== 'groups') setTab('groups'); setActiveGroup(chat.id) }
  const closeThread = () => { setShowPeople(false); setPending(null); setActiveDm(null); setActiveGroup(null); setDmUser(null); setParams(tab === 'groups' ? { tab: 'groups' } : {}, { replace: true }) }

  const sendDm = async (body, media) => {
    const msg = await api.sendMessage(activeDm, body, media, pending, draft?.reply?.id)
    setPending(null); setDraft(null)
    setMessages((m) => [...m, msg]); loadConversations()
  }
  const sendGroup = async (body, media) => {
    const msg = await api.sendChatMessage(activeGroup, body, media, draft?.reply?.id)
    setDraft(null)
    setMessages((m) => [...m, msg]); loadChats()
  }
  const createGroup = async (e) => {
    e.preventDefault()
    if (!groupName.trim()) return
    const chat = await api.createChat({ name: groupName.trim(), description: '' })
    setChats((cs) => [chat, ...cs]); setGroupName(''); setNewGroup(false); setActiveGroup(chat.id)
    // Nobody can find a new group, so the next step is adding people.
    setShowPeople(true)
  }

  const needle = search.trim().toLowerCase()
  const dmRows = conversations
    .filter((c) => !needle || `${c.other.name} ${c.context?.title || ''}`.toLowerCase().includes(needle))
    .filter((c) => (needle ? true : filter === 'archived' ? c.archived : !c.archived))
    // A request stays under Requests until you've written back (Nuel, Dec 28).
    .filter((c) => needle || filter === 'archived' || filter === 'requests' || !c.request)
    .filter((c) => ({ all: true, archived: true, direct: !c.context || c.context.kind === 'profile', jobs: c.context?.kind === 'job', events: c.context?.kind === 'event', communities: c.context?.kind === 'community', requests: c.request }[filter] ?? true))
  const requests = conversations.filter((c) => c.request && !c.archived).length
  // The conversation's subject: the newest message that carried one.
  const threadContext = [...messages].reverse().find((m) => m.context)?.context ?? conversations.find((c) => c.other.id === activeDm)?.context ?? null
  const groupRows = [...chats]
    .sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))
    .filter((c) => !needle || c.name.toLowerCase().includes(needle))
    .filter((c) => (needle ? true : tab === 'direct' ? c.archived : !c.archived))
  const conversation = conversations.find((c) => c.other.id === activeDm)
  const group = chats.find((c) => c.id === activeGroup)
  const threadOpen = tab === 'direct' ? !!activeDm : !!activeGroup
  const unreadTotal = conversations.reduce((n, c) => n + (c.muted || c.request ? 0 : c.unread || 0), 0)
  const roomClosed = !!group?.communityId && !!findCommunity(group.communityId)?.chatOff
  const roomSeen = !!group?.communityId && !!findCommunity(group.communityId)?.chatPreview
  const threadProps = { onReact: react, onReply: startReply, look: user.chatLook, onEdit: (m) => setDraft({ editing: { id: m.id, body: m.body } }), onDelete: (m, mine) => setRemoving({ m, mine }) }
  const composerProps = { reply: draft?.reply, editing: draft?.editing, onDropDraft: () => setDraft(null), onSaveEdit: saveEdit }

  const groupItem = (c) => (
    <button key={c.id} className={`dm-item ${activeGroup === c.id ? 'active' : ''}`} onClick={() => openGroup(c)}>
      <Face user={c} size={56} group />
      <span className="dm-item-text">
        <span className="dm-item-name">{c.name}{c.muted && <span className="dm-request dm-quiet">Muted</span>}</span>
        <span className="dm-item-preview">
          <span className="dm-item-last">{c.lastMessage || `${c.memberCount} member${c.memberCount === 1 ? '' : 's'}`}</span>
          {c.lastMessage && <><span className="dm-item-dot">·</span><span>{shortAgo(c.lastAt)}</span></>}
        </span>
      </span>
    </button>
  )

  return (
    <div className="dm-page">
      <div className={`dm ${threadOpen ? 'thread-open' : ''}`}>
        {/* ── Left: inbox ── */}
        <aside className="dm-inbox" aria-label="Conversations">
          <header className="dm-inbox-head">
            <strong className="dm-me">{profile.handle?.replace(/^@/, '') || profile.name}</strong>
            <button className="dm-icon-btn" onClick={() => (tab === 'groups' ? setNewGroup(true) : setComposing(true))}
              aria-label={tab === 'groups' ? 'New group' : 'New message'}>
              <Icon name="edit" size={22} />
            </button>
          </header>
          <div className="dm-tip"><PageTip id="chats" title="Your messages">Chats are private between you and the other person. Tap “All chats” to see just groups, jobs, events or requests.</PageTip></div>

          <label className="dm-search">
            <Icon name="search" size={16} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label="Search conversations" />
          </label>

          {/* Nuel, Nov 28: "status update should be somewhere here also". */}
          <div className="dm-stories"><StoriesRow /></div>

          <InboxPicker value={tab === 'groups' ? 'groups' : filter} unread={unreadTotal} requests={requests}
            onPick={(id) => { if (id === 'groups') switchTab('groups'); else { if (tab !== 'direct') switchTab('direct'); setFilter(id) } }} />

          <div className="dm-list">
            {tab === 'direct' && (
              <>
                {dmRows.length === 0 && !(needle && peopleHits.length) && !(filter === 'archived' && !needle && groupRows.length > 0) && (
                  <p className="dm-muted dm-list-empty">{needle ? 'No matches.' : filter === 'requests' ? 'No message requests.' : filter === 'archived' ? 'No archived chats. Archive one from its ⓘ page to tidy it away; it comes back when there’s a new message.' : filter !== 'all' ? 'Nothing here yet.' : 'No messages yet.'}</p>
                )}
                {dmRows.map((c) => (
                  <button key={c.other.id} className={`dm-item ${activeDm === c.other.id ? 'active' : ''} ${c.unread ? 'unread' : ''}`} onClick={() => openDm(c.other.id)}>
                    <InboxFace user={c.other} />
                    <span className="dm-item-text">
                      <span className="dm-item-name">{c.other.name}<NameBadges user={c.other} />{c.blocked ? <span className="dm-request">Blocked</span> : c.request && <span className="dm-request">Request</span>}{c.muted && <span className="dm-request dm-quiet">Muted</span>}</span>
                      <OriginChip context={c.context} />
                      <span className="dm-item-preview">
                        <span className="dm-item-last">{c.lastMessage}</span>
                        <span className="dm-item-dot">·</span>
                        <span>{shortAgo(c.lastAt)}</span>
                      </span>
                    </span>
                    {c.unread > 0 && <span className="dm-unread" aria-label={`${c.unread} unread`} />}
                  </button>
                ))}
                {filter === 'archived' && !needle && groupRows.map(groupItem)}
                {needle && (() => {
                  const have = new Set(dmRows.map((c) => c.other.id))
                  const more = peopleHits.filter((u) => u.id !== profile.id && !have.has(u.id))
                  return more.length > 0 && (
                    <>
                      <p className="dm-list-label">People</p>
                      {more.map((u) => (
                        <button key={u.id} className="dm-item" onClick={() => { setSearch(''); openDm(u.id) }}>
                          <InboxFace user={u} />
                          <span className="dm-item-text">
                            <span className="dm-item-name">{u.name}<NameBadges user={u} /></span>
                            <span className="dm-item-preview"><span className="dm-item-last">{u.handle || u.title || 'Send a message'}</span></span>
                          </span>
                        </button>
                      ))}
                    </>
                  )
                })()}
              </>
            )}

            {tab === 'groups' && (
              <>
                {newGroup && (
                  <form className="dm-newgroup" onSubmit={createGroup}>
                    <input autoFocus value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Name your group" maxLength={60} />
                    <button className="dm-send" disabled={!groupName.trim()}>Create</button>
                    <button type="button" className="dm-icon-btn" onClick={() => setNewGroup(false)} aria-label="Cancel"><Icon name="x" size={18} /></button>
                  </form>
                )}
                {groupRows.length === 0 && !newGroup && <p className="dm-muted dm-list-empty">{needle ? 'No matches.' : 'No groups yet.'}</p>}
                {groupRows.map(groupItem)}
              </>
            )}
          </div>
        </aside>

        {/* ── Right: thread ── */}
        <section className="dm-pane" aria-label="Conversation">
          {tab === 'direct' && activeDm && dmUser && (
            <>
              <header className="dm-pane-head">
                <button className="dm-icon-btn dm-back" onClick={closeThread} aria-label="Back"><Icon name="back" size={22} /></button>
                <Link to={`/profile/${dmUser.id}`} className="dm-pane-who">
                  <Face user={dmUser} size={44} />
                  <span>
                    <strong>{dmUser.name}<NameBadges user={dmUser} /></strong>
                    <span className="dm-muted">{dmUser.title || 'Voidaj member'}</span>
                  </span>
                </Link>
                <VanishPicker value={vanish} onChange={async (secs) => { try { setVanishState(await api.setVanish(dmUser.id, secs)) } catch (e) { alert(e.message) } }} />
                <button type="button" className="dm-icon-btn" onClick={() => setShowInfo(true)} aria-label="Chat info"><Icon name="info" size={24} /></button>
              </header>
              {vanish > 0 && <div className="dm-vanish-bar"><Icon name="clock" size={14} /> Disappearing messages are on. New messages vanish after {VANISH_LABEL[vanish]}.</div>}
              {(threadContext || pending) && BANNER.includes((threadContext && !pending ? threadContext : pending)?.kind) && <div className="dm-origin-bar"><OriginCard context={threadContext && !pending ? threadContext : { ...pending, link: pendingLink(pending) }} /></div>}
              {(threadContext || pending)?.kind === 'job' && <MoneyNote />}
              <Thread
                key={dmUser.id} messages={messages} meId={user.id} other={dmUser} canReply={!block.blocked && !block.blockedYou} {...threadProps}
                intro={(
                  <div className="dm-intro">
                    <Face user={dmUser} size={96} />
                    <strong>{dmUser.name}</strong>
                    <span className="dm-muted">{dmUser.title || 'Voidaj member'}{dmUser.city ? ` · ${dmUser.city}` : ''}</span>
                    <Link to={`/profile/${dmUser.id}`} className="dm-intro-btn">View profile</Link>
                  </div>
                )}
              />
              {block.blocked ? (
                <div className="dm-blocked">
                  <span>You blocked {dmUser.name.split(' ')[0]}. They can’t message you.</span>
                  <button className="btn small" onClick={() => api.toggleBlock(dmUser.id).then(() => { setBlock((b) => ({ ...b, blocked: false })); loadConversations() }).catch(() => {})}>Unblock</button>
                </div>
              ) : block.blockedYou ? (
                <div className="dm-blocked"><span>You can’t reply to this conversation.</span></div>
              ) : (
                <Composer key={`box-${activeDm}`} onSend={sendDm} pending={pending} onDropPending={() => setPending(null)} {...composerProps} />
              )}
            </>
          )}

          {tab === 'groups' && group && (
            <>
              <header className="dm-pane-head">
                <button className="dm-icon-btn dm-back" onClick={closeThread} aria-label="Back"><Icon name="back" size={22} /></button>
                <button type="button" className="dm-pane-who gp-open" onClick={() => setShowPeople(true)}>
                  <Face user={group} size={44} group />
                  <span>
                    <strong>{group.name}</strong>
                    <span className="dm-muted">{group.memberCount} member{group.memberCount === 1 ? '' : 's'}</span>
                  </span>
                </button>
                <button type="button" className="dm-icon-btn" onClick={() => setShowPeople(true)} aria-label="People in this group"><Icon name="users" size={22} /></button>
                <button type="button" className="dm-icon-btn" onClick={() => setShowInfo(true)} aria-label="Chat info"><Icon name="info" size={24} /></button>
              </header>
              {roomSeen && <div className="dm-vanish-bar"><Icon name="eye" size={14} /> This is an open community. People who haven’t joined can see the latest messages.</div>}
              <Thread
                key={group.id} messages={messages} meId={user.id} isGroup canReply={!roomClosed} {...threadProps}
                intro={(
                  <div className="dm-intro">
                    <Face user={group} size={96} group />
                    <strong>{group.name}</strong>
                    <span className="dm-muted">{group.description || 'A private group chat'}</span>
                  </div>
                )}
              />
              {roomClosed
                ? <div className="dm-blocked"><span>Chat is switched off in this community.</span></div>
                : <Composer key={`box-${activeGroup}`} onSend={sendGroup} {...composerProps} />}
            </>
          )}

          {tab === 'direct' && activeDm && !dmUser && dmGone && (
            <div className="dm-empty">
              <span className="dm-empty-ring"><Icon name="user" size={44} /></span>
              <strong>We couldn’t find that person</strong>
              <span className="dm-muted">The link may be old, or they may have left VOIDAJ.</span>
              <button className="dm-primary" onClick={closeThread}>Back to your chats</button>
            </div>
          )}

          {tab === 'groups' && activeGroup && !group && chatsReady && (
            <div className="dm-empty">
              <span className="dm-empty-ring"><Icon name="lock" size={44} /></span>
              <strong>You’re not in this group</strong>
              <span className="dm-muted">Group chats are only for the people in them. Ask someone in it to add you.</span>
              <button className="dm-primary" onClick={closeThread}>Back to your groups</button>
            </div>
          )}

          {!threadOpen && (
            <div className="dm-empty">
              <span className="dm-empty-ring"><Icon name={tab === 'groups' ? 'users' : 'send'} size={44} /></span>
              <strong>{tab === 'groups' ? 'Your groups' : 'Your messages'}</strong>
              <span className="dm-muted">{tab === 'groups' ? 'Private rooms for the people you choose.' : 'Send a private message to someone in the city.'}</span>
              <button className="dm-primary" onClick={() => (tab === 'groups' ? setNewGroup(true) : setComposing(true))}>
                {tab === 'groups' ? 'New group' : 'Send message'}
              </button>
            </div>
          )}
        </section>
      </div>

      {showInfo && tab === 'direct' && dmUser && (
        <ChatInfo onDelete={() => deleteChat('dm', dmUser.id, dmUser.name.split(' ')[0])} prefs={conversation} onPrefs={(p) => setPrefs('dm', dmUser.id, p)} other={dmUser} meId={user.id} vanishLabel={VANISH_LABEL[vanish]} blocked={block.blocked} onClose={() => setShowInfo(false)}
          onBlock={() => api.toggleBlock(dmUser.id).then(() => { setBlock((b) => ({ ...b, blocked: !b.blocked })); loadConversations() })} />
      )}
      {showInfo && tab === 'groups' && group && (
        <ChatInfo onDelete={() => deleteChat('group', group.id, group.name)} prefs={group} onPrefs={(p) => setPrefs('group', group.id, p)} group={group} meId={user.id} onClose={() => setShowInfo(false)} onPeople={() => { setShowInfo(false); setShowPeople(true) }} />
      )}
      {showPeople && group && (
        <GroupPeople group={group} meId={user.id} onChange={loadChats} onClose={() => setShowPeople(false)}
          onLeft={() => { closeThread(); setMessages([]); loadChats() }} />
      )}
      {removing && (
        <Overlay onClick={() => setRemoving(null)}>
          <div className="dm-modal dm-remove" role="dialog" aria-modal="true" aria-label="Delete message" onClick={(e) => e.stopPropagation()}>
            <strong>Delete this message?</strong>
            {removing.mine && !removing.m.deleted && <button type="button" className="btn danger" onClick={() => removeMessage(true)}>Delete for everyone</button>}
            <button type="button" className="btn ghost" onClick={() => removeMessage(false)}>Delete for me</button>
            <button type="button" className="btn ghost" onClick={() => setRemoving(null)}>Cancel</button>
            <span className="dm-muted">{removing.mine && !removing.m.deleted ? 'They may have read it already.' : 'They’ll still have their copy.'} It can’t be brought back.</span>
          </div>
        </Overlay>
      )}
      {composing && <NewMessage profile={profile} onPick={openDm} onClose={() => setComposing(false)} />}
    </div>
  )
}
