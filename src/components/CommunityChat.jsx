// A community's Chat tab (Nuel's Communities note: Discussions, Chat,
// Events, Members). Discussions are posts with replies; Chat is the
// community's group chats, for talking in real time. Members can start one.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon, IconTile } from './Icons.jsx'
import { Avatar } from './bits.jsx'

// The last few messages in an open community, for people deciding whether to
// join (Nuel, Dec 23: "If it's a public community show preview of recent chat").
export function ChatPreview({ community }) {
  const { user } = useApp()
  const [list, setList] = useState(null)
  useEffect(() => {
    if (!user || community.chatPreview === false) return setList([])
    api.chatPreview(community.id).then(setList).catch(() => setList([]))
  }, [community.id, community.chatPreview, user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!list?.length) return null
  return (
    <section className="card cm-preview" aria-label="Recent chat">
      <h3><Icon name="chat" size={15} /> Recent chat</h3>
      <ul>
        {list.map((m) => (
          <li key={m.id}><Avatar user={{ name: m.name, photo: m.photo, color: m.color }} size={28} /><span><b>{m.name}</b> <em>{m.ago} ago · {m.room}</em><p>{m.text}</p></span></li>
        ))}
      </ul>
      <p className="meta-dim">Join {community.name} to reply.</p>
    </section>
  )
}

export function CommunityChat({ community, isMember }) {
  const { user } = useApp()
  const navigate = useNavigate()
  const [chats, setChats] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!user || !isMember) return setChats([])
    api.communityChats(community.id).then(setChats).catch(() => setChats([]))
  }, [community.id, user?.id, isMember]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (chat) => {
    try { if (!chat.joined) await api.joinChat(chat.id) } catch (err) { return alert(err.message) }
    navigate(`/chats?tab=groups&chat=${chat.id}`)
  }
  const start = async (e) => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    try { const chat = await api.createChat({ name: name.trim(), communityId: community.id }); navigate(`/chats?tab=groups&chat=${chat.id}`) } catch (err) { alert(err.message) }
    setBusy(false)
  }

  if (!user) return <p className="meta-dim empty-note">Sign in to chat with this community.</p>
  if (!isMember) return <><ChatPreview community={community} /><p className="meta-dim empty-note">Join the community to chat with its members.</p></>
  if (chats === null) return <p className="meta-dim">Loading…</p>
  return (
    <div className="cm-chat">
      {community.chatOff ? <p className="meta-dim empty-note"><Icon name="lock" size={13} /> Chat is switched off in this community. You can still read what was said.</p>
        : community.chatPreview && <p className="meta-dim cm-open-note"><Icon name="eye" size={13} /> This community is open, so people who haven’t joined can see the latest messages here.</p>}
      {chats.length === 0 && !community.chatOff && <p className="meta-dim empty-note">No chats here yet. Start the first one.</p>}
      <ul className="cm-chat-list">
        {chats.map((c) => (
          <li key={c.id}>
            <button type="button" className="card card-link cm-chat-row" onClick={() => open(c)}>
              <IconTile name="chat" tone="violet" size={40} />
              <span><b>{c.name}</b><em>{c.lastMessage ? c.lastMessage.slice(0, 80) : c.description || 'No messages yet'} · {c.memberCount} in it</em></span>
              <span className="btn ghost small">{c.joined ? 'Open' : 'Join'}</span>
            </button>
          </li>
        ))}
      </ul>
      {!community.chatOff && <form className="cm-chat-new" onSubmit={start}>
        <input className="job-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Start a chat, e.g. Weekend meetups" maxLength={60} aria-label="Chat name" />
        <button className="btn primary small" disabled={!name.trim() || busy}><Icon name="plus" size={14} /> Start chat</button>
      </form>}
    </div>
  )
}
