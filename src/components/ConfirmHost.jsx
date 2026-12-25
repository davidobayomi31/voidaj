// One "are you sure?" box for the whole app. Call `await askConfirm({...})`
// from anywhere; it resolves true (confirmed) or false (cancelled / Esc / tap outside).
// Mount <ConfirmHost /> once, near the top of the app.
import { useEffect, useRef, useState } from 'react'
import { Overlay } from './Overlay.jsx'

let open = null
export function askConfirm({ title, body, confirm = 'Confirm', cancel = 'Cancel', danger = false } = {}) {
  return new Promise((resolve) => {
    if (!open) { resolve(window.confirm([title, body].filter(Boolean).join('\n\n'))); return }
    open({ title, body, confirm, cancel, danger, resolve })
  })
}

export function ConfirmHost() {
  const [ask, setAsk] = useState(null)
  const btn = useRef(null)
  useEffect(() => {
    open = (a) => setAsk((prev) => { prev?.resolve(false); return a })
    return () => { open = null }
  }, [])
  useEffect(() => {
    if (!ask) return
    btn.current?.focus()
    const key = (e) => { if (e.key === 'Escape') done(false) }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [ask])
  const done = (v) => { ask?.resolve(v); setAsk(null) }
  if (!ask) return null
  return (
    <Overlay className="confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) done(false) }}>
      <div className="card modal-card confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h3 id="confirm-title">{ask.title}</h3>
        {ask.body && <p className="muted">{ask.body}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn ghost" onClick={() => done(false)}>{ask.cancel}</button>
          <button type="button" ref={btn} className={`btn ${ask.danger ? 'danger' : 'primary'}`} onClick={() => done(true)}>{ask.confirm}</button>
        </div>
      </div>
    </Overlay>
  )
}
