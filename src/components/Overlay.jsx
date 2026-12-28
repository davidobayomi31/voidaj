// The dark backdrop behind every pop-up. It is always put at the end of the
// page, never inside the card that opened it: inside a post, the feed's
// sticky tabs, the header and the bottom bar were drawn over "Edit post"
// (Nuel, Dec 24; the same bug had been fixed one pop-up at a time before).
// Use this for every pop-up; src/components/Overlay.test.jsx checks that
// nothing makes its own.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

// Escape does what clicking outside the pop-up does, for the one on top.
export function Overlay({ className = '', children, ...props }) {
  const el = useRef(null)
  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if ([...document.querySelectorAll('.modal-backdrop')].at(-1) !== el.current) return
      e.preventDefault()
      el.current.click()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return createPortal(<div ref={el} className={`modal-backdrop ${className}`.trim()} {...props}>{children}</div>, document.body)
}
