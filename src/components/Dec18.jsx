// ── Dec 18 screens (server/dec18.js) ─────────────────────────────────
// Admin: two-step code, Tickets, Verification queue, Policies, Limits.
// Members: Report a problem (with photo or voice), Request verification,
// notices from VOIDAJ, and archived posts (Keep Active).
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { MediaButtons, MediaTray, MediaView } from './Media.jsx'
import { useApp } from '../state.jsx'

const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

// ── Admin: the emailed code before the dashboard opens ──
export function TwoStepGate({ children }) {
  const [state, setState] = useState(null) // { on, passed }
  const [sent, setSent] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.twoStepStatus().then(setState).catch(() => setState({ on: false, passed: true })) }, [])
  // Any admin call answered "two_step" (the cookie ran out) brings this back.
  useEffect(() => {
    const on = () => setState((s) => (s ? { ...s, passed: false } : s))
    window.addEventListener('voidaj:two-step', on)
    return () => window.removeEventListener('voidaj:two-step', on)
  }, [])
  if (!state) return <p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p>
  if (!state.on || state.passed) return children
  const send = async () => {
    setBusy(true); setError('')
    try { setSent(await api.twoStepSend()) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  const verify = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try { await api.twoStepVerify(code); window.location.reload() } catch (x) { setError(x.message); setBusy(false) }
  }
  return (
    <div className="page"><div className="card two-step">
      <Icon name="shield" size={28} />
      <h2>Confirm it’s you</h2>
      <p className="meta-dim">The admin dashboard needs a 6-digit code from your email the first time on each device. After that this device is remembered.</p>
      {!sent ? (
        <button type="button" className="btn primary" onClick={send} disabled={busy}>{busy ? 'Sending…' : 'Email me a code'}</button>
      ) : (
        <form onSubmit={verify} className="two-step-form">
          <span className="meta-dim">Sent to {sent.to}.</span>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" aria-label="Code" autoFocus />
          <button className="btn primary" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Open the dashboard'}</button>
          <button type="button" className="link-btn" onClick={send} disabled={busy}>Send a new code</button>
        </form>
      )}
      {error && <p className="auth-error">{error}</p>}
    </div></div>
  )
}

// ── Admin: tickets (Report a problem) ──
export function AdminTickets() {
  const [status, setStatus] = useState('open')
  const [data, setData] = useState(null)
  const [replies, setReplies] = useState({})
  const [error, setError] = useState('')
  const load = () => api.adminTickets(status).then(setData).catch((e) => setError(e.message))
  useEffect(() => { setData(null); load() }, [status]) // eslint-disable-line react-hooks/exhaustive-deps
  const mark = async (t, next) => {
    try { await api.updateTicket(t.id, next, replies[t.id] || t.reply); load() } catch (e) { setError(e.message) }
  }
  return (
    <div className="stack">
      <div className="seg" role="tablist">
        <button type="button" role="tab" aria-selected={status === 'open'} className={status === 'open' ? 'on' : ''} onClick={() => setStatus('open')}>Open{data?.open ? ` (${data.open})` : ''}</button>
        <button type="button" role="tab" aria-selected={status === 'fixed'} className={status === 'fixed' ? 'on' : ''} onClick={() => setStatus('fixed')}>Fixed</button>
      </div>
      {error && <p className="auth-error">{error}</p>}
      {!data ? <p className="meta-dim">Loading…</p> : !data.tickets.length ? <p className="meta-dim">{status === 'open' ? 'No open reports. Nice.' : 'Nothing marked fixed yet.'}</p> : data.tickets.map((t) => (
        <div key={t.id} className="card admin-dispute">
          <b>{TICKET_KIND[t.kind] || 'Question'} · {t.user ? <Link to={`/profile/${t.user.id}`}>{t.user.name}</Link> : 'Signed out'} <span className="meta-dim">{when(t.createdAt)}</span></b>
          <p style={{ whiteSpace: 'pre-wrap' }}>{t.body}</p>
          {t.media.length > 0 && <MediaView media={t.media} />}
          {t.page && <em className="meta-dim">From: {t.page}</em>}
          <textarea rows={2} value={replies[t.id] ?? t.reply} onChange={(e) => setReplies((r) => ({ ...r, [t.id]: e.target.value }))} placeholder="A short note for them (optional): what was fixed" />
          <span className="composer-foot">
            {t.status === 'open'
              ? <button type="button" className="btn primary small" onClick={() => mark(t, 'fixed')}><Icon name="check" size={13} /> Mark fixed and tell them</button>
              : <button type="button" className="btn ghost small" onClick={() => mark(t, 'open')}>Reopen</button>}
          </span>
        </div>
      ))}
    </div>
  )
}

// ── Admin: verification requests ──
const TYPE_LABEL = { account: 'Account', business: 'Business', pro: 'Verified Pro', community: 'Community', event: 'Event' }
export function AdminVerification() {
  const [list, setList] = useState(null)
  const [notes, setNotes] = useState({})
  const [error, setError] = useState('')
  const load = () => api.adminVerification().then(setList).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  const decide = async (r, d) => {
    setError('')
    try { await api.decideVerificationRequest(r.id, d, notes[r.id] || ''); load() } catch (e) { setError(e.message) }
  }
  if (!list) return <p className="meta-dim">Loading…</p>
  const open = list.filter((r) => r.status === 'pending' || r.status === 'more')
  const done = list.filter((r) => !open.includes(r))
  return (
    <div className="stack">
      {error && <p className="auth-error">{error}</p>}
      <p className="meta-dim">{open.length ? `${open.length} waiting.` : 'Nothing waiting.'} No ID is required. Licensed trades attach a document, which is deleted once you decide.</p>
      {open.map((r) => (
        <div key={r.id} className="card admin-idcheck">
          <div className="admin-idcheck-head">
            <b>{TYPE_LABEL[r.type]}{r.profession ? ` · ${r.profession}` : ''} · <Link to={r.profileUrl}>{r.user?.name}</Link></b>
            <span className="meta-dim">sent {when(r.createdAt)}{r.status === 'more' ? ' · asked for more' : ''}{r.targetId ? ` · ${r.type} ${r.targetId}` : ''}</span>
          </div>
          <p style={{ whiteSpace: 'pre-wrap' }}>{r.why}</p>
          {r.links.length > 0 && <ul className="vr-links">{r.links.map((l) => <li key={l}><a href={l} target="_blank" rel="noreferrer noopener">{l}</a></li>)}</ul>}
          {r.document && <a className="btn ghost small" href={r.document} target="_blank" rel="noreferrer"><Icon name="file-text" size={13} /> Open the document</a>}
          {r.targetId && <Link className="btn ghost small" to={r.type === 'community' ? `/community/${r.targetId}` : `/event/${r.targetId}`}>Open the {r.type}</Link>}
          <input className="job-input" value={notes[r.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} placeholder="Reason if declining, or what you need" maxLength={500} />
          <span className="composer-foot">
            <button type="button" className="btn ghost small" disabled={!notes[r.id]} onClick={() => decide(r, 'more')}>Ask for more</button>
            <button type="button" className="btn ghost small danger" disabled={!notes[r.id]} onClick={() => decide(r, 'decline')}>Decline</button>
            <button type="button" className="btn primary small" onClick={() => decide(r, 'approve')}><Icon name="check" size={13} /> Approve</button>
          </span>
        </div>
      ))}
      {done.length > 0 && <h3 className="admin-sub">History</h3>}
      {done.map((r) => (
        <div key={r.id} className="card admin-dispute">
          <b>{TYPE_LABEL[r.type]}{r.profession ? ` · ${r.profession}` : ''} · {r.user?.name} <span className={r.status === 'approved' ? 'verified-tag' : 'meta-dim'}>{r.status}</span></b>
          <em className="meta-dim">{when(r.decidedAt)}{r.note ? ` · “${r.note}”` : ''}</em>
        </div>
      ))}
    </div>
  )
}

// ── Founder Dashboard: Policies and Limits ──
export function AdminPolicies({ founder }) {
  const [list, setList] = useState(null)
  const [edit, setEdit] = useState(null)
  const [error, setError] = useState('')
  const load = () => api.policies().then(setList).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  const save = async (e) => {
    e.preventDefault(); setError('')
    try { await api.savePolicy(edit.id, edit.title, edit.body); setEdit(null); load() } catch (x) { setError(x.message) }
  }
  if (!list) return <p className="meta-dim">Loading…</p>
  return (
    <div className="stack">
      <p className="meta-dim">Every measure VOIDAJ takes, written down in one place. {founder ? 'Founders can change them; each change gets a new version and goes in the audit log.' : 'Only founders can change them.'}</p>
      {error && <p className="auth-error">{error}</p>}
      {list.map((p) => (
        <div key={p.id} className="card admin-dispute">
          {edit?.id === p.id ? (
            <form onSubmit={save} className="stack">
              <input className="job-input" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
              <textarea rows={8} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
              <span className="composer-foot"><button type="button" className="btn ghost small" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary small">Save</button></span>
            </form>
          ) : (
            <>
              <b>{p.title} <span className="meta-dim">{p.version ? `v${p.version} · ${when(p.updatedAt)}` : 'default text'}</span></b>
              <p style={{ whiteSpace: 'pre-wrap' }}>{p.body}</p>
              {founder && <span className="composer-foot"><button type="button" className="btn ghost small" onClick={() => setEdit(p)}><Icon name="edit" size={13} /> Edit</button></span>}
            </>
          )}
        </div>
      ))}
      {founder && !edit && <button type="button" className="btn ghost small" onClick={() => { const p = { id: `policy-${Date.now().toString(36)}`, title: 'New policy', body: '', version: 0 }; setList((l) => [...l, p]); setEdit(p) }}><Icon name="plus" size={13} /> Add a policy</button>}
    </div>
  )
}
const TICKET_KIND = { problem: 'Problem', idea: 'Idea', question: 'Question', payment: 'Payment or refund', data: 'Personal data', appeal: 'Appeal' }
export function AdminLimits() {
  const [list, setList] = useState(null)
  useEffect(() => { api.adminLimits().then(setList).catch(() => setList([])) }, [])
  if (!list) return <p className="meta-dim">Loading…</p>
  return (
    <div className="card">
      <p className="meta-dim">The numbers the site enforces today. Changing one is a code change; tell David.</p>
      <table className="admin-table"><tbody>{list.map((l) => <tr key={l.name}><th style={{ textAlign: 'left' }}>{l.name}</th><td>{l.value}</td></tr>)}</tbody></table>
    </div>
  )
}

// ── Members: Report a problem, with photos or a voice note ──
export function ReportProblem({ start = 'problem', page = '' }) {
  const [form, setForm] = useState({ kind: start, body: '' })
  const [media, setMedia] = useState([])
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const [mine, setMine] = useState([])
  const [replyTo, setReplyTo] = useState('')
  const { user } = useApp()
  useEffect(() => { if (user) api.myTickets().then(setMine).catch(() => {}) }, [user, done])
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(''); setDone('')
    try {
      // Signed out there's no account to answer, so the address goes with it.
      const body = !user && replyTo.trim() ? `Reply to: ${replyTo.trim()}\n\n${form.body}` : form.body
      await api.sendSupport({ ...form, body, media, page })
      setForm({ kind: 'problem', body: '' }); setMedia([])
      setDone(`Sent. Thank you: the team reads every report${user ? ', and you’ll get a notification when it’s fixed.' : '.'}`)
    } catch (x) { setError(x.message) }
    setBusy(false)
  }
  return (
    <>
      <form className="settings-form" onSubmit={submit}>
        <label className="settings-field"><span className="settings-label">What kind of thing is it?</span>
          <select className="job-select" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            <option value="problem">Something isn’t working</option>
            <option value="question">I have a question</option>
            <option value="idea">I have an idea</option>
            <option value="payment">A payment or a refund</option>
            <option value="data">My personal data or privacy</option>
            <option value="appeal">I disagree with a decision about my account or a post</option>
          </select>
        </label>
        <label className="settings-field"><span className="settings-label">Details</span>
          <textarea rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder={user ? 'What happened, and what did you expect? You can add a screenshot or a voice note instead.' : 'What happened, and what did you expect?'} />
        </label>
        {!user && (
          <label className="settings-field"><span className="settings-label">Your email, if you want an answer</span>
            <input type="email" className="job-input" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="you@example.com" autoComplete="email" />
          </label>
        )}
        {user && <MediaTray media={media} setMedia={setMedia} />}
        <div className="settings-actions">
          {user && <MediaButtons media={media} setMedia={setMedia} max={3} allowVideo={false} />}
          <button className="btn primary small" disabled={busy || (form.body.trim().length < 5 && !media.length)}>{busy ? 'Sending…' : 'Send'}</button>
        </div>
        {done && <p className="settings-note ok">{done}</p>}
        {error && <p className="auth-error">{error}</p>}
      </form>
      {mine.length > 0 && (
        <div className="tickets-mine">
          <h4>Your reports</h4>
          <ul className="fd-rows">{mine.map((t) => <li key={t.id}><span className={t.status === 'fixed' ? 'verified-tag' : 'meta-dim'}>{t.status === 'fixed' ? 'Fixed' : 'Open'}</span><span>{t.body.slice(0, 90)}</span>{t.reply && <em className="meta-dim">“{t.reply}”</em>}</li>)}</ul>
        </div>
      )}
    </>
  )
}

// ── Members: ask to be verified (no ID needed) ──
const LICENSED = /electric|medic|doctor|nurse|pharm|law|legal|driv|gas|engineer|architect|account/i
export function VerificationRequest() {
  const [data, setData] = useState(null)
  const [form, setForm] = useState({ type: 'account', profession: '', why: '', links: '', targetId: '' })
  const [doc, setDoc] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const load = () => api.myVerificationRequests().then(setData).catch(() => setData({ requests: [], verified: [] }))
  useEffect(() => { load() }, [])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const needsDoc = form.type === 'pro' && LICENSED.test(form.profession)
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(''); setDone('')
    try {
      const [document] = doc.length ? await (await import('../upload.js')).prepareMedia(doc, 'verification') : []
      await api.requestVerification({ ...form, links: form.links.split(/\s+/).filter(Boolean), document: document?.src || '' })
      setForm({ type: 'account', profession: '', why: '', links: '', targetId: '' }); setDoc([])
      setDone('Sent. We’ll email you and send a notification when it’s decided.'); load()
    } catch (x) { setError(x.message) }
    setBusy(false)
  }
  return (
    <>
      {data?.verified?.length > 0 && <p className="settings-note ok"><Icon name="badge-check" size={14} /> Verified: {data.verified.map((k) => (String(k).startsWith('pro:') ? `Verified Pro (${k.slice(4)})` : k)).join(', ')}</p>}
      <form className="settings-form" onSubmit={submit}>
        <label className="settings-field"><span className="settings-label">What should we verify?</span>
          <select className="job-select" value={form.type} onChange={set('type')}>
            <option value="account">My account: I’m a known person, creator or public figure</option>
            <option value="business">My business</option>
            <option value="pro">Verified Pro: my trade or profession, for jobs</option>
            <option value="community">A community I run</option>
            <option value="event">An event I’m hosting</option>
          </select>
        </label>
        {form.type === 'pro' && <label className="settings-field"><span className="settings-label">Trade or profession</span><input value={form.profession} onChange={set('profession')} placeholder="e.g. Electrician, Hair stylist, Tutor" maxLength={80} /></label>}
        {(form.type === 'community' || form.type === 'event') && <label className="settings-field"><span className="settings-label">{form.type === 'community' ? 'Community' : 'Event'} link or ID</span><input value={form.targetId} onChange={(e) => setForm((f) => ({ ...f, targetId: e.target.value.trim().split('/').pop() }))} placeholder={`Paste the ${form.type}’s link`} /></label>}
        <label className="settings-field"><span className="settings-label">Why should it be verified?</span><textarea rows={3} value={form.why} onChange={set('why')} placeholder="A couple of sentences: who you are, what you do, how long you’ve done it." maxLength={1000} /></label>
        <label className="settings-field"><span className="settings-label">Public links (optional)</span><input value={form.links} onChange={set('links')} placeholder="Instagram, website, LinkedIn… separated by spaces" /></label>
        {form.type === 'pro' && (
          <div className="settings-field">
            <span>{needsDoc ? 'Licence or certificate (required for this trade)' : 'Certificate or proof of work (optional)'}</span>
            <MediaTray media={doc} setMedia={setDoc} />
            {!doc.length && <MediaButtons media={doc} setMedia={setDoc} max={1} allowVideo={false} allowVoice={false} />}
            <em className="meta-dim">Only the VOIDAJ team sees it, and it’s deleted once we decide.</em>
          </div>
        )}
        <div className="settings-actions"><button className="btn primary small" disabled={busy || form.why.trim().length < 20 || (needsDoc && !doc.length)}>{busy ? 'Sending…' : 'Send request'}</button></div>
        {done && <p className="settings-note ok">{done}</p>}
        {error && <p className="auth-error">{error}</p>}
      </form>
      {data?.requests?.length > 0 && (
        <ul className="fd-rows">{data.requests.map((r) => <li key={r.id}><b>{TYPE_LABEL[r.type]}{r.profession ? ` · ${r.profession}` : ''}</b><span className={r.status === 'approved' ? 'verified-tag' : 'meta-dim'}>{{ pending: 'Waiting', more: 'We need more', approved: 'Approved', declined: 'Not approved' }[r.status]}</span>{r.note && <em className="meta-dim">“{r.note}”</em>}</li>)}</ul>
      )}
    </>
  )
}

// ── Members: messages from VOIDAJ ──
export function NoticesList() {
  const [list, setList] = useState(null)
  useEffect(() => { api.notices().then((n) => { setList(n); if (n.some((x) => !x.read)) api.readNotices().catch(() => {}) }).catch(() => setList([])) }, [])
  if (!list?.length) return null
  return (
    <section className="card notices">
      <h3><Icon name="bell" size={15} /> From VOIDAJ</h3>
      <ul className="fd-rows">{list.map((n) => (
        <li key={n.id} className={`${n.read ? '' : 'unread'}${n.link ? ' notice-link' : ''}`}>
          <b>{n.link ? <Link to={n.link}>{n.title}</Link> : n.title}</b>
          {n.body && <span style={{ whiteSpace: 'pre-wrap' }}>{n.body}</span>}
          <em className="meta-dim">{when(n.at)}</em>
        </li>
      ))}</ul>
    </section>
  )
}

// ── Members: archived posts (Keep Active) ──
export function ArchivedPosts() {
  const [list, setList] = useState(null)
  const load = () => api.myArchive().then(setList).catch(() => setList([]))
  useEffect(() => { load() }, [])
  if (!list) return <p className="meta-dim">Loading…</p>
  if (!list.length) return <p className="meta-dim">Nothing here. Public posts move here after 90 days; posts in communities never do.</p>
  return (
    <ul className="fd-rows">{list.map((p) => (
      <li key={p.id}><b>{p.title || p.body.slice(0, 60) || 'Post'}</b><em className="meta-dim">Left the feed {new Date(p.endedAt).toLocaleDateString('en-GB')}</em>
        <button type="button" className="btn ghost small" onClick={() => api.restorePost(p.id).then(load)}>Bring back for 90 days</button></li>
    ))}</ul>
  )
}
