// Asked before anything else (Nuel, Nov 10: "Ask about age before
// anything", "Our limit is 16 for now"). Email sign-up asks on the form;
// this catches accounts made with Google or Apple. It is asked once, when the
// account is made; accounts from before 19 Nov 2026 are never asked at sign-in.
// A date of birth given on the sign-up page before going to Google or
// Apple is sent straight away, so nobody is asked twice.
import { useEffect, useState } from 'react'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { MIN_AGE, savedBirthDate, savedRef, clearSignUpCarryOver } from '../age.js'
import { Overlay } from './Overlay.jsx'

export default function AgeGate() {
  const { user, setUser, logout } = useApp()
  const [over16, setOver16] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const needs = !!user?.needsAge

  const send = async (d) => {
    setBusy(true); setError('')
    try {
      let country = ''
      try { country = localStorage.getItem('voidaj_country') || ''; localStorage.removeItem('voidaj_country') } catch { /* private mode */ }
      const u = await api.setAge(d, savedRef(), country)
      clearSignUpCarryOver()
      setUser(u)
    } catch (e) { setError(e.message) }
    setBusy(false)
  }
  useEffect(() => {
    const early = savedBirthDate()
    if (needs && early) send(early === 'over16' ? { over16: true } : early)
  }, [needs]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!needs) return null
  return (
    <Overlay className="age-gate" role="dialog" aria-modal="true" aria-labelledby="age-gate-title">
      <form className="card modal-card age-gate-card" onSubmit={(e) => { e.preventDefault(); if (over16) send({ over16: true }) }}>
        <Icon name="shield" size={28} />
        <h2 id="age-gate-title">Before anything else</h2>
        <p className="meta-dim">VOIDAJ is for people aged {MIN_AGE} and over.</p>
        <label className="check-row age-tick">
          <input type="checkbox" checked={over16} onChange={(e) => setOver16(e.target.checked)} autoFocus />
          <span>I confirm I’m {MIN_AGE} or older</span>
        </label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy || !over16}>{busy ? 'One moment…' : 'Continue'}</button>
        <button type="button" className="link-btn" onClick={logout}>Sign out</button>
      </form>
    </Overlay>
  )
}
