// Looking after your own account, in Settings: pause it, delete it (with time
// to change your mind), get deleted things back, and see any warnings or
// limits on it (server/account-care.js, server/enforcement.js).
import { useEffect, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'
import { toast } from './Toast.jsx'
import { SiteNote } from './Notes.jsx'

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
// What someone sees when signing in brought their account back.
export const BACK = { paused: 'Welcome back. Your account is visible again.', deleting: 'Welcome back. Your account won’t be deleted.' }

// A password, or a typed word for accounts made with Google or Apple.
function Prove({ word, label, danger, onGo, onCancel }) {
  const { user } = useApp()
  const typed = user?.hasPassword === false
  const [value, setValue] = useState('')
  const [state, setState] = useState({ busy: false, error: '' })
  const go = async (e) => {
    e.preventDefault(); setState({ busy: true, error: '' })
    try { await onGo(typed ? { confirm: value } : { password: value }) } catch (x) { setState({ busy: false, error: x.message }) }
  }
  return (
    <form className="settings-form" onSubmit={go}>
      <label className="settings-field">
        <span className="settings-label">{typed ? `Type ${word} to confirm` : 'Enter your password to confirm'}</span>
        <input type={typed ? 'text' : 'password'} value={value} onChange={(e) => setValue(e.target.value)} required autoComplete={typed ? 'off' : 'current-password'} autoFocus />
      </label>
      <div className="settings-actions">
        <button className={`btn ${danger ? 'danger' : 'primary'} small`} disabled={state.busy || (typed ? value !== word : !value)}>{state.busy ? 'One moment…' : label}</button>
        <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>
      </div>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    </form>
  )
}

export function PauseAccount() {
  const { setUser } = useApp()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const pause = async (proof) => {
    await api.pauseAccount(proof)
    navigate('/', { replace: true }); setUser(null)
    toast('Your account is paused. Sign in whenever you want it back.')
  }
  return (
    <>
      <ul className="settings-consequences">
        <li>Your profile, posts, takes, open jobs and business pages are hidden from everyone. Nothing is deleted.</li>
        <li>Communities you run and events you host stay up, and a plan you’ve paid for keeps running.</li>
        <li>Sign in and it all comes back.</li>
      </ul>
      {open ? <Prove word="PAUSE" label="Pause my account" onGo={pause} onCancel={() => setOpen(false)} />
        : <button type="button" className="btn ghost small" onClick={() => setOpen(true)}><Icon name="eye" size={14} /> Pause my account</button>}
    </>
  )
}

export function DeleteAccount() {
  const { setUser } = useApp()
  const navigate = useNavigate()
  const [days, setDays] = useState(30)
  const [how, setHow] = useState('')
  useEffect(() => { api.myDeleted().then((d) => setDays(d.days.account)).catch(() => {}) }, [])
  const later = async (proof) => {
    const { until } = await api.deleteAccountLater(proof)
    navigate('/', { replace: true }); setUser(null)
    toast(`Your account will be deleted on ${day(until)}. Sign in before then to keep it.`)
  }
  const now = async (proof) => {
    await api.deleteAccount(proof.password)
    navigate('/', { replace: true }); setUser(null)
    toast('Your account has been deleted.')
  }
  return (
    <>
      <p className="meta-dim">Your account is hidden straight away and deleted after {plural(days, 'day')}. Sign in before then and you keep everything.</p>
      <ul className="settings-consequences">
        <li>Then your profile, connections, private messages, business pages and sign-in are removed for good.</li>
        <li>Your posts are hidden. Your takes stay in their threads, credited to “Former member”.</li>
        <li>Jobs you posted are closed. Communities you own pass to their most senior remaining member.</li>
        <li>Deleting is free, and doesn’t refund a plan, advert or promotion.</li>
      </ul>
      <SiteNote place="account.delete" />
      {how === 'later' ? <Prove word="DELETE" danger label="Delete my account" onGo={later} onCancel={() => setHow('')} />
        : how === 'now' ? <><p><b>This can’t be undone.</b> Everything goes now, with no time to change your mind.</p><Prove word="DELETE" danger label="Permanently delete" onGo={now} onCancel={() => setHow('')} /></>
          : (
            <div className="settings-actions">
              <button type="button" className="btn danger small" onClick={() => setHow('later')}><Icon name="trash" size={14} /> Delete my account</button>
              <button type="button" className="link-btn" onClick={() => setHow('now')}>Delete it right now instead</button>
            </div>
          )}
    </>
  )
}

export const KIND = { post: 'Post', take: 'Take', community: 'Community', business: 'Business page', profile: 'Extra profile', account: 'Account' }
export function RecentlyDeleted() {
  const { refreshMe, refreshCommunities } = useApp()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const load = () => api.myDeleted().then(setData).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  if (!data) return <p className="meta-dim">{error || 'Loading…'}</p>
  const act = async (i, fn, said) => {
    setBusy(i.id); setError('')
    try {
      await fn(i.id); toast(said)
      if (i.kind === 'community') await Promise.all([refreshCommunities(), refreshMe()])
      await load()
    } catch (e) { setError(e.message) }
    setBusy('')
  }
  const clear = async (i) => {
    if (await askConfirm({ title: 'Delete it for good?', body: `“${i.title}” can’t be brought back after this.`, confirm: 'Delete for good', danger: true })) act(i, api.clearDeleted, 'Deleted for good.')
  }
  return (
    <>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {data.items.length ? (
        <ul className="care-rows">{data.items.map((i) => (
          <li key={i.id}>
            <span className="care-row-text"><b>{i.title || KIND[i.kind]}</b><em>{KIND[i.kind]} · {plural(Math.max(1, Math.ceil((i.until - Date.now()) / 86400000)), 'day')} left</em></span>
            <button type="button" className="btn ghost small" disabled={busy === i.id} onClick={() => act(i, api.restoreDeleted, `${KIND[i.kind]} restored.`)}>Restore</button>
            <button type="button" className="link-btn danger" disabled={busy === i.id} onClick={() => clear(i)} aria-label={`Delete “${i.title}” for good`}>Delete for good</button>
          </li>
        ))}</ul>
      ) : <p className="meta-dim">Nothing here.</p>}
      <p className="meta-dim settings-foot">Posts and takes wait {plural(data.days.post, 'day')}, communities {data.days.community}, business pages {data.days.business} and extra profiles {data.days.profile}. Then they’re gone for good.</p>
    </>
  )
}

const TITLE = { warning: 'Warning', block: 'Limited', suspension: 'Suspended' }
const when = (i) => (i.state === 'warning' ? day(i.at) : i.state === 'lifted' ? `${day(i.at)} · lifted ${day(i.liftedAt)}` : i.state === 'ended' ? `${day(i.at)} to ${day(i.until)} · over` : `Since ${day(i.at)} · ${i.until ? `until ${day(i.until)}` : 'until the team lifts it'}`)
function AskAgain({ item }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [state, setState] = useState('')
  if (state === 'sent') return <p className="settings-note ok" role="status"><Icon name="check" size={13} /> Sent. Someone on the team will read it and reply.</p>
  if (!open) return <button type="button" className="btn ghost small" onClick={() => setOpen(true)}>Ask us to look again</button>
  const send = async (e) => {
    e.preventDefault(); setState('sending')
    try { await api.sendSupport({ kind: 'appeal', body: `About: ${TITLE[item.kind]}, ${day(item.at)} (${item.id}). Reason given: ${item.reason}\n\n${text.trim()}` }); setState('sent') } catch (x) { setState(x.message) }
  }
  return (
    <form className="settings-form" onSubmit={send}>
      <label className="settings-field"><span className="settings-label">Why should we look again?</span><textarea rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} autoFocus /></label>
      <div className="settings-actions"><button className="btn primary small" disabled={state === 'sending' || text.trim().length < 5}>{state === 'sending' ? 'Sending…' : 'Send'}</button><button type="button" className="btn ghost small" onClick={() => setOpen(false)}>Cancel</button></div>
      {state && state !== 'sending' && <p className="auth-error" role="alert">{state}</p>}
    </form>
  )
}
export function Standing() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.myStanding().then(setItems).catch((e) => setError(e.message)) }, [])
  if (!items) return <p className="meta-dim">{error || 'Loading…'}</p>
  const active = items.filter((i) => i.state === 'active')
  return (
    <>
      <section className={`card settings-block standing ${active.length ? 'limited' : 'good'}`}>
        <Icon name={active.length ? 'shield' : 'badge-check'} size={26} />
        <div><strong>{active.length ? 'Part of your account is limited' : 'Your account is in good standing'}</strong>
          <span className="meta-dim">{active.length ? 'What’s limited, why and for how long is below.' : 'Nothing is limited.'}</span></div>
      </section>
      {items.map((i) => (
        <section key={i.id} className={`card settings-block standing-item ${i.state}`}>
          <div className="settings-block-head"><strong>{TITLE[i.kind]}</strong><span className="meta-dim">{when(i)}</span></div>
          {i.features.length > 0 && <ul className="standing-what" aria-label="What’s limited">{i.features.map((f) => <li key={f.id}>{f.label}</li>)}</ul>}
          <p><b>Reason:</b> {i.reason}</p>
          {(i.state === 'active' || i.state === 'warning') && <AskAgain item={i} />}
        </section>
      ))}
      <p className="meta-dim settings-foot">A person on the team makes every one of these decisions, never a report on its own. What’s allowed is in the <Link to="/terms#charter">Community Guidelines</Link>.</p>
    </>
  )
}
