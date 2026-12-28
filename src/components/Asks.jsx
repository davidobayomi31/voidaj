// A question or two on the page they're about, answers in Settings, and the
// founder's editor (server/asks.js).
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { useApp } from '../state.jsx'
import { ASK_PLACES } from '../askKinds.js'
import { ALL_INTERESTS, interestList } from '../interests.js'
import { tipOpen } from './PageTip.jsx'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

let choices = null
export function useInterests() {
  const [x, setX] = useState(choices)
  useEffect(() => { if (!choices) api.interestChoices().then((d) => { choices = d; setX(d) }).catch(() => {}) }, [])
  return x || { added: [], hidden: [] }
}

function Options({ ask, picked, onPick, busy }) {
  const flip = (id) => onPick(ask.many ? (picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]) : [id])
  return <div className="settings-tags" role="group" aria-label={ask.words}>{ask.options.map((o) => <button key={o.id} type="button" disabled={busy} className={`settings-tag ${picked.includes(o.id) ? 'on' : ''}`} aria-pressed={picked.includes(o.id)} onClick={() => flip(o.id)}>{picked.includes(o.id) && <Icon name="check" size={12} />} {o.label}</button>)}</div>
}

// One at a time in the same card, so it never pushes the page far down.
export function AskHere({ place }) {
  const { user, setUser } = useApp()
  const [asks, setAsks] = useState([])
  const [picked, setPicked] = useState([])
  const [state, setState] = useState({ busy: false, error: '' })
  const [tip, setTip] = useState(() => tipOpen(place))
  useEffect(() => { const f = () => setTip(tipOpen(place)); window.addEventListener('voidaj:tip', f); return () => window.removeEventListener('voidaj:tip', f) }, [place])
  useEffect(() => {
    if (!user?.id || tip) return
    let on = true
    api.asksHere(place).then((d) => { if (on) setAsks(d.asks) }).catch(() => {})
    return () => { on = false }
  }, [user?.id, place, tip])
  const ask = asks[0]
  if (!ask || tip) return null
  const save = async (list) => {
    setState({ busy: true, error: '' })
    try { const { interests } = await api.answerAsk(ask.id, list); setUser((u) => u && { ...u, interests }); setPicked([]); setAsks((a) => a.slice(1)); setState({ busy: false, error: '' }) } catch (e) { setState({ busy: false, error: e.message }) }
  }
  return (
    <section className="card ask-here" aria-label="A quick question">
      <h3>{ask.words}</h3>
      <Options ask={ask} picked={picked} onPick={setPicked} busy={state.busy} />
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      <div className="ask-foot"><button type="button" className="btn primary small" disabled={state.busy || !picked.length} onClick={() => save(picked)}>Save</button><button type="button" className="btn ghost small" disabled={state.busy} onClick={() => save([])}>Skip</button><span className="meta-dim">Helps us suggest things. Only you see your answer.</span></div>
    </section>
  )
}

export function MyAsks() {
  const { setUser } = useApp()
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.myAsks().then((d) => setList(d.answers)).catch(() => setList([])) }, [])
  if (!list?.length) return <p className="meta-dim">Nothing yet. Questions show up now and then on the pages they’re about.</p>
  const change = async (a, picked) => {
    setError('')
    try { const { interests } = await api.answerAsk(a.id, picked); setUser((u) => u && { ...u, interests }); setList((l) => l.map((x) => (x.id === a.id ? { ...x, picked } : x))) } catch (e) { setError(e.message) }
  }
  return <>{list.map((a) => <div key={a.id} className="ask-mine"><b>{a.words}</b><Options ask={a} picked={a.picked} onPick={(p) => change(a, p)} /></div>)}{error && <p className="auth-error" role="alert">{error}</p>}</>
}

const BLANK = { place: 'home', words: '', many: true, after: 0, every: 0, active: true, options: [{ label: '', tags: [] }, { label: '', tags: [] }] }
const when = (a) => [a.after ? `${a.after} ${a.after === 1 ? 'day' : 'days'} after joining` : 'The first time they open it', a.every ? `again every ${a.every} days` : 'once'].join(', ')
export function AdminAsks() {
  const [d, setD] = useState(null)
  const [edit, setEdit] = useState(null)
  const [name, setName] = useState('')
  const [msg, setMsg] = useState({ ok: '', error: '', busy: false })
  useEffect(() => { api.adminAsks().then(setD).catch((e) => setMsg({ error: e.message })) }, [])
  if (!d) return <p className="meta-dim">{msg.error || 'Loading…'}</p>
  const run = async (fn, ok) => { setMsg({ busy: true }); try { const x = await fn(); setD(x); choices = x.interests; setMsg({ ok }); setEdit(null); return true } catch (e) { setMsg({ error: e.message }); return false } }
  const locked = !d.founder || msg.busy
  const tags = interestList(d.interests)
  const labels = Object.fromEntries([...Object.entries(ALL_INTERESTS), ...d.interests.added.map((a) => [a.id, a.label])])
  const option = (i, patch) => setEdit({ ...edit, options: edit.options.map((o, n) => (n === i ? { ...o, ...patch } : o)) })
  const form = edit && (
    <form className="settings-form note-form" onSubmit={(e) => { e.preventDefault(); run(() => (edit.id ? api.editAsk(edit.id, edit) : api.addAsk(edit)), 'Saved.') }}>
      <label className="settings-field"><span className="settings-label">Question</span><input value={edit.words} maxLength={120} onChange={(e) => setEdit({ ...edit, words: e.target.value })} /></label>
      <label className="settings-field"><span className="settings-label">Asked on</span><select className="job-select" value={edit.place} onChange={(e) => setEdit({ ...edit, place: e.target.value })}>{ASK_PLACES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></label>
      <div className="ask-opts">{edit.options.map((o, i) => (
        <div key={i}><input aria-label={`Answer ${i + 1}`} placeholder={`Answer ${i + 1}`} value={o.label} maxLength={40} onChange={(e) => option(i, { label: e.target.value })} />
          <select className="job-select" aria-label={`Interest added by answer ${i + 1}`} value="" onChange={(e) => e.target.value && option(i, { tags: [...new Set([...(o.tags || []), e.target.value])].slice(0, 5) })}><option value="">Add an interest</option>{tags.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
          {edit.options.length > 2 && <button type="button" className="icon-btn" aria-label={`Remove answer ${i + 1}`} onClick={() => setEdit({ ...edit, options: edit.options.filter((_, n) => n !== i) })}><Icon name="x" size={14} /></button>}
          {o.tags?.length > 0 && <span className="ask-tags">{o.tags.map((t) => <button key={t} type="button" className="settings-tag on" aria-label={`Take off ${labels[t] || t}`} onClick={() => option(i, { tags: o.tags.filter((x) => x !== t) })}>{labels[t] || t} <Icon name="x" size={11} /></button>)}</span>}</div>
      ))}</div>
      {edit.options.length < 12 && <button type="button" className="btn ghost small ask-more" onClick={() => setEdit({ ...edit, options: [...edit.options, { label: '', tags: [] }] })}><Icon name="plus" size={13} /> Another answer</button>}
      <label className="check-row"><input type="checkbox" checked={edit.many} onChange={(e) => setEdit({ ...edit, many: e.target.checked })} /><span>People can pick more than one</span></label>
      <div className="settings-row">
        <label className="settings-field"><span className="settings-label">Days after joining (0: the first time they open it)</span><input type="number" min="0" max="365" value={edit.after} onChange={(e) => setEdit({ ...edit, after: e.target.value })} /></label>
        <label className="settings-field"><span className="settings-label">Ask again after days (0: never)</span><input type="number" min="0" max="365" value={edit.every} onChange={(e) => setEdit({ ...edit, every: e.target.value })} /></label>
      </div>
      <p className="fd-note">Don’t ask about health conditions, religion, politics or money troubles. Nobody should have to share those to use VOIDAJ.</p>
      <div className="settings-actions"><button className="btn primary small" disabled={locked}>Save</button><button type="button" className="btn ghost small" onClick={() => setEdit(null)}>Cancel</button></div>
    </form>
  )
  const setInterests = (next, ok) => run(() => api.saveInterests({ ...d.interests, ...next }), ok)
  return (
    <div className="fd-grid">
      <section className="card adm-panel fd-panel wide">
        <h2><Icon name="chat" size={16} /> Questions</h2>
        <p className="fd-note">Two at most each time, with Skip. You see totals, never who said what.</p>
        {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
        {!edit && d.founder && <button type="button" className="btn primary small" onClick={() => setEdit(BLANK)}><Icon name="plus" size={14} /> New question</button>}
        {edit && !edit.id && form}
        <ul className="note-list">{d.asks.map((a) => (
          <li key={a.id} className={a.active ? '' : 'off'}>
            <div className="note-row"><span><b>{a.words}</b><i className="plan-state">{ASK_PLACES.find(([p]) => p === a.place)?.[1]}</i>{!a.active && <i className="plan-state off">Off</i>}</span>
              <label className="settings-toggle"><input type="checkbox" role="switch" aria-label={`Ask: ${a.words}`} checked={a.active} disabled={locked} onChange={() => run(() => api.editAsk(a.id, { active: !a.active }), a.active ? 'Switched off.' : 'Switched on.')} /><span className="switch" aria-hidden="true" /></label></div>
            {edit?.id === a.id ? form : <>
              <p className="meta-dim">{when(a)}. {a.stats.answered} answered, {a.stats.skipped} skipped.</p>
              <ul className="ask-stats">{a.options.map((o) => <li key={o.id}><span>{o.label}</span><i style={{ '--p': `${a.stats.answered ? Math.round((100 * (a.stats.by[o.id] || 0)) / a.stats.answered) : 0}%` }} /><b>{a.stats.by[o.id] || 0}</b></li>)}</ul>
              {d.founder && <div className="settings-actions"><button type="button" className="btn ghost small" onClick={() => { setMsg({}); setEdit(a) }}>Edit</button>
                {a.own && <button type="button" className="link-btn danger" onClick={async () => { if (await askConfirm({ title: 'Delete this question?', body: `Its ${a.stats.answered + a.stats.skipped} answers go too, and can’t be brought back. Interests people got from it stay.`, confirm: 'Delete', danger: true })) run(() => api.deleteAsk(a.id), 'Deleted.') }}>Delete</button>}</div>}</>}
          </li>
        ))}</ul>
      </section>
      <section className="card adm-panel fd-panel wide">
        <h2><Icon name="sparkle" size={16} /> Interests people can pick</h2>
        <p className="fd-note">Tap one to hide or show it. Hidden ones stay on profiles that already have them.</p>
        <div className="settings-tags">{[...Object.entries(ALL_INTERESTS), ...d.interests.added.map((a) => [a.id, a.label])].map(([id, l]) => { const on = !d.interests.hidden.includes(id); return <button key={id} type="button" disabled={locked} className={`settings-tag ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setInterests({ hidden: on ? [...d.interests.hidden, id] : d.interests.hidden.filter((x) => x !== id) }, on ? `${l} is hidden.` : `${l} is back.`)}>{l}</button> })}</div>
        {d.founder && <form className="ask-new" onSubmit={async (e) => { e.preventDefault(); if (await setInterests({ added: [...d.interests.added, { label: name }] }, 'Added.')) setName('') }}><input aria-label="New interest" placeholder="New interest" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /><button className="btn ghost small" disabled={locked || !name.trim()}>Add</button></form>}
        {!d.founder && <p className="fd-note">Only founders can change these.</p>}
      </section>
    </div>
  )
}
