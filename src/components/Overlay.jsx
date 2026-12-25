// The dark backdrop behind every pop-up. It is always put at the end of the
// page, never inside the card that opened it: inside a post, the feed's
// sticky tabs, the header and the bottom bar were drawn over "Edit post"
// (Nuel, Dec 24; the same bug had been fixed one pop-up at a time before).
// Use this for every pop-up; src/components/Overlay.test.jsx checks that
// nothing makes its own.
import { createPortal } from 'react-dom'

export function Overlay({ className = '', children, ...props }) {
  return createPortal(<div className={`modal-backdrop ${className}`.trim()} {...props}>{children}</div>, document.body)
}
