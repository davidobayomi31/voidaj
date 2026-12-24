// Send a job, service, event, profile or community into a chat (Nuel,
// Dec 21: "Allow people forward jobs and services, events, profiles and
// communities in chat, groups and community"). It sends the link, and chats
// show VOIDAJ links as a card (LinkCard), so it arrives as a proper preview.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Overlay } from './Overlay.jsx'

export function ForwardButton({ path, title, label = 'Send in chat', className = 'btn ghost small' }) {
  const { user } = useApp()
  const [open, setOpen] = useState(false)
  if (!user) return null
  return (
    <>
      <button type="button" className={className} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true) }} aria-label={label || 'Send in chat'}>
        <Icon name="send" size={14} />{label ? ` ${label}` : ''}
      </button>
      {open && createPortal(<ForwardSheet path={path} title={title} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

function ForwardSheet({ path, title, onClose }) {
  const [people, setPeople] = useState(null)
  const [groups, setGroups] = useState([])
  const [sent, setSent] = useState({})
  const [note, setNote] = useState('')
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    api.listConversations().then((c) => setPeople(c.filter((x) => !x.blocked).map((x) => x.other))).catch(() => setPeople([]))
    api.listChats().then((c) => setGroups(c.filter((x) => x.joined))).catch(() => {})
  }, [])
  const url = `${window.location.origin}${path}`
  const text = `${note.trim() ? note.trim() + '\n' : ''}${title ? title + '\n' : ''}${url}`
  const send = async (key, fn) => {
    setError('')
    setSent((s) => ({ ...s, [key]: 'sending' }))
    try { await fn(); setSent((s) => ({ ...s, [key]: 'sent' })) } catch (e) { setError(e.message); setSent((s) => ({ ...s, [key]: '' })) }
  }
  const f = filter.trim().toLowerCase()
  const match = (s) => !f || String(s || '').toLowerCase().includes(f)
  const btn = (key, fn) => (
    <button type="button" className={`btn small ${sent[key] === 'sent' ? 'ghost' : 'primary'}`} disabled={!!sent[key]} onClick={() => send(key, fn)}>
      {sent[key] === 'sent' ? <><Icon name="check" size={13} /> Sent</> : sent[key] ? 'Sending…' : 'Send'}
    </button>
  )
  return (
    <Overlay onClick={onClose}>
      <div className="card modal-card fwd-sheet" role="dialog" aria-label="Send in chat" onClick={(e) => e.stopPropagation()}>
        <div className="side-card-head"><Icon name="send" size={16} /> Send in chat <button type="button" className="icon-btn subtle" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button></div>
        {title && <p className="fwd-what"><b>{title}</b></p>}
        <input className="job-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a message (optional)" maxLength={200} />
        <input className="job-input" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search chats" />
        {error && <p className="auth-error">{error}</p>}
        <div className="fwd-list">
          {people === null && <p className="meta-dim">Loading…</p>}
          {groups.filter((g) => match(g.name)).map((g) => (
            <div key={g.id} className="fwd-row">
              <span className="fwd-group" style={{ '--accent': g.accent || 'var(--brand)' }}><Icon name="community" size={16} /></span>
              <span className="fwd-name"><b>{g.name}</b><em>{g.communityId ? 'Community chat' : 'Group'} · {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}</em></span>
              {btn(`g:${g.id}`, () => api.sendChatMessage(g.id, text))}
            </div>
          ))}
          {(people || []).filter((p) => match(p.name) || match(p.handle)).map((p) => (
            <div key={p.id} className="fwd-row">
              <Avatar user={p} size={34} />
              <span className="fwd-name"><b>{p.name}</b><em>{p.handle}</em></span>
              {btn(`u:${p.id}`, () => api.sendMessage(p.id, text))}
            </div>
          ))}
          {people && !people.length && !groups.length && <p className="meta-dim">No chats yet. Start one from someone’s profile, then you can send things to them here.</p>}
        </div>
      </div>
    </Overlay>
  )
}
