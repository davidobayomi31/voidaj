// ID verification: a short liveness video (Nuel, Dec 20; it replaced ID
// photos), checked by a person on the VOIDAJ team (server/id-checks.js). Used in
// Settings → Verification and the Quick Jobs "Get verified" window.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { useApp } from '../state.jsx'
import { Icon } from './Icons.jsx'

// Nuel, Dec 20: personal documents could become a serious issue, so the ID
// photo upload is paused. Instead the member records a few seconds of their
// face turning up, down, left and right, and a person on the team reviews it.
const STEPS = [
  { say: 'Look straight at the camera', icon: 'user' },
  { say: 'Look up', icon: 'arrow-up' },
  { say: 'Look down', icon: 'arrow-down' },
  { say: 'Turn to your left', icon: 'arrow-left' },
  { say: 'Turn to your right', icon: 'arrow' },
]
const STEP_MS = 1500

const dataUrlOf = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result))
  r.onerror = () => reject(new Error('Couldn’t read the video.'))
  r.readAsDataURL(blob)
})

function LivenessRecorder({ value, onChange }) {
  const video = useRef(null)
  const stream = useRef(null)
  const [phase, setPhase] = useState(value ? 'done' : 'idle') // idle | live | recording | done
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState('')

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null }
  useEffect(() => stop, [])

  const open = async () => {
    setError('')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 640 } }, audio: false })
      setPhase('live')
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => {}) } })
    } catch {
      setError('We couldn’t open your camera. Allow camera access for voidaj.com and try again.')
    }
  }

  const record = () => {
    if (!stream.current || typeof MediaRecorder === 'undefined') { setError('This browser can’t record video. Try Chrome or Safari on your phone.'); return }
    const type = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported?.(t)) || ''
    const rec = new MediaRecorder(stream.current, type ? { mimeType: type, videoBitsPerSecond: 600000 } : undefined)
    const parts = []
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data)
    rec.onstop = async () => {
      const blob = new Blob(parts, { type: (rec.mimeType || 'video/webm').split(';')[0] })
      stop()
      setPreview(URL.createObjectURL(blob))
      try { onChange(await dataUrlOf(blob)); setPhase('done') } catch (e) { setError(e.message); setPhase('idle') }
    }
    setStep(0); setPhase('recording'); rec.start()
    STEPS.forEach((_, i) => setTimeout(() => setStep(i), i * STEP_MS))
    setTimeout(() => rec.state !== 'inactive' && rec.stop(), STEPS.length * STEP_MS)
  }

  const redo = () => { setPreview(''); onChange(''); setPhase('idle') }

  return (
    <div className="idv-live">
      {phase === 'idle' && (
        <button type="button" className="idv-drop" onClick={open}>
          <span><Icon name="camera" size={22} /><b>Start the liveness check</b><em>About 8 seconds. Follow the arrows on screen.</em></span>
        </button>
      )}
      {(phase === 'live' || phase === 'recording') && (
        <div className="idv-cam">
          <video ref={video} muted playsInline />
          <div className="idv-cam-prompt" aria-live="assertive">
            {phase === 'recording'
              ? <><Icon name={STEPS[step].icon} size={22} /> {STEPS[step].say}</>
              : 'Put your face in the frame, in good light.'}
          </div>
          {phase === 'live' && <button type="button" className="btn primary small" onClick={record}>Record</button>}
        </div>
      )}
      {phase === 'done' && (
        <div className="idv-cam done">
          {preview ? <video src={preview} controls playsInline /> : <p className="meta-dim">Video recorded.</p>}
          <button type="button" className="btn ghost small" onClick={redo}>Record again</button>
        </div>
      )}
      {error && <p className="auth-error">{error}</p>}
    </div>
  )
}

const when = (ts) => (ts ? new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '')

export function IdVerify({ onDone }) {
  const { user, refreshMe } = useApp()
  const [state, setState] = useState(null)
  const [form, setForm] = useState({ docType: 'liveness', legalName: '', video: '', consent: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(false)

  useEffect(() => { api.myVerification().then(setState).catch((e) => setError(e.message)) }, [])

  if (user?.features?.idVerification === false && !user?.idVerified) {
    // Nuel, Dec 6: "I wanna change my account to Nigeria how do I go about it?"
    return <p className="meta-dim">ID verification isn’t available in your country yet. Wrong country? Change it in <Link to="/settings/preferences">Settings → Preferences → Location</Link>.</p>
  }
  if (user?.idVerified || state?.verified) {
    return <p className="settings-ok"><Icon name="badge-check" size={16} /> You’re ID checked. The VOIDAJ team confirmed you’re a real person.</p>
  }
  if (!state) return <p className="meta-dim">{error || 'Loading…'}</p>

  const check = state.check
  if (check?.status === 'pending') {
    return (
      <div className="idv-status">
        <Icon name="clock" size={18} />
        <p><b>Your {check.docLabel} is being checked.</b><br />
          <span className="meta-dim">Sent {when(check.submittedAt)}. Someone on the VOIDAJ team looks at it, usually within a day or two. Your ID checked badge appears as soon as it’s approved.{check.reference ? ` Reference: ${check.reference}.` : ''}</span></p>
      </div>
    )
  }
  if ((check?.status === 'rejected' || check?.status === 'expired') && !retry) {
    return (
      <div className="idv-status bad">
        <Icon name="info" size={18} />
        <p><b>{check.status === 'expired' ? 'Your check timed out.' : 'We couldn’t approve that check.'}</b><br />
          <span className="meta-dim">“{check.reason}”</span></p>
        <button className="btn primary small" onClick={() => setRetry(true)}>Try again</button>
      </div>
    )
  }

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? (v.target.type === 'checkbox' ? v.target.checked : v.target.value) : v }))
  const ready = form.legalName.trim().length >= 3 && form.video && form.consent

  const submit = async (e) => {
    e.preventDefault()
    if (busy || !ready) return
    setBusy(true); setError('')
    try {
      const c = await api.sendVerification(form)
      setState((s) => ({ ...s, check: c })); setRetry(false)
      await refreshMe?.()
      onDone?.(c)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <form className="idv-form" onSubmit={submit}>
      <p className="meta-dim">
        Record a few seconds of your face while you look up, down, left and right. A person on the
        VOIDAJ team watches it to check you’re a real person. It’s deleted as soon as it’s decided,
        and nobody else ever sees it. We don’t ask for ID documents.
      </p>
      <label className="field">
        <span><Icon name="user" size={14} /> Your full name</span>
        <input value={form.legalName} onChange={set('legalName')} autoComplete="name" maxLength={100} />
      </label>
      <LivenessRecorder value={form.video} onChange={set('video')} />
      <label className="admin-check">
        <input type="checkbox" checked={form.consent} onChange={set('consent')} />
        <span>I agree to the VOIDAJ team watching this video to check I’m a real person. It’s deleted once it’s decided.</span>
      </label>
      {error && <p className="auth-error"><Icon name="x" size={14} /> {error}</p>}
      <button className="btn primary small" disabled={busy || !ready}>{busy ? 'Sending…' : 'Send for checking'}</button>
    </form>
  )
}
