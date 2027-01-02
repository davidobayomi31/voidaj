// Sign in / create account. Real accounts replace the old fake profile.
import { useEffect, useState } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { Icon } from '../components/Icons.jsx'
import { VoidajMark, VJ_PATH } from '../components/VoidajMark.jsx'
import { AuthShowcase } from '../components/AuthShowcase.jsx'
import * as api from '../api.js'
import { MIN_AGE, savedRef, saveRef, saveBirthDate, clearSignUpCarryOver } from '../age.js'
import { COUNTRIES, guessCountry, flagOf } from '../countries.js'

// Brand marks for the two sign-in buttons (each company's own logo, as
// their button guidelines ask).
const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
)
const AppleLogo = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M16.37 12.6c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.48.83-.72 0-1.82-.81-3-.79-1.54.02-2.97.9-3.76 2.28-1.6 2.78-.41 6.9 1.15 9.16.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.4-.92-2.42-3.66zM14.1 5.86c.63-.77 1.06-1.83.94-2.9-.91.04-2.02.61-2.67 1.37-.58.67-1.1 1.76-.96 2.8 1.02.08 2.06-.52 2.7-1.27z" />
  </svg>
)

// "Continue with Google / Apple". Each goes to the server, which hands the
// browser to Google or Apple and brings it back signed in. A provider whose
// keys aren't set yet shows its button greyed out.
// Google refuses sign-in inside the Instagram and Facebook apps' built-in
// browsers ("disallowed_useragent"), so a link opened from there failed at
// Google with no explanation.
// The button this browser signed in with last time gets a small "Last used"
// tag (David, Jan 2), so nobody makes a second account by picking another.
export const lastSignIn = (cookies = typeof document !== 'undefined' ? document.cookie : '') => /(?:^|;\s*)voidaj_last_signin=(email|google|apple)/.exec(cookies)?.[1] || ''
const LastUsed = ({ id }) => (lastSignIn() === id ? <span className="auth-last">Last used</span> : null)

export const inAppBrowser = (ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') => /Instagram|FBAN|FBAV|FB_IAB|Messenger/i.test(ua)

function SocialSignIn({ locked, onGo }) {
  const [on, setOn] = useState(null)
  useEffect(() => { api.authProviders().then(setOn).catch(() => setOn({ google: false, apple: false })) }, [])
  return (
    <div className="auth-social">
      {inAppBrowser() && on?.google && (
        <p className="meta-dim auth-inapp" role="note">Google sign-in doesn’t work inside this app’s browser. Tap ⋯ and choose “Open in browser”, or use your email below.</p>
      )}
      {[['google', 'Google', <GoogleG key="g" />], ['apple', 'Apple', <AppleLogo key="a" />]].map(([id, label, logo]) => (
        on?.[id]
          ? (locked
            ? <button key={id} type="button" className={`btn auth-social-btn ${id}`} disabled title={`Tick “I’m ${MIN_AGE} or older” first`}>{logo} Continue with {label}<LastUsed id={id} /></button>
            : <a key={id} href={`/api/auth/${id}/start`} onClick={onGo} className={`btn auth-social-btn ${id}`}>{logo} Continue with {label}<LastUsed id={id} /></a>)
          : <button key={id} type="button" className={`btn auth-social-btn ${id}`} disabled title={on ? `Sign in with ${label} isn’t set up yet` : undefined}>
              {logo} Continue with {label}{on && <em>Not set up yet</em>}
            </button>
      ))}
    </div>
  )
}

// The new password typed a second time (Nuel, Dec 26). Both have to be the
// same, capitals included, so a slip doesn't lock someone out.
const NO_MATCH = 'The two passwords aren’t the same. Capital and small letters count too.'
function ConfirmPassword({ value, onChange, password }) {
  // Only say so once they've typed as much as the first one.
  const wrong = value.length > 0 && value.length >= password.length && value !== password
  return (
    <label className="field">
      <span><Icon name="lock" size={14} /> Confirm your password</span>
      <input type="password" value={value} onChange={onChange} placeholder="Type it again" autoComplete="new-password" aria-invalid={wrong || undefined} />
      {wrong && <em className="auth-mismatch" role="status">{NO_MATCH}</em>}
    </label>
  )
}

// A suspended person can't sign in to write to us, so they can do it here.
function Appeal({ who }) {
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState('')
  const [email, setEmail] = useState(who.includes('@') ? who : '')
  const [state, setState] = useState('')
  const send = async () => {
    setState('sending')
    try { await api.sendSupport({ kind: 'appeal', body: `Reply to: ${email.trim()}\n\n${body.trim()}` }); setState('sent') } catch (e) { setState(e.message) }
  }
  if (state === 'sent') return <p className="auth-note" role="status">Sent. A person on the team will read it and reply by email.</p>
  if (!open) return <button type="button" className="btn ghost full" onClick={() => setOpen(true)}>Ask us to look again</button>
  return (
    <div className="auth-form">
      <label className="field"><span>Email to reply to</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="field"><span>Why should we look again?</span><textarea rows={4} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      {state && state !== 'sending' && <div className="auth-error">{state}</div>}
      <button type="button" className="btn ghost full" disabled={state === 'sending' || !email.includes('@') || body.trim().length < 5} onClick={send}>{state === 'sending' ? 'Sending…' : 'Send'}</button>
    </div>
  )
}

export default function Auth() {
  const { login, register, refreshMe } = useApp()
  const navigate = useNavigate()
  // ?mode=login opens on sign-in (the "Log in" link on the welcome card).
  const [params] = useSearchParams()
  const [mode, setMode] = useState(['login', 'forgot'].includes(params.get('mode')) ? 'login' : 'register')
  // `website` is a trap: it's hidden from people, so only bots fill it in.
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '', over16: false, country: guessCountry(), website: '' })
  // An invite link (/auth?ref=…) is remembered until the account is made.
  useEffect(() => { if (params.get('ref')) saveRef(params.get('ref')) }, [params])
  const ageOk = form.over16 === true
  const locked = mode === 'register' && !ageOk
  // A failed Google / Apple sign-in comes back as ?error=…
  const [error, setErrorText] = useState(params.get('error') || '')
  // Which problem it was, for the button that gets them past it.
  const [errorCode, setErrorCode] = useState('')
  const setError = (text) => { setErrorText(text); setErrorCode('') }
  const [busy, setBusy] = useState(false)
  // Two steps in the same card, so the page stays short (David, Nov 19):
  // 'choose' has the date of birth, Google, Apple and "Continue with email";
  // 'email' has the form. The date of birth is asked first because everything
  // else waits on it.
  // ?mode=forgot opens on the password reset (the footer's Account Recovery).
  const [step, setStep] = useState(params.get('mode') === 'forgot' ? 'forgot' : 'choose')
  // 'code' step: the sign-up is waiting for the 6-digit code that was emailed.
  const [code, setCode] = useState('')
  const [codeNote, setCodeNote] = useState('')

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    // Real names help people trust each other here, so ask for both.
    if (mode === 'register' && form.name.trim().split(/\s+/).filter(Boolean).length < 2) {
      setError('Put your first and last name in the Full name box, with a space between them, like “Ada Obi”.')
      return
    }
    if (mode === 'register' && form.password.length < 6) { setError('Use a password of at least 6 characters.'); return }
    if (mode === 'register' && form.password !== form.confirm) { setError(NO_MATCH); return }
    setError(''); setBusy(true)
    try {
      const user = mode === 'register'
        || step === 'code' // finishing a sign-up from the sign-in screen
        ? await register({ ...form, confirm: undefined, ref: savedRef(), ...(step === 'code' ? { code } : {}) })
        : await login({ email: form.email, password: form.password })
      if (user?.needsCode) {
        // Nothing is made yet: the account waits for the emailed code.
        setCodeNote(user.devCode ? `Email isn’t set up here, so your code is ${user.devCode}.` : '')
        setCode(''); setStep('code'); setBusy(false)
        return
      }
      clearSignUpCarryOver() // the date of birth and referrer have done their job
      navigate(user.onboarded ? '/home' : '/welcome')
    } catch (err) {
      setError(err.message)
      setErrorCode(err.code || '')
      // They closed the page before typing their sign-up code. Send a new one
      // and go straight to that step instead of leaving them at "sign in".
      if (err.code === 'unfinished_signup') {
        if (form.password.length < 6) setError('You haven’t finished creating this account. Type a password of at least 6 characters to finish it.')
        else { setCode(''); setCodeNote(''); setStep('code'); await resendCode() }
      }
    }
    setBusy(false)
  }

  const resendCode = async () => {
    setError(''); setBusy(true)
    try {
      const r = await api.resendSignupCode(form.email)
      setCodeNote(r.devCode ? `Email isn’t set up here, so your code is ${r.devCode}.` : 'We sent you a new code.')
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  const switchTo = (m) => { setMode(m); setError(''); setStep('choose') }

  // Forgot password (Nuel, Dec 3): an emailed code, then a new password.
  const [resetSent, setResetSent] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [newConfirm, setNewConfirm] = useState('')
  const sendReset = async (e) => {
    e?.preventDefault()
    setError(''); setBusy(true)
    try {
      const r = await api.forgotPassword(form.email)
      setResetSent(true); setCode(''); setNewPassword(''); setNewConfirm('')
      setCodeNote(r.devCode ? `Email isn’t set up here, so your code is ${r.devCode}.` : `If ${form.email} has a VOIDAJ account, a 6-digit code is on its way. Check spam too.`)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }
  const openForgot = () => { setError(''); setResetSent(false); setMode('login'); setStep('forgot') }
  const doReset = async (e) => {
    e.preventDefault()
    if (newPassword !== newConfirm) { setError(NO_MATCH); return }
    setError(''); setBusy(true)
    try {
      await api.resetPassword(form.email, code, newPassword)
      const u = await refreshMe()
      navigate(u?.onboarded ? '/home' : '/welcome')
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <div className="auth-screen">
      {/* The VJ mark, huge and faint, drifting behind the card. */}
      <svg className="auth-bg-mark" viewBox="230 410 794 462" aria-hidden="true">
        <defs>
          <linearGradient id="vj-auth-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3B82F6" /><stop offset="1" stopColor="#8B5CF6" />
          </linearGradient>
        </defs>
        <path d={VJ_PATH} />
      </svg>
      <span className="auth-orb one" aria-hidden="true" />
      <span className="auth-orb two" aria-hidden="true" />

      <div className="auth-split">
      <AuthShowcase />
      <div className="auth-card">
        <Link to="/" className="auth-logo" aria-label="VOIDAJ home">
          <svg className="auth-logo-mark" viewBox="230 410 794 462" aria-hidden="true"><path d={VJ_PATH} /></svg>
          <VoidajMark size={15} light />
        </Link>

        <div className="auth-mode-switch" role="tablist">
          <button role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'on' : ''} onClick={() => switchTo('register')}>Create account</button>
          <button role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => switchTo('login')}>Sign in</button>
        </div>

        <h1>{mode === 'register' ? <>Step into <span className="grad-text">VOIDAJ</span></> : <>Welcome back</>}</h1>
        <div className="auth-tagline"><span>Connect.</span><span>Discover.</span><span>Grow.</span></div>

        {mode === 'register' && step === 'choose' && (
          <label className="check-row auth-age auth-age-tick">
            <input type="checkbox" checked={form.over16} onChange={(e) => setForm((f) => ({ ...f, over16: e.target.checked }))} />
            <span>I confirm I’m {MIN_AGE} or older</span>
          </label>
        )}
        {step === 'forgot' ? (
          <form onSubmit={resetSent ? doReset : sendReset} className="auth-form">
            <button type="button" className="auth-back link-btn" onClick={() => { setError(''); setResetSent(false); setStep('email') }}>
              <Icon name="back" size={14} /> Back to sign in
            </button>
            <h2 className="auth-sub">Reset your password</h2>
            {!resetSent ? (
              <>
                <p className="auth-note">Enter your email or username and we’ll send a code to your email.</p>
                <label className="field">
                  <span><Icon name="mail" size={14} /> Email or username</span>
                  <input type="text" inputMode="email" autoCapitalize="none" spellCheck={false} value={form.email} onChange={set('email')} placeholder="you@example.com or @username" autoComplete="username" autoFocus required />
                </label>
                {error && <div className="auth-error"><Icon name="shield" size={14} /> {error}</div>}
                <button className="btn primary large full" disabled={busy || !form.email}>{busy ? 'One moment…' : 'Send me a code'}<Icon name="arrow" size={16} /></button>
              </>
            ) : (
              <>
                {codeNote && <p className="auth-note"><Icon name="mail" size={14} /> <span>{codeNote}</span></p>}
                <label className="field">
                  <span><Icon name="lock" size={14} /> Code from the email</span>
                  <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" autoFocus />
                </label>
                <label className="field">
                  <span><Icon name="lock" size={14} /> New password</span>
                  <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" />
                </label>
                <ConfirmPassword value={newConfirm} onChange={(e) => setNewConfirm(e.target.value)} password={newPassword} />
                {error && <div className="auth-error"><Icon name="shield" size={14} /> {error}</div>}
                <button className="btn primary large full" disabled={busy || code.length !== 6 || newPassword.length < 6 || !newConfirm}>{busy ? 'One moment…' : 'Set new password and sign in'}<Icon name="arrow" size={16} /></button>
                <button type="button" className="link-btn" onClick={sendReset} disabled={busy}>Send a new code</button>
              </>
            )}
          </form>
        ) : step === 'code' ? (
          <form onSubmit={submit} className="auth-form">
            <button type="button" className="auth-back link-btn" onClick={() => { setError(''); setStep('email') }}>
              <Icon name="back" size={14} /> {mode === 'register' ? 'Change email' : 'Back to sign in'}
            </button>
            <p className="auth-note"><Icon name="mail" size={14} /> <span>We sent a 6-digit code to <b>{form.email}</b>. Your account is made when you enter it.</span></p>
            <label className="field">
              <span><Icon name="lock" size={14} /> Confirmation code</span>
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" autoFocus />
            </label>
            {codeNote && <p className="auth-note"><span>{codeNote}</span></p>}
            {error && <div className="auth-error"><Icon name="shield" size={14} /> {error}</div>}
            <button className="btn primary large full" disabled={busy || code.length !== 6}>{busy ? 'One moment…' : 'Confirm and create account'}<Icon name="arrow" size={16} /></button>
            <button type="button" className="link-btn" onClick={resendCode} disabled={busy}>Send a new code</button>
          </form>
        ) : step === 'choose' ? (
          <>
            <SocialSignIn locked={locked} onGo={() => { if (mode === 'register') { saveBirthDate('over16'); try { localStorage.setItem('voidaj_country', form.country) } catch { /* private mode */ } } }} />
            <div className="auth-or"><span>or</span></div>
            <button type="button" className="btn auth-social-btn email" disabled={locked} title={locked ? `Tick “I’m ${MIN_AGE} or older” first` : undefined}
              onClick={() => { setError(''); setStep('email') }}>
              <Icon name="mail" size={17} /> Continue with email<LastUsed id="email" />
            </button>
            {/* Nuel, Dec 23: "it doesn't show on the sign in page if someone
                forgot their password". It was only on the next screen. */}
            {mode === 'login' && <button type="button" className="link-btn auth-forgot auth-forgot-first" onClick={openForgot}>Forgot password?</button>}
            {error && <div className="auth-error"><Icon name="shield" size={14} /> {error}</div>}
          </>
        ) : (
          <form onSubmit={submit} className="auth-form">
            <button type="button" className="auth-back link-btn" onClick={() => { setError(''); setStep('choose') }}>
              <Icon name="back" size={14} /> Other ways to {mode === 'register' ? 'join' : 'sign in'}
            </button>
            {mode === 'register' && (
              <label className="field">
                <span><Icon name="user" size={14} /> Full name (first and last)</span>
                <input value={form.name} onChange={set('name')} placeholder="First and last name" autoComplete="name" autoFocus />
              </label>
            )}
            {mode === 'register' && (
              <label className="field">
                <span><Icon name="globe" size={14} /> Country</span>
                <select value={form.country} onChange={set('country')} autoComplete="country">
                  {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{flagOf(c.code)} {c.name}</option>)}
                </select>
              </label>
            )}
            {mode === 'register' && (
              <label className="auth-trap" aria-hidden="true">Website<input tabIndex={-1} value={form.website} onChange={set('website')} autoComplete="off" /></label>
            )}
            <label className="field">
              <span><Icon name="mail" size={14} /> {mode === 'login' ? 'Email or username' : 'Email'}</span>
              {mode === 'login'
                ? <input type="text" inputMode="email" autoCapitalize="none" spellCheck={false} value={form.email} onChange={set('email')} placeholder="you@example.com or @username" autoComplete="username" autoFocus />
                : <input type="email" value={form.email} onChange={set('email')} placeholder="you@example.com" autoComplete="email" />}
            </label>
            <label className="field">
              <span><Icon name="lock" size={14} /> {mode === 'register' ? 'New password' : 'Password'}</span>
              <input type="password" value={form.password} onChange={set('password')} placeholder="At least 6 characters" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
            </label>
            {mode === 'register' && <ConfirmPassword value={form.confirm} onChange={set('confirm')} password={form.password} />}
            {mode === 'login' && (
              <button type="button" className="link-btn auth-forgot" onClick={openForgot}>Forgot password?</button>
            )}

            {error && <div className="auth-error"><Icon name="shield" size={14} /> {error}</div>}
            {errorCode === 'have_account' && <button type="button" className="btn ghost full" onClick={() => { setMode('login'); setError('') }}>Sign in with this email</button>}
            {errorCode === 'suspended' && <Appeal who={form.email} />}
            {errorCode === 'use_social' && <button type="button" className="btn ghost full" onClick={() => { setError(''); setStep('choose') }}>Show the Google and Apple buttons</button>}

            <button className="btn primary large full" disabled={busy || locked}>
              {busy ? 'One moment…' : mode === 'register' ? 'I Agree and Create Account' : 'Sign in'}
              <Icon name="arrow" size={16} />
            </button>
            {/* Nuel's Terms, "User Acceptance" (Nov 28). */}
            {mode === 'register' && (
              <p className="auth-accept">
                By selecting “I Agree and Create Account,” you confirm you have read and agree to the VOIDAJ{' '}
                <Link to="/terms">Terms and Conditions</Link> and <Link to="/terms#charter">Community Guidelines</Link>, and have been given access to the{' '}
                <Link to="/privacy">Privacy Policy</Link>. Separate consent may be asked for optional features.
              </p>
            )}
          </form>
        )}

        <div className="auth-switch">
          {mode === 'register' ? (
            <>Already have an account? <button className="link-btn" onClick={() => switchTo('login')}>Sign in</button></>
          ) : (
            <>New here? <button className="link-btn" onClick={() => switchTo('register')}>Create an account</button></>
          )}
        </div>
        <Link to="/" className="auth-explore meta-dim">← Keep exploring without an account</Link>
        <Link to="/report" state={{ from: '/auth' }} className="auth-explore meta-dim">Something not working? Tell us</Link>
      </div>
      </div>
    </div>
  )
}
