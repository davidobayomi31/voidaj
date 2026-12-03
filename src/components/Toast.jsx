// Small messages that confirm an action and go away on their own (David,
// Dec 3: "when i follow someone it should give a lil message at the bottom
// left that disappears in 7 seconds"). Bottom-left on a computer, at the
// top of the screen on a phone. Call toast('…') from anywhere.
import { useEffect, useState } from 'react'
import { Icon } from './Icons.jsx'

const SHOW_MS = 7000
export function toast(text, icon = 'check') {
  window.dispatchEvent(new CustomEvent('voidaj:toast', { detail: { text, icon } }))
}

export function Toaster() {
  const [list, setList] = useState([])
  useEffect(() => {
    const on = (e) => {
      const id = Math.random().toString(36).slice(2)
      // Newest last; at most three at once.
      setList((l) => [...l.slice(-2), { id, ...e.detail }])
      setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), SHOW_MS)
    }
    window.addEventListener('voidaj:toast', on)
    return () => window.removeEventListener('voidaj:toast', on)
  }, [])
  if (!list.length) return null
  // On a computer, start just right of the left menu so it isn't covered.
  const nav = typeof document !== 'undefined' && window.innerWidth >= 700 ? document.querySelector('.sidenav') : null
  const left = nav ? Math.round(nav.getBoundingClientRect().right) + 16 : undefined
  return (
    <div className="toasts" role="status" aria-live="polite" style={left ? { left } : undefined}>
      {list.map((t) => (
        <div key={t.id} className="toast">
          <Icon name={t.icon} size={15} />
          <span>{t.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setList((l) => l.filter((x) => x.id !== t.id))}><Icon name="x" size={13} /></button>
        </div>
      ))}
    </div>
  )
}
