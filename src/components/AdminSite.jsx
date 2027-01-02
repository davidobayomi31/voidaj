// Admin → Dashboard Settings → Site switches (server/site-switches.js).
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { askConfirm } from './ConfirmHost.jsx'
import { refreshSite } from '../site.jsx'

const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const MODES = [['open', 'Open', 'Everything works.'], ['readonly', 'Read-only', 'People can look around but can’t post, message, buy or change anything.'], ['maintenance', 'Maintenance', 'Only admins can use the site. Everyone else sees a “We’ll be back soon” page.']]
const HOURS = [['0', 'Until I take it down'], ['1', '1 hour'], ['6', '6 hours'], ['24', '1 day'], ['72', '3 days'], ['168', '1 week']]

export function AdminSite() {
  const [d, setD] = useState(null)
  const [note, setNote] = useState('')
  const [say, setSay] = useState({ text: '', urgent: false, hours: '0' })
  const [msg, setMsg] = useState({ ok: '', error: '', busy: false })
  const take = (x) => { setD(x); setNote(x.note) }
  useEffect(() => { api.adminSite().then(take).catch((e) => setMsg({ error: e.message })) }, [])
  if (!d) return <p className="meta-dim">{msg.error || 'Loading…'}</p>
  const run = async (fn, ok) => {
    setMsg({ busy: true }); try { take(await fn()); setMsg({ ok }); refreshSite(); return true } catch (e) { setMsg({ error: e.message }); return false }
  }
  const locked = !d.founder || msg.busy
  const setMode = async (mode) => {
    if (mode === d.mode) return
    const [, label, about] = MODES.find(([id]) => id === mode)
    if (mode !== 'open' && !(await askConfirm({ title: `Switch VOIDAJ to ${label.toLowerCase()}?`, body: `${about} This happens for everyone within a few seconds.`, confirm: `Switch to ${label.toLowerCase()}`, danger: true }))) return
    run(() => api.saveSite({ mode, note }), mode === 'open' ? 'VOIDAJ is open.' : `VOIDAJ is in ${label.toLowerCase()} mode.`)
  }
  const flip = async (s) => {
    if (!s.off && !(await askConfirm({ title: `Switch off “${s.label}”?`, body: `${s.about} Everyone except admins is stopped until you switch it back on.`, confirm: 'Switch off', danger: true }))) return
    run(() => api.saveSite({ id: s.id, off: !s.off }), `${s.label}: ${s.off ? 'on' : 'off'}.`)
  }
  const reword = (s, words) => { if (words.trim() !== s.off.words) run(() => api.saveSite({ id: s.id, off: true, words }), 'Message saved.') }
  const list = (group) => d.switches.filter((s) => s.group === group).map((s) => (
    <div key={s.id} className="site-switch">
      <label className="settings-toggle">
        <span><strong>{s.label}</strong><span className="meta-dim">{s.off ? `Off since ${when(s.off.at)}${s.off.by ? `, by ${s.off.by}` : ''}` : s.about}</span></span>
        <input type="checkbox" role="switch" checked={!s.off} disabled={locked} onChange={() => flip(s)} /><span className="switch" aria-hidden="true" />
      </label>
      {s.off && <input className="site-words" defaultValue={s.off.words} disabled={locked} maxLength={240} aria-label={`What people see: ${s.label}`} placeholder="What people see (optional)" onBlur={(e) => reword(s, e.target.value)} />}
    </div>
  ))
  return (
    <div className="fd-grid">
      <section className="card adm-panel fd-panel wide">
        <h2>The whole site</h2>
        {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
        <div className="settings-choices" role="radiogroup" aria-label="The whole site">
          {MODES.map(([id, label, about]) => <label key={id} className={`settings-choice ${d.mode === id ? 'on' : ''}`}><input type="radio" name="site-mode" checked={d.mode === id} disabled={locked} onChange={() => setMode(id)} /><span><strong>{label}</strong><span className="meta-dim">{about}</span></span></label>)}
        </div>
        <form className="settings-form" onSubmit={(e) => { e.preventDefault(); run(() => api.saveSite({ note }), 'Message saved.') }}>
          <label className="settings-field"><span className="settings-label">Message people see in read-only or maintenance (optional)</span><input value={note} maxLength={240} disabled={locked} onChange={(e) => setNote(e.target.value)} placeholder="We’re moving to a bigger server. Back by 6 PM." /></label>
          {d.founder ? <div className="settings-actions"><button className="btn ghost small" disabled={locked || note === d.note}>Save message</button></div> : <p className="fd-note">Only founders can change these.</p>}
        </form>
        <p className="fd-note">Signing in and this dashboard always work, so you can’t lock yourself out.</p>
      </section>
      <section className="card adm-panel fd-panel wide">
        <h2>Announcement</h2>
        {d.say ? <><p className="site-say">{d.say.text}</p><p className="fd-note">{d.say.urgent ? 'Urgent, so it can’t be closed. ' : ''}{d.say.until ? `Comes down ${when(d.say.until)}.` : 'Up until you take it down.'}</p><button type="button" className="btn ghost small" disabled={locked} onClick={() => run(() => api.saveSite({ say: null }), 'Taken down.')}>Take it down</button></> : (
          <form className="settings-form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.saveSite({ say: { ...say, hours: Number(say.hours) } }), 'Everyone can see it now.')) setSay({ text: '', urgent: false, hours: '0' }) }}>
            <label className="settings-field"><span className="settings-label">Shown at the top of every page</span><textarea rows={2} maxLength={240} value={say.text} disabled={locked} onChange={(e) => setSay({ ...say, text: e.target.value })} /></label>
            <label className="settings-field"><span className="settings-label">For how long</span><select className="job-select" value={say.hours} disabled={locked} onChange={(e) => setSay({ ...say, hours: e.target.value })}>{HOURS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="check-row"><input type="checkbox" checked={say.urgent} disabled={locked} onChange={(e) => setSay({ ...say, urgent: e.target.checked })} />Urgent: people can’t close it</label>
            <div className="settings-actions"><button className="btn primary small" disabled={locked || !say.text.trim()}>Show it to everyone</button></div>
          </form>
        )}
      </section>
      <section className="card adm-panel fd-panel"><h2>Parts of the site</h2><div className="settings-toggles">{list('site')}</div></section>
      <section className="card adm-panel fd-panel">
        <h2>Payments</h2><div className="settings-toggles">{list('money')}</div>
        <p className="fd-note">{d.payStop ? 'All payments are stopped right now.' : 'To stop every payment at once, use Payment safety under Prices & Plans.'}</p>
        <h2>What was changed</h2>
        {d.log.length ? <ul className="care-rows">{d.log.map((l) => <li key={l.id}><span className="care-row-text"><b>{l.what}</b><em>{l.by} · {when(l.at)}</em></span></li>)}</ul> : <p className="meta-dim">Nothing has been switched yet.</p>}
      </section>
    </div>
  )
}
