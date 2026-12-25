// ── @ and # suggestions while typing ─────────────────────────────────
// A drop-in <textarea> (David, Dec 23: "when someone tries to @ another
// person or another place or something popular, or #, there should be
// suggestions"). The server had a route for it since the engagement work,
// but no box ever asked it, so typing "@femi" showed nothing.
//
//   @  → people (by username or name), then places. A place goes in as a
//        #tag (#abuja), since a place has no profile to mention.
//   #  → hashtags people are using now, most used first, then places and
//        communities.
//
// Arrow keys move, Enter or Tab picks, Escape closes; a tap picks on a
// phone. Everything else (value, onChange, onKeyDown, ref…) passes
// through, so it replaces a <textarea> one for one.
import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import * as api from '../api.js'
import { KNOWN_CITIES } from '../places.js'
import { allCommunities } from '../communities.js'
import { Avatar } from './bits.jsx'
import { Icon } from './Icons.jsx'

// The @word or #word the caret is in, if any: { sign, query, start }.
export function tokenAt(text, caret) {
  const before = String(text || '').slice(0, caret)
  const m = before.match(/(^|[\s([{"'])([@#])([A-Za-z0-9_.]{0,30})$/)
  if (!m) return null
  return { sign: m[2], query: m[3], start: before.length - m[3].length - 1 }
}

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_]/g, '')

function placeMatches(query, limit) {
  const q = query.toLowerCase()
  if (!q) return []
  const seen = new Set()
  return KNOWN_CITIES
    .filter((c) => c.name.toLowerCase().startsWith(q))
    .filter((c) => { const k = slug(c.name); if (seen.has(k)) return false; seen.add(k); return true })
    .slice(0, limit)
    .map((c) => ({ key: `place-${slug(c.name)}`, kind: 'place', label: c.name, sub: 'Place', insert: `#${slug(c.name)}` }))
}

function communityMatches(query, limit) {
  const q = query.toLowerCase()
  if (!q) return []
  return allCommunities()
    .filter((c) => slug(c.name).startsWith(slug(q)) || c.name.toLowerCase().startsWith(q))
    .slice(0, limit)
    .map((c) => ({ key: `community-${c.id}`, kind: 'community', label: c.name, sub: 'Community', insert: `#${slug(c.name)}` }))
}

async function suggestionsFor({ sign, query }) {
  if (sign === '@') {
    const people = await api.searchHandles(query).catch(() => [])
    return [
      ...people.slice(0, 6).map((u) => ({ key: `user-${u.id}`, kind: 'person', user: u, label: u.name, sub: u.handle, insert: u.handle })),
      ...placeMatches(query, 3),
    ]
  }
  const tags = await api.popularTags(query).catch(() => [])
  const seen = new Set(tags.map((t) => t.tag))
  return [
    ...tags.slice(0, 6).map((t) => ({ key: `tag-${t.tag}`, kind: 'tag', label: `#${t.tag}`, sub: t.count === 1 ? '1 post' : `${t.count} posts`, insert: `#${t.tag}` })),
    ...placeMatches(query, 3).filter((p) => !seen.has(p.insert.slice(1))),
    ...communityMatches(query, 2).filter((c) => !seen.has(c.insert.slice(1))),
  ]
}

export const MentionTextarea = forwardRef(function MentionTextarea({ value, onChange, onKeyDown, onBlur, className = '', ...rest }, outerRef) {
  const ref = useRef(null)
  useImperativeHandle(outerRef, () => ref.current)
  const listId = useId()
  const [token, setToken] = useState(null)
  const [items, setItems] = useState([])
  const [active, setActive] = useState(0)
  // Escape closes the list for this @ or # until a new one is typed, even if
  // suggestions were still on their way when it was pressed.
  const [dismissed, setDismissed] = useState(null)
  const ask = useRef(0)

  const look = (el) => setToken(el && document.activeElement === el ? tokenAt(el.value, el.selectionStart ?? el.value.length) : null)

  // Fetch suggestions for the word being typed (a short pause first, and
  // only the newest answer counts).
  useEffect(() => {
    if (!token) { setItems([]); return }
    const n = ++ask.current
    const t = setTimeout(() => {
      suggestionsFor(token).then((list) => { if (n === ask.current) { setItems(list); setActive(0) } })
    }, 120)
    return () => clearTimeout(t)
  }, [token?.sign, token?.query, token?.start]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = !!token && items.length > 0 && dismissed !== token.start

  const pick = (item) => {
    const el = ref.current
    if (!el || !token) return
    const caret = el.selectionStart ?? el.value.length
    const after = el.value.slice(caret)
    const text = `${el.value.slice(0, token.start)}${item.insert}${/^\s/.test(after) ? '' : ' '}`
    const next = text + after
    // Put the new text in the box and the caret after it before the next key
    // lands. Moving the caret a moment later pulled it back while someone was
    // already typing, so "at the park" came out as "parkat the".
    flushSync(() => {
      onChange?.({ target: { value: next, name: rest.name }, currentTarget: { value: next } })
      setToken(null); setItems([])
    })
    el.focus()
    el.setSelectionRange(text.length, text.length)
  }

  const keyDown = (e) => {
    if (e.key === 'Escape' && token && dismissed !== token.start) { e.preventDefault(); setDismissed(token.start); setItems([]); return }
    if (open && !e.nativeEvent?.isComposing) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % items.length); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + items.length) % items.length); return }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(items[active]); return }
    }
    onKeyDown?.(e)
  }

  return (
    <span className="mention-wrap">
      <textarea ref={ref} value={value} className={className}
        onChange={(e) => { onChange?.(e); look(e.target) }}
        onKeyDown={keyDown}
        onKeyUp={(e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) look(e.target) }}
        onClick={(e) => look(e.target)}
        onBlur={(e) => { setTimeout(() => { setToken(null); setItems([]) }, 150); onBlur?.(e) }}
        aria-autocomplete="list" aria-controls={open ? listId : undefined} aria-expanded={open}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        {...rest} />
      {open && (
        <ul className="mention-list" id={listId} role="listbox" aria-label={token.sign === '@' ? 'People and places' : 'Hashtags'}>
          {items.map((item, i) => (
            <li key={item.key} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={i === active ? 'on' : ''}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(item)} onMouseEnter={() => setActive(i)}>
              {item.kind === 'person'
                ? <Avatar user={item.user} size={28} />
                : <span className="mention-icon"><Icon name={item.kind === 'tag' ? 'tag' : item.kind === 'place' ? 'map-pin' : 'community'} size={15} /></span>}
              <span className="mention-text"><b>{item.label}</b><em>{item.sub}</em></span>
            </li>
          ))}
        </ul>
      )}
    </span>
  )
})
