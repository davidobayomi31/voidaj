// Admin → Dashboard Settings → Footer: its words, sections and links.
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

const WHO = { all: 'Everyone', members: 'Signed in only', visitors: 'Visitors only' }
const TEXT = [['tagline', 'Line under the logo', 80], ['about', 'What VOIDAJ is', 240], ['motto', 'Line above the company name', 120], ['cac', 'CAC registration number', 40], ['trademark', 'Trademark notice', 300]]
const swap = (list, i, by) => { const out = [...list]; [out[i], out[i + by]] = [out[i + by], out[i]]; return out }

function Move({ list, i, what, onChange, disabled }) {
  return (
    <span className="ft-move">
      <button type="button" aria-label={`Move ${what} up`} disabled={disabled || i === 0} onClick={() => onChange(swap(list, i, -1))}><Icon name="arrow-up" size={14} /></button>
      <button type="button" aria-label={`Move ${what} down`} disabled={disabled || i === list.length - 1} onClick={() => onChange(swap(list, i, 1))}><Icon name="arrow-down" size={14} /></button>
      <button type="button" aria-label={`Remove ${what}`} disabled={disabled} onClick={() => onChange(list.filter((_, n) => n !== i))}><Icon name="x" size={14} /></button>
    </span>
  )
}

export function AdminFooter() {
  const [f, setF] = useState(null)
  const [founder, setFounder] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const got = (d) => { setF(d.footer); setFounder(d.founder); setDirty(false) }
  useEffect(() => { api.adminFooter().then(got).catch((e) => setError(e.message)) }, [])
  if (!f) return <p className="meta-dim">{error || 'Loading…'}</p>
  const off = !founder || busy
  const change = (next) => { setNote(''); setDirty(true); setF((x) => ({ ...x, ...next })) }
  const at = (list, i, next) => list.map((x, n) => (n === i ? { ...x, ...next } : x))
  const section = (i, next) => change({ sections: at(f.sections, i, next) })
  const send = async (body, done) => {
    setBusy(true); setError('')
    try { got(await api.saveAdminFooter(body)); setNote(done) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  const reset = async () => {
    if (await askConfirm({ title: 'Go back to the original footer?', body: 'Everything changed here is replaced with the footer VOIDAJ came with.', confirm: 'Go back' })) send({ reset: true }, 'The original footer is back.')
  }
  return (
    <form className="ft-admin" onSubmit={(e) => { e.preventDefault(); send({ footer: f }, 'Saved. It shows from now on.') }}>
      <section className="card price-group">
        <h3>Footer</h3>
        <p className="meta-dim">{founder ? 'Anything unticked is hidden from everyone.' : 'Only founders can change this.'} An empty registration number or trademark notice is left out.</p>
        <div className="ft-text">{TEXT.map(([k, label, most]) => <label key={k}><span>{label}</span><input value={f.text[k]} maxLength={most} disabled={off} onChange={(e) => change({ text: { ...f.text, [k]: e.target.value } })} /></label>)}</div>
        <p className="meta-dim">Only fill in the trademark notice with what’s legally true today, such as “filed” or “registered”.</p>
      </section>
      {f.sections.map((s, i) => (
        <section key={s.id} className={`card price-group ft-section${s.on ? '' : ' off'}`} aria-label={s.title}>
          <div className="ft-head">
            <input type="checkbox" aria-label={`Show ${s.title}`} checked={s.on} disabled={off} onChange={(e) => section(i, { on: e.target.checked })} />
            <input aria-label="Section title" value={s.title} maxLength={40} disabled={off} onChange={(e) => section(i, { title: e.target.value })} />
            <Move list={f.sections} i={i} what={s.title} disabled={off} onChange={(sections) => change({ sections })} />
          </div>
          <ul>
            {s.links.map((l, n) => (
              <li key={n}>
                <input type="checkbox" aria-label={`Show ${l.label || 'link'}`} checked={l.on} disabled={off} onChange={(e) => section(i, { links: at(s.links, n, { on: e.target.checked }) })} />
                <input aria-label="Link name" value={l.label} maxLength={40} placeholder="Name" disabled={off} onChange={(e) => section(i, { links: at(s.links, n, { label: e.target.value }) })} />
                <input aria-label={`Where ${l.label || 'the link'} goes`} value={l.to} maxLength={300} placeholder="/about or https://…" disabled={off} autoCapitalize="none" autoCorrect="off" onChange={(e) => section(i, { links: at(s.links, n, { to: e.target.value }) })} />
                <select aria-label={`Who sees ${l.label || 'the link'}`} value={l.who} disabled={off} onChange={(e) => section(i, { links: at(s.links, n, { who: e.target.value }) })}>{Object.entries(WHO).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                <Move list={s.links} i={n} what={l.label || 'link'} disabled={off} onChange={(links) => section(i, { links })} />
              </li>
            ))}
          </ul>
          {founder && <button type="button" className="btn ghost small" disabled={busy || s.links.length >= 20} onClick={() => section(i, { links: [...s.links, { label: '', to: '', who: 'all', on: false }] })}>Add a link</button>}
        </section>
      ))}
      <section className="card price-group ft-section" aria-label="VOIDAJ’s accounts">
        <h3>VOIDAJ’s accounts</h3>
        <ul>
          {f.social.map((s, i) => (
            <li key={i} className="ft-social">
              <input type="checkbox" aria-label={`Show ${s.label || 'account'}`} checked={s.on} disabled={off} onChange={(e) => change({ social: at(f.social, i, { on: e.target.checked }) })} />
              <input aria-label="Account name" value={s.label} maxLength={30} placeholder="Name" disabled={off} onChange={(e) => change({ social: at(f.social, i, { label: e.target.value }) })} />
              <input aria-label={`Address of ${s.label || 'the account'}`} value={s.url} maxLength={300} placeholder="https://…" disabled={off} autoCapitalize="none" autoCorrect="off" onChange={(e) => change({ social: at(f.social, i, { url: e.target.value }) })} />
              <Move list={f.social} i={i} what={s.label || 'account'} disabled={off} onChange={(social) => change({ social })} />
            </li>
          ))}
        </ul>
        {founder && <button type="button" className="btn ghost small" disabled={busy || f.social.length >= 10} onClick={() => change({ social: [...f.social, { label: '', url: '', on: false }] })}>Add an account</button>}
      </section>
      {founder && (
        <div className="composer-foot price-save ft-save">
          <span className={error ? 'auth-error' : 'meta-dim'} role={error ? 'alert' : 'status'}>{error || note || (dirty ? 'Changes not saved' : '')}</span>
          <button type="button" className="btn ghost small" disabled={busy || f.sections.length >= 10} onClick={() => change({ sections: [...f.sections, { id: `new-${Date.now().toString(36)}`, title: 'New section', on: false, links: [] }] })}>Add a section</button>
          <button type="button" className="btn ghost small" disabled={busy} onClick={reset}>Original</button>
          <button className="btn primary" disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      )}
    </form>
  )
}
