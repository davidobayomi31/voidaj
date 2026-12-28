// Notices where they matter (server/site-notes.js), and the founder's side.
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { NOTE_KINDS, NOTE_PLACES, NOTES } from '../notePlaces.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

// Asked for once a visit. If it can't be reached, the usual ones show: a
// warning about money is better than nothing.
let asked = null, known = null
const subs = new Set()
const load = () => { asked ??= api.siteNotes().catch(() => ({ notes: NOTES.map((n) => ({ title: '', version: 1, ...n })), agreed: [] })).then((d) => { known = d; subs.forEach((f) => f(d)) }) }
export const forgetNotes = () => { asked = null; known = null; load() }
export function useNotes(place) {
  const [d, setD] = useState(known)
  useEffect(() => { subs.add(setD); load(); return () => { subs.delete(setD) } }, [])
  const notes = (d?.notes || []).filter((n) => n.place === place)
  return { notes, agreed: d?.agreed || [], blocked: notes.some((n) => n.kind === 'agree' && !d.agreed.includes(`${n.id}:${n.version}`)) }
}
const ICON = Object.fromEntries(NOTE_KINDS.map(([id, , icon]) => [id, icon]))

export function SiteNote({ place, className = '' }) {
  const { notes, agreed } = useNotes(place)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState('') // ticked at once, unticked if it can't be saved
  const agree = async (n) => {
    setError(''); setSaving(n.id)
    try { await api.agreeNote(n.id, n.version); known = { ...known, agreed: [...known.agreed, `${n.id}:${n.version}`] }; subs.forEach((f) => f(known)) } catch (e) { setError(e.message); if (e.code === 'note_changed') forgetNotes() }
    setSaving('')
  }
  if (!notes.length) return null
  return notes.map((n) => {
    const done = agreed.includes(`${n.id}:${n.version}`)
    return (
      <div key={n.id} className={`site-note ${n.kind} ${className}`} role="note">
        <Icon name={ICON[n.kind]} size={14} />
        <div>{n.title && <b>{n.title}</b>}<p>{n.body}</p>
          {n.kind === 'agree' && <label className="check-row"><input type="checkbox" checked={done || saving === n.id} disabled={done || saving === n.id} onChange={() => agree(n)} /><span>{done ? 'You agreed to this' : 'I’ve read this and agree'}</span></label>}
          {error && n.kind === 'agree' && <p className="auth-error" role="alert">{error}</p>}</div>
      </div>
    )
  })
}

const BLANK = { place: 'home', kind: 'info', title: '', body: '' }
const placeOf = (id) => NOTE_PLACES.find((p) => p.id === id)
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export function AdminNotes() {
  const [d, setD] = useState(null)
  const [edit, setEdit] = useState(null)
  const [people, setPeople] = useState(null)
  const [msg, setMsg] = useState({ ok: '', error: '', busy: false })
  useEffect(() => { api.adminNotes().then(setD).catch((e) => setMsg({ error: e.message })) }, [])
  if (!d) return <p className="meta-dim">{msg.error || 'Loading…'}</p>
  const run = async (fn, ok) => { setMsg({ busy: true }); try { setD(await fn()); setMsg({ ok }); setEdit(null); forgetNotes() } catch (e) { setMsg({ error: e.message }) } }
  const locked = !d.founder || msg.busy
  const form = edit && (
    <form className="settings-form note-form" onSubmit={(e) => { e.preventDefault(); run(() => (edit.id ? api.editNote(edit.id, edit) : api.addNote(edit)), 'Saved. It shows straight away.') }}>
      {(!edit.id || edit.own) && <label className="settings-field"><span className="settings-label">Where it shows</span><select className="job-select" value={edit.place} onChange={(e) => setEdit({ ...edit, place: e.target.value, kind: edit.kind === 'agree' && !placeOf(e.target.value).buy ? 'warning' : edit.kind })}>{NOTE_PLACES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>}
      <label className="settings-field"><span className="settings-label">Kind</span><select className="job-select" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>{NOTE_KINDS.filter(([k]) => k !== 'agree' || placeOf(edit.place).buy).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {edit.kind === 'agree' && <p className="fd-note">People tick a box before they can pay. Changing the words asks everyone again.</p>}
      <label className="settings-field"><span className="settings-label">Title (optional)</span><input value={edit.title} maxLength={80} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
      <label className="settings-field"><span className="settings-label">Notice</span><textarea rows={3} value={edit.body} maxLength={400} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></label>
      <div className="settings-actions"><button className="btn primary small" disabled={locked || !edit.body.trim()}>Save</button><button type="button" className="btn ghost small" onClick={() => setEdit(null)}>Cancel</button></div>
    </form>
  )
  return (
    <div className="fd-grid">
      <section className="card adm-panel fd-panel wide">
        <h2><Icon name="info" size={16} /> Notices</h2>
        <p className="fd-note">Short lines shown where they matter. They never pop up over the page.</p>
        {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
        {!edit && d.founder && <button type="button" className="btn primary small" onClick={() => setEdit(BLANK)}><Icon name="plus" size={14} /> New notice</button>}
        {edit && !edit.id && form}
        <ul className="note-list">{d.notes.map((n) => (
          <li key={n.id} className={n.active ? '' : 'off'}>
            <div className="note-row"><span><b>{placeOf(n.place).label}</b><i className="plan-state">{NOTE_KINDS.find(([k]) => k === n.kind)[1]}</i>{!n.active && <i className="plan-state off">Off</i>}</span>
              <label className="settings-toggle"><input type="checkbox" role="switch" aria-label={`Show: ${n.body.slice(0, 60)}`} checked={n.active} disabled={locked} onChange={() => run(() => api.editNote(n.id, { active: !n.active }), n.active ? 'Switched off.' : 'Switched on.')} /><span className="switch" aria-hidden="true" /></label></div>
            {edit?.id === n.id ? form : <>{n.title && <b>{n.title}</b>}<p>{n.body}</p>
              <div className="settings-actions">
                {d.founder && <button type="button" className="btn ghost small" onClick={() => { setMsg({}); setEdit(n) }}>Edit</button>}
                {n.own && d.founder && <button type="button" className="link-btn danger" onClick={async () => { if (await askConfirm({ title: 'Delete this notice?', body: 'It stops showing straight away. The record of who agreed to it stays.', confirm: 'Delete', danger: true })) run(() => api.deleteNote(n.id), 'Deleted.') }}>Delete</button>}
                {n.agreed > 0 && <button type="button" className="link-btn" onClick={() => (people?.id === n.id ? setPeople(null) : api.noteAgreed(n.id).then((x) => setPeople({ id: n.id, list: x.people })).catch((e) => setMsg({ error: e.message })))}>{n.agreed} agreed</button>}
              </div></>}
            {people?.id === n.id && <ul className="note-people">{people.list.map((p) => <li key={`${p.user.id}-${p.version}`}><span>{p.user.name}</span><em>{day(p.at)}, wording {p.version}</em></li>)}</ul>}
          </li>
        ))}</ul>
        {!d.founder && <p className="fd-note">Only founders can change these.</p>}
      </section>
    </div>
  )
}
