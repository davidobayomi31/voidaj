// Admin → Users & Growth → Emails: write to a group of members
// (server/mailings.js).
import { useEffect, useRef, useState } from 'react'
import * as api from '../api.js'
import { COUNTRIES } from '../countries.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

const BLANK = { kind: 'news', subject: '', heading: '', preheader: '', body: '', link: '', linkLabel: '', audience: { group: 'all', country: '', city: '' }, triggerOn: '', triggerDays: 3 }
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const STATUS = { draft: 'Draft', scheduled: 'Scheduled', sending: 'Sending', sent: 'Sent', stopped: 'Stopped', auto: 'By itself', template: 'Template' }
const COUNTS = [['waiting', 'waiting'], ['taken', 'going now'], ['sent', 'sent'], ['delivered', 'delivered'], ['bounced', 'bounced'], ['complained', 'marked as spam'], ['skipped', 'left out'], ['unknown', 'no answer']]
const plural = (n) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'person' : 'people'}`

export function AdminMailings() {
  const [d, setD] = useState(null)
  const [edit, setEdit] = useState(null)
  const [look, setLook] = useState(null)
  const [at, setAt] = useState('')
  const [domain, setDomain] = useState(null)
  const [msg, setMsg] = useState({ ok: '', error: '', busy: false })
  const top = useRef(null)
  const load = () => api.mailings().then(setD).catch((e) => setMsg({ error: e.message }))
  useEffect(() => { load(); api.mailingDomain().then(setDomain).catch(() => {}) }, [])
  // While one is going out, the numbers move.
  const sending = d?.mailings.some((m) => m.status === 'sending')
  useEffect(() => { if (!sending) return; const t = setInterval(() => { if (!document.hidden) load() }, 5000); return () => clearInterval(t) }, [sending])
  if (!d) return <p className="meta-dim">{msg.error || 'Loading…'}</p>
  const run = async (fn, ok) => { setMsg({ busy: true }); try { const x = await fn(); if (x?.mailings) setD(x); setMsg({ ok }); return x || true } catch (e) { setMsg({ error: e.message }); return null } }
  const set = (patch) => { setEdit({ ...edit, ...patch }); setLook(null) }
  const open = (m) => { setMsg({}); setLook(null); setAt(''); setEdit(m); top.current?.scrollIntoView({ block: 'start' }) }
  const copy = (m) => open({ ...m, id: undefined, status: undefined })
  const save = async (template) => { const x = await run(() => (edit.id && !template ? api.saveMailing(edit.id, edit) : api.addMailing({ ...edit, template })), template ? 'Saved as a template.' : 'Saved.'); if (x && !template) setEdit((e) => ({ ...e, id: x.id, status: 'draft' })); return x }
  const send = async () => {
    const saved = await save()
    if (!saved) return
    const time = at ? new Date(at).getTime() : 0
    const p = await run(() => api.previewMailing(edit), '')
    if (!p) return
    const to = edit.triggerOn ? `each person ${edit.triggerDays} ${Number(edit.triggerDays) === 1 ? 'day' : 'days'} after they ${edit.triggerOn === 'joined' ? 'join' : 'were last here'}` : plural(p.people)
    if (!(await askConfirm({ title: edit.triggerOn ? 'Switch this email on?' : time ? 'Schedule this email?' : `Send this to ${to}?`, body: edit.triggerOn ? `“${p.subject}” goes to ${to}, until you stop it.` : time ? `“${p.subject}” goes to about ${to} on ${when(time)}. You can stop it before then.` : `“${p.subject}” starts going out now. Emails that have gone can’t be called back.`, confirm: edit.triggerOn ? 'Switch on' : time ? 'Schedule' : 'Send it' }))) return
    if (await run(() => api.sendMailing(saved.id, { expect: p.people, at: time || undefined }), edit.triggerOn ? 'It’s on.' : time ? 'Scheduled.' : 'It’s going out.')) setEdit(null)
  }
  const check = (label, ok) => <li><Icon name={ok ? 'check' : ok === false ? 'x' : 'info'} size={14} /> {label}: {ok ? 'found' : ok === false ? 'missing' : 'couldn’t check'}</li>
  const field = (k, label, max, more = {}) => <label className="settings-field"><span className="settings-label">{label}</span><input value={edit[k]} maxLength={max} onChange={(e) => set({ [k]: e.target.value })} {...more} /></label>
  return (
    <div className="fd-grid" ref={top}>
      <section className="card adm-panel fd-panel wide">
        <h2><Icon name="mail" size={16} /> Email members</h2>
        {!d.ready && <p className="fd-note">Email isn’t set up here, so nothing can be sent.</p>}
        {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
        {!edit ? <button type="button" className="btn primary small" onClick={() => open(BLANK)}><Icon name="plus" size={14} /> New email</button> : (
          <form className="settings-form note-form" onSubmit={(e) => { e.preventDefault(); save() }}>
            <div className="settings-choices" role="radiogroup" aria-label="Kind of email">
              {[['news', 'News', 'Only people who turned on News and offers. They can stop it with one tap.'], ['important', 'Important', 'Everyone in the group. Only for what people have to know, never for offers.']].map(([id, l, s]) => <label key={id} className={`settings-choice ${edit.kind === id ? 'on' : ''}`}><input type="radio" name="mail-kind" checked={edit.kind === id} disabled={edit.triggerOn === 'quiet' && id === 'important'} onChange={() => set({ kind: id })} /><span><strong>{l}</strong><span className="meta-dim">{s}</span></span></label>)}
            </div>
            <div className="settings-row">
              <label className="settings-field"><span className="settings-label">Who</span><select className="job-select" value={edit.audience.group} onChange={(e) => set({ audience: { ...edit.audience, group: e.target.value } })}>{d.groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
              <label className="settings-field"><span className="settings-label">Country</span><select className="job-select" value={edit.audience.country} onChange={(e) => set({ audience: { ...edit.audience, country: e.target.value } })}><option value="">Any country</option>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
              <label className="settings-field"><span className="settings-label">City (optional)</span><input value={edit.audience.city} maxLength={60} onChange={(e) => set({ audience: { ...edit.audience, city: e.target.value } })} /></label>
            </div>
            {field('subject', 'Subject', 120)}
            {field('preheader', 'Preview line next to the subject (optional)', 140)}
            {field('heading', 'Heading (optional, or it repeats the subject)', 120)}
            <label className="settings-field"><span className="settings-label">Email</span><textarea rows={8} maxLength={5000} value={edit.body} onChange={(e) => set({ body: e.target.value })} placeholder="Leave an empty line between paragraphs. It starts with “Hi” and their first name." /></label>
            <div className="settings-row">{field('link', 'Button link (optional)', 300, { placeholder: '/events' })}{field('linkLabel', 'Button words', 40, { placeholder: 'Open VOIDAJ' })}</div>
            <div className="settings-row">
              <label className="settings-field"><span className="settings-label">When</span><select className="job-select" value={edit.triggerOn} onChange={(e) => set({ triggerOn: e.target.value, triggerDays: e.target.value === 'quiet' ? 30 : 3, ...(e.target.value === 'quiet' ? { kind: 'news' } : {}) })}><option value="">Once</option><option value="joined">By itself, after someone joins</option><option value="quiet">By itself, when someone goes quiet</option></select></label>
              {edit.triggerOn ? <label className="settings-field"><span className="settings-label">After how many days</span><input type="number" min="0" max="365" value={edit.triggerDays} onChange={(e) => set({ triggerDays: e.target.value })} /></label>
                : <label className="settings-field"><span className="settings-label">Send at (empty: now)</span><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>}
            </div>
            <div className="settings-actions mail-actions">
              <button type="button" className="btn ghost small" disabled={msg.busy} onClick={async () => { const p = await run(() => api.previewMailing(edit), ''); if (p) setLook(p) }}>See it</button>
              <button type="button" className="btn ghost small" disabled={msg.busy || !d.ready} onClick={async () => { const x = await save(); if (x) run(() => api.testMailing(x.id), 'Sent to your own email.') }}>Send me a test</button>
              <button className="btn ghost small" disabled={msg.busy}>Save draft</button>
              <button type="button" className="btn ghost small" disabled={msg.busy} onClick={() => save(true)}>Save as template</button>
              <button type="button" className="btn primary small" disabled={msg.busy || !d.ready} onClick={send}>{edit.triggerOn ? 'Switch on' : at ? 'Schedule' : 'Send'}</button>
              <button type="button" className="link-btn" onClick={() => setEdit(null)}>Close</button>
            </div>
            {look && <div className="mail-look"><p><b>{look.subject}</b><span className="meta-dim">Goes to {plural(look.people)}{look.people < look.group ? ` of the ${look.group.toLocaleString('en-GB')} in this group. The rest don’t have news emails on.` : '.'}</span></p><iframe title="How the email looks" sandbox="" srcDoc={look.html} /></div>}
          </form>
        )}
        <ul className="note-list">{d.mailings.map((m) => (
          <li key={m.id}>
            <div className="note-row"><span><b>{m.subject}</b><i className={`plan-state${['draft', 'template', 'stopped'].includes(m.status) ? ' off' : ''}`}>{STATUS[m.status]}</i></span></div>
            <p className="meta-dim">{m.kind === 'news' ? 'News' : 'Important'} · {d.groups.find((g) => g.id === m.audience.group)?.label}{m.audience.city ? `, ${m.audience.city}` : ''}{m.audience.country ? `, ${COUNTRIES.find((c) => c.code === m.audience.country)?.name || m.audience.country}` : ''}{m.triggerOn ? ` · ${m.triggerDays} days after they ${m.triggerOn === 'joined' ? 'join' : 'were last here'}` : ''}{m.sendAt ? ` · ${when(m.sendAt)}` : m.startedAt && !m.triggerOn ? ` · ${when(m.startedAt)}` : ''}</p>
            {Object.keys(m.counts).length > 0 && <p>{COUNTS.filter(([k]) => m.counts[k]).map(([k, l]) => `${m.counts[k].toLocaleString('en-GB')} ${l}`).join(' · ')}</p>}
            <div className="settings-actions">
              {m.status === 'draft' && <button type="button" className="btn ghost small" onClick={() => open(m)}>Edit</button>}
              {['template', 'sent', 'stopped'].includes(m.status) && <button type="button" className="btn ghost small" onClick={() => copy(m)}>{m.status === 'template' ? 'Use it' : 'Copy'}</button>}
              {['scheduled', 'sending', 'auto'].includes(m.status) && <button type="button" className="btn ghost small" disabled={msg.busy} onClick={() => run(() => api.stopMailing(m.id), 'Stopped.')}>Stop</button>}
              {['draft', 'template'].includes(m.status) && !Object.keys(m.counts).length && <button type="button" className="link-btn danger" onClick={async () => { if (await askConfirm({ title: 'Delete this email?', body: `“${m.subject}” hasn’t gone to anyone. It can’t be brought back.`, confirm: 'Delete', danger: true })) { if (edit?.id === m.id) setEdit(null); run(() => api.deleteMailing(m.id), 'Deleted.') } }}>Delete</button>}
            </div>
          </li>
        ))}</ul>
      </section>
      <section className="card adm-panel fd-panel">
        <h2>How many</h2>
        <p>{d.today} in the last day, {d.month} in the last 30.</p>
        <form className="ask-new" onSubmit={(e) => { e.preventDefault(); run(() => api.mailingSettings({ most: Number(new FormData(e.currentTarget).get('most')) }), 'Saved.') }}><input name="most" type="number" min="0" max="20000" defaultValue={d.most} aria-label="Most group emails in a day" /><button className="btn ghost small" disabled={msg.busy}>Save</button></form>
        <p className="fd-note">The most group emails in a day. The rest wait for the next day. Keep it well under what your Resend plan allows, because sign-in codes use the same allowance.</p>
      </section>
      <section className="card adm-panel fd-panel">
        <h2>Reaching inboxes</h2>
        {domain ? <ul className="mail-checks">{check('SPF', domain.spf)}{check('DKIM', domain.dkim)}{check('DMARC', domain.dmarc)}</ul> : <p className="meta-dim">Checking…</p>}
        <p className="fd-note">These records on {domain?.domain || 'your domain'} show other mail services that our emails are really from us. {d.tracking ? 'Delivered, bounced and spam reports are coming in from Resend.' : 'To see delivered and bounced, add a webhook in Resend to /api/resend/webhook and put its secret in Vercel as RESEND_WEBHOOK_SECRET.'}</p>
      </section>
    </div>
  )
}
