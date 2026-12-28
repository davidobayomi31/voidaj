// Settings → Notifications, the parts added on Dec 28: this device, what it's
// told about, quiet times, the summary email, and starting again. And the
// founder's side in Admin (server/alerts.js).
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { ALERT_KINDS, EMAIL_CHOICES } from '../alertKinds.js'
import { deviceOn, needsHomeScreen, pushWorks, turnOff, turnOn } from '../push.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'

const myTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return '' } }
const clock = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// `ui` is Settings' own Block, Toggle and Choice, so everything looks alike.
export function AlertSettings({ settings, set, ui: { Block, Toggle, Choice } }) {
  const [d, setD] = useState(null)
  const [on, setOn] = useState(false)
  const [msg, setMsg] = useState({ ok: '', error: '', busy: false })
  const load = () => Promise.all([api.pushState(), deviceOn()]).then(([x, y]) => { setD(x); setOn(y) }).catch(() => setD({ key: null, kinds: {}, off: [], emailsOff: [] }))
  useEffect(() => { load() }, [])
  const run = async (fn, ok = '') => { setMsg({ ok: '', error: '', busy: true }); try { const said = await fn(); setMsg({ ok: said || ok, error: '', busy: false }) } catch (e) { setMsg({ ok: '', error: e.message, busy: false }) } await load() }
  if (!d) return null
  const pause = (ms) => set({ pauseUntil: ms ? Date.now() + ms : 0 })
  const tomorrow = () => { const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(8, 0, 0, 0); return t - Date.now() }
  const paused = Number(settings.pauseUntil) > Date.now()
  const quiet = settings.quiet
  const muted = settings.mute
  return (
    <>
      {d.key && (
        <Block title="This phone or computer" sub="Notifications even when VOIDAJ is closed. Turn them on for each device you use.">
          {!pushWorks() || needsHomeScreen()
            ? <p className="meta-dim">{needsHomeScreen() ? 'On an iPhone or iPad, first add VOIDAJ to your Home Screen: tap Share, then Add to Home Screen. Open it from there and come back to this page.' : 'This browser can’t show notifications.'}</p>
            : <div className="settings-toggles"><Toggle label="Notifications on this device" checked={on} disabled={msg.busy} onChange={(v) => run(() => (v ? turnOn(d.key) : turnOff()))} /></div>}
          {on && <button type="button" className="btn ghost small" disabled={msg.busy} onClick={() => run(async () => ((await api.pushTest()).sent ? 'Sent. It should show in a moment.' : 'It couldn’t be sent. Turn notifications off and on again.'))}>Send a test</button>}
          {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
          <h4 className="alerts-sub">Tell my devices about</h4>
          <div className="settings-toggles">{ALERT_KINDS.filter(([id]) => !d.off.includes(id)).map(([id, label, sub]) => <Toggle key={id} label={label} sub={sub} checked={settings.push?.[id] ?? d.kinds[id]} onChange={(v) => set({ push: { [id]: v } })} />)}</div>
        </Block>
      )}

      <Block title="Quiet times" sub="No pop-ups, sounds or phone notifications. Everything still waits for you in Notifications.">
        <div className="alerts-pause">
          {paused ? <><span>Paused until <b>{clock(settings.pauseUntil)}</b></span><button type="button" className="btn ghost small" onClick={() => pause(0)}>Start again</button></>
            : <><span>Pause for</span>{[['1 hour', 3600000], ['8 hours', 8 * 3600000], ['Until tomorrow', null], ['A week', 7 * 86400000]].map(([l, ms]) => <button key={l} type="button" className="btn ghost small" onClick={() => pause(ms ?? tomorrow())}>{l}</button>)}</>}
        </div>
        <div className="settings-toggles"><Toggle label="Quiet hours every day" checked={quiet.on} onChange={(v) => set({ quiet: { on: v }, tz: myTz() })} /></div>
        {quiet.on && <div className="alerts-hours">{[['from', 'From'], ['to', 'To']].map(([k, l]) => <label key={k}><span>{l}</span><input type="time" value={quiet[k]} onChange={(e) => e.target.value && set({ quiet: { [k]: e.target.value }, tz: myTz() })} /></label>)}</div>}
        <div className="settings-toggles"><Toggle label="Sound for new messages" sub="While VOIDAJ is open" checked={settings.sound} onChange={(v) => set({ sound: v })} /></div>
      </Block>

      {!d.emailsOff.includes('summary') && (
        <Block title="Summary email" sub="What you missed, in one email. We don’t send it when there’s nothing new.">
          <Choice name="summary" value={settings.summary} onChange={(v) => set({ summary: v, tz: myTz() })} options={[
            { id: 'off', label: 'Off', sub: 'No summary' }, { id: 'daily', label: 'Every day', sub: 'In the morning' }, { id: 'weekly', label: 'Every week', sub: 'On Monday morning' },
          ]} />
        </Block>
      )}

      {muted.communities.length + muted.events.length > 0 && (
        <Block title="Muted" sub="These communities and events don’t notify you.">
          <ul className="settings-blocked">{['communities', 'events'].flatMap((what) => muted[what].map((id) => <li key={id}><span>{d.names?.[id] || 'No longer on VOIDAJ'}</span><button type="button" className="btn ghost small" onClick={() => set({ mute: { [what]: muted[what].filter((x) => x !== id) } })}>Unmute</button></li>))}</ul>
        </Block>
      )}

      <Block title="Start again">
        <div className="settings-actions alerts-again">
          <button type="button" className="btn ghost small" onClick={async () => { if (await askConfirm({ title: 'Clear your notifications?', body: 'The list starts empty. Messages, jobs and people waiting to join your communities aren’t deleted.', confirm: 'Clear them' })) run(async () => { await api.clearNotifications(); window.dispatchEvent(new Event('voidaj:notifs-seen')) }, 'Cleared.') }}>Clear my notifications</button>
          <button type="button" className="btn ghost small" onClick={async () => { if (await askConfirm({ title: 'Go back to the usual settings?', body: 'Everything on this page goes back to how it was when you joined. What you’ve muted stays muted.', confirm: 'Go back' })) set({ alertsReset: true }) }}>Back to the usual settings</button>
        </div>
        {!d.key && msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{!d.key && msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
      </Block>
    </>
  )
}

// Mute or unmute one community or event.
export function MuteToggle({ what, id, user, saveProfile, className = 'btn ghost small' }) {
  const list = user?.settings?.mute?.[what] || []
  const on = list.includes(id)
  const [busy, setBusy] = useState(false)
  const flip = async () => { setBusy(true); try { await saveProfile({ settings: { mute: { [what]: on ? list.filter((x) => x !== id) : [...list, id] } } }) } catch (e) { window.alert(e.message) } finally { setBusy(false) } }
  return <button type="button" className={className} disabled={busy} aria-pressed={on} onClick={flip}><Icon name="bell" size={14} /> {on ? 'Unmute' : 'Mute'}</button>
}

export function AdminAlerts() {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.adminAlerts().then(setD).catch((e) => setError(e.message)) }, [])
  if (!d) return <p className="meta-dim">{error || 'Loading…'}</p>
  const save = async (body) => { setError(''); try { setD(await api.saveAdminAlerts(body)) } catch (e) { setError(e.message) } }
  const row = (label, sub, checked, onChange) => <label className="settings-toggle" key={label}><span><strong>{label}</strong>{sub && <span className="meta-dim">{sub}</span>}</span><input type="checkbox" role="switch" checked={checked} disabled={!d.founder} onChange={(e) => onChange(e.target.checked)} /><span className="switch" aria-hidden="true" /></label>
  return (
    <div className="fd-grid">
      {error && <p className="auth-error" role="alert">{error}</p>}
      <section className="card adm-panel fd-panel wide">
        <h2><Icon name="bell" size={16} /> Phone and computer notifications</h2>
        <p className="fd-note">{d.ready ? `${d.people} ${d.people === 1 ? 'member has' : 'members have'} them on, on ${d.devices} ${d.devices === 1 ? 'device' : 'devices'}.` : 'Not switched on yet. They need two keys in Vercel: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY. Members don’t see them until then.'}</p>
        <ul className="alerts-kinds">{ALERT_KINDS.map(([id, label, sub]) => (
          <li key={id}><span><b>{label}</b><em>{sub}</em></span>
            <label className="check-row"><input type="checkbox" disabled={!d.founder} checked={d.kinds[id].on} onChange={(e) => save({ kinds: { [id]: { on: e.target.checked } } })} /><span>Available</span></label>
            <label className="check-row"><input type="checkbox" disabled={!d.founder || !d.kinds[id].on} checked={d.kinds[id].start} onChange={(e) => save({ kinds: { [id]: { start: e.target.checked } } })} /><span>On at the start</span></label></li>
        ))}</ul>
        <p className="fd-note">“On at the start” is for anyone who hasn’t chosen for themselves.</p>
      </section>
      <section className="card adm-panel fd-panel">
        <h2><Icon name="mail" size={16} /> Emails members can choose</h2>
        {EMAIL_CHOICES.map(([id, label, sub]) => row(label, sub, d.emails[id], (v) => save({ emails: { [id]: v } })))}
        {row('Summary email', `${d.summaries} ${d.summaries === 1 ? 'member gets' : 'members get'} it`, d.emails.summary, (v) => save({ emails: { summary: v } }))}
        <p className="fd-note">Switching one off stops it for everyone. Codes, receipts, refunds and warnings can’t be switched off.</p>
      </section>
      {!d.founder && <p className="fd-note">Only founders can change this.</p>}
    </div>
  )
}
