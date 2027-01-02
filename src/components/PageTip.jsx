import { useState } from 'react'
import { Icon } from './Icons.jsx'

// A short tip the first time someone opens a page (Nuel, Dec 10: "give
// extra tours on other things people open"). Shown once per page on this
// device; "Got it" puts it away for good.
const KEY = 'voidaj_tips_seen'
const seen = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }

// A question waits until the tip on the same page is put away (Asks.jsx).
const WITH_TIP = ['jobs', 'communities', 'explore']
export const tipOpen = (id) => WITH_TIP.includes(id) && !seen().includes(id)

export default function PageTip({ id, title, children }) {
  const [open, setOpen] = useState(() => !seen().includes(id))
  if (!open) return null
  const close = () => {
    setOpen(false)
    try { localStorage.setItem(KEY, JSON.stringify([...new Set([...seen(), id])])) } catch { /* private mode */ }
    window.dispatchEvent(new Event('voidaj:tip'))
  }
  return (
    <aside className="page-tip" role="note" aria-label={title}>
      <span className="page-tip-icon"><Icon name="sparkle" size={16} /></span>
      <div className="page-tip-text"><b>{title}</b><span>{children}</span></div>
      <button type="button" className="btn small page-tip-ok" onClick={close}>Got it</button>
    </aside>
  )
}
