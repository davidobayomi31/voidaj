// The Companion: a button on every screen that answers “where is it, and how
// do I do it?” with a button that takes you there (server/companion.js). For
// members; visitors have the “Where do I find…?” page.
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Eagle } from './Eagle.jsx'
import { startTour } from './Tour.jsx'

const SUGGESTIONS = [
  'How do I change my password?',
  'Where are my tickets?',
  'How do I post a job?',
  'How do I get verified?',
  'Something isn’t working',
]

function Places({ places, onGo }) {
  return places.map((p) => (
    <div key={p.title} className="card assistant-place">
      <strong>{p.title}</strong>
      <p className="muted">{p.how}</p>
      {p.tour
        ? <button type="button" className="btn primary small" onClick={() => { onGo(); startTour() }}>Start</button>
        : <Link to={p.to} className="btn primary small" onClick={onGo}>Take me there</Link>}
    </div>
  ))
}

export default function Assistant() {
  const { user, assistantOpen, setAssistantOpen } = useApp()
  const location = useLocation()
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const scrollRef = useRef(null)

  // Signing out or switching account starts a fresh conversation.
  useEffect(() => { setMessages([]) }, [user?.id])

  useEffect(() => {
    if (assistantOpen && user && messages.length === 0) {
      setMessages([{ role: 'ai', text: `Hi ${user.name.split(' ')[0]} — ask me where to find something on VOIDAJ, or how to do it.` }])
    }
  }, [assistantOpen, user, messages.length])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, thinking])

  const send = async (text) => {
    const msg = text.trim()
    if (!msg || thinking) return
    setInput('')
    setMessages((m) => [...m, { role: 'user', text: msg }])
    setThinking(true)
    try {
      const reply = await api.companion(msg)
      setMessages((m) => [...m, { role: 'ai', text: reply.reply, places: reply.places }])
    } catch (err) {
      setMessages((m) => [...m, { role: 'ai', text: `Sorry — ${err.message}` }])
    }
    setThinking(false)
  }

  if (!user || location.pathname === '/welcome' || location.pathname === '/auth') return null

  if (!assistantOpen) {
    // In the inbox the floating button would sit on the message box.
    if (location.pathname.startsWith('/chats')) return null
    return (
      <button className="assistant-fab" onClick={() => setAssistantOpen(true)} aria-label="Open Companion">
        <Eagle size={30} />
        <span>Companion</span>
      </button>
    )
  }

  return (
    <div className="assistant-drawer" role="dialog" aria-label="Companion">
      <div className="assistant-head">
        <div className="assistant-title">
          <div className="assistant-orb"><Eagle size={30} /></div>
          <div>
            <strong>Your Companion</strong>
            <div className="meta-dim">Helps you find your way around</div>
          </div>
        </div>
        <button className="icon-btn" onClick={() => setAssistantOpen(false)} aria-label="Close companion">
          <Icon name="x" size={18} />
        </button>
      </div>

      <div className="assistant-body" ref={scrollRef}>
        {messages.map((m, i) => (
          <div key={i} className={`bubble-row ${m.role}`}>
            <div className={`bubble ${m.role}`}>
              <div className="bubble-text">{m.text}</div>
              {m.places?.length > 0 && <Places places={m.places} onGo={() => setAssistantOpen(false)} />}
            </div>
          </div>
        ))}
        {thinking && (
          <div className="bubble-row ai">
            <div className="bubble ai thinking">
              <span className="dot" /><span className="dot" /><span className="dot" />
            </div>
          </div>
        )}
        {messages.length <= 1 && !thinking && (
          <div className="suggestion-list">
            {SUGGESTIONS.map((s) => (
              <button key={s} className="suggestion" onClick={() => send(s)}>{s}</button>
            ))}
          </div>
        )}
      </div>

      <form className="assistant-input" onSubmit={(e) => { e.preventDefault(); send(input) }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Where do I find…?" maxLength={1000}
          aria-label="Message the companion"
        />
        <button type="submit" className="btn primary icon-only" aria-label="Send" disabled={!input.trim()}>
          <Icon name="send" size={16} />
        </button>
      </form>
    </div>
  )
}
