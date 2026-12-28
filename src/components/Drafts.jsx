// Saving a post for later, or giving it a time to go up (server/drafts.js).
// The buttons sit in Home's post box and in a community's; the list is
// /drafts. Both boxes open one again from ?draft=<id>.
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

const pad = (n) => String(n).padStart(2, '0')
// What a date and time box wants: the member's own clock, no seconds.
export const forInput = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const whenText = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const nextHour = () => { const d = new Date(Date.now() + 3600_000); d.setMinutes(0, 0, 0); return d.getTime() < Date.now() + 600_000 ? d.getTime() + 3600_000 : d.getTime() }

export function PickTime({ start, label = 'Schedule', onPick, onCancel, busy }) {
  const [at, setAt] = useState(() => forInput(start || nextHour()))
  const time = new Date(at).getTime()
  const ok = Number.isFinite(time) && time > Date.now() + 60_000
  return (
    <div className="later-time">
      <label className="field"><span>When should it go up?</span>
        <input className="job-input" type="datetime-local" value={at} min={forInput(Date.now())} onChange={(e) => setAt(e.target.value)} />
      </label>
      <p className="meta-dim">{ok || !at ? 'Your own time. It can go up a little after the time you pick.' : 'Pick a time that hasn’t passed yet.'}</p>
      <div className="later-row">
        <button type="button" className="btn ghost small" onClick={onCancel}>Back</button>
        <button type="button" className="btn primary small" disabled={!ok || busy} onClick={() => onPick(time)}>{busy ? 'Saving…' : label}</button>
      </div>
    </div>
  )
}

// Opens the draft named in the address, once, and says which one it is.
export function useDraft(onLoad) {
  const [params, setParams] = useSearchParams()
  const id = params.get('draft')
  const [draft, setDraft] = useState(null)
  const [problem, setProblem] = useState('')
  const load = useRef(onLoad); load.current = onLoad
  useEffect(() => {
    if (!id) return
    let on = true
    setProblem('')
    api.getDraft(id).then((d) => { if (on) { setDraft(d); load.current(d) } }).catch((e) => on && setProblem(e.message))
    return () => { on = false }
  }, [id])
  const done = () => { setDraft(null); setProblem(''); if (id) setParams((p) => { p.delete('draft'); return p }, { replace: true }) }
  return { draft: id ? draft : null, problem: id ? problem : '', done }
}

// Posts what's in the box: a new post, or the draft that was opened.
export async function sendPost(payload, draft) {
  if (!draft) return api.createPost(payload)
  await api.saveDraft(payload, draft.id)
  return api.postDraft(draft.id)
}

export function SaveForLater({ payload, ready, draft, busy, onSaved, problem, show = true, onPicking }) {
  const { user } = useApp()
  const gives = user?.planGives ?? {}
  const [picking, setPicking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { setPicking(false); setError('') }, [draft?.id])
  // While a time is being picked, the box's own Post button is off: it would
  // post straight away.
  useEffect(() => { onPicking?.(picking && show) }, [picking, show]) // eslint-disable-line
  if (!gives.drafts && !gives.scheduled && !draft && !problem) return null
  const save = async (publishAt) => {
    if (saving) return
    setSaving(true); setError('')
    try {
      await api.saveDraft({ ...payload(), ...(publishAt ? { publishAt } : {}) }, draft?.id)
      setPicking(false)
      setSaved(publishAt ? `Scheduled for ${whenText(publishAt)}.` : 'Saved to your drafts.')
      clearTimeout(timer.current); timer.current = setTimeout(() => setSaved(''), 8000)
      onSaved()
    } catch (e) { setError(e.message) }
    setSaving(false)
  }
  return (
    <div className="later">
      {draft?.publishAt && <p className="meta-dim"><Icon name="clock" size={13} /> Set to go up {whenText(draft.publishAt)}.</p>}
      {draft?.problem && <p className="auth-error">{draft.problem}</p>}
      {(error || problem) && <p className="auth-error" role="alert">{error || problem}</p>}
      {!show ? null : picking ? <PickTime start={draft?.publishAt} busy={saving} onCancel={() => setPicking(false)} onPick={save} /> : (
        <div className="later-row">
          {(gives.drafts || draft) && <button type="button" className="link-btn" disabled={!ready || busy || saving} onClick={() => save()}><Icon name="bookmark" size={13} /> {draft ? 'Save changes' : 'Save draft'}</button>}
          {gives.scheduled && <button type="button" className="link-btn" disabled={!ready || busy || saving} onClick={() => setPicking(true)}><Icon name="clock" size={13} /> {draft?.publishAt ? 'Change time' : 'Schedule'}</button>}
          {!ready && <Link to="/drafts" className="link-btn">Your drafts</Link>}
        </div>
      )}
      <p className="later-saved" role="status">{saved && <>{saved} <Link to="/drafts">See it</Link></>}</p>
    </div>
  )
}

const AUDIENCE = { public: 'Everyone', city: 'Your city', followers: 'Followers', community: 'Community' }

export function DraftsList() {
  const { user } = useApp()
  const [got, setGot] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [timing, setTiming] = useState('')
  const [posted, setPosted] = useState(null)
  const load = () => api.listDrafts().then(setGot).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  const run = async (id, fn) => {
    setBusy(id); setError('')
    try { await fn() } catch (e) { setError(e.message) }
    await load(); setBusy('')
  }
  if (!got) return error ? <p className="auth-error" role="alert">{error}</p> : <p className="meta-dim">Loading…</p>
  const scheduled = got.drafts.filter((d) => d.publishAt)
  const drafts = got.drafts.filter((d) => !d.publishAt)
  const gives = user?.planGives ?? {}
  const row = (d) => {
    // A community's post box has no title and can hold a poll; Home's is the
    // other way round. Each draft opens in the one that fits it.
    const to = d.audience === 'community' && !d.title ? `/community/${d.communityId}?draft=${d.id}` : `/home?draft=${d.id}`
    const words = d.title || d.body.trim().slice(0, 140) || d.poll.find(Boolean) || (d.media.length ? 'Photos or video, no words yet' : 'Draft')
    return (
      <li key={d.id} className="card draft-row">
        <Link to={to} className="draft-words">{words}</Link>
        <span className="meta-dim">
          {d.publishAt ? <><Icon name="clock" size={12} /> {whenText(d.publishAt)}</> : <>Saved {whenText(d.updatedAt)}</>}
          {' · '}{d.communityName || AUDIENCE[d.audience]}
          {d.media.length > 0 && ` · ${d.media.length} ${d.media.length === 1 ? 'attachment' : 'attachments'}`}
          {d.poll.some(Boolean) && ' · Poll'}
        </span>
        {d.problem && <p className="auth-error">{d.problem}</p>}
        {timing === d.id ? (
          <PickTime start={d.publishAt} label={d.publishAt ? 'Change time' : 'Schedule'} busy={busy === d.id} onCancel={() => setTiming('')}
            onPick={(publishAt) => run(d.id, async () => { await api.timeDraft(d.id, publishAt); setTiming('') })} />
        ) : (
          <div className="later-row">
            <Link to={to} className="btn ghost small">Edit</Link>
            <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => run(d.id, async () => setPosted(await api.postDraft(d.id)))}>Post now</button>
            {gives.scheduled && <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => setTiming(d.id)}>{d.publishAt ? 'Change time' : 'Schedule'}</button>}
            {d.publishAt && <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => run(d.id, () => api.timeDraft(d.id, null))}>Don’t schedule</button>}
            <button type="button" className="btn ghost small danger" disabled={!!busy}
              onClick={async () => { if (await askConfirm({ title: 'Delete this draft?', body: 'It can’t be brought back.', confirm: 'Delete', danger: true })) run(d.id, () => api.deleteDraft(d.id)) }}>Delete</button>
          </div>
        )}
      </li>
    )
  }
  return (
    <div className="drafts">
      {error && <p className="auth-error" role="alert">{error}</p>}
      {posted && <p role="status">Posted. <Link to={`/post/${posted.id}`}>See your post</Link></p>}
      {!gives.drafts && !gives.scheduled && (
        <p className="meta-dim">Saving drafts and scheduling posts come with a paid plan. <Link to="/settings/plan">See plans</Link>{got.drafts.length > 0 && '. What you saved before is still here, and anything scheduled still goes up.'}</p>
      )}
      <h2>Scheduled</h2>
      {scheduled.length ? <ul>{scheduled.map(row)}</ul> : <p className="meta-dim">Nothing is waiting to go up.</p>}
      <h2>Drafts</h2>
      {drafts.length ? <ul>{drafts.map(row)}</ul> : <p className="meta-dim">No drafts. Start a post and choose Save draft.</p>}
    </div>
  )
}
