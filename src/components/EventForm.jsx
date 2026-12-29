// The event form, shared by Add Hub and a community's Events tab. Given a
// `community` it's fixed to that community; without one it starts Public
// and lets you pick Public, your City or one of your communities — events
// don't have to go through a community (Nuel, Oct 28).
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { findCommunity } from '../communities.js'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { AUDIENCES } from './Feed.jsx'
import { CoverPicker } from './CoverPicker.jsx'
import { CategorySelect } from './Categories.jsx'
import { deviceTimeZone } from '../countries.js'
import { MentionTextarea } from './Mentions.jsx'
import { TicketEditor, newTicket } from './Tickets.jsx'

// How people attend (Nuel's Events notes, Nov 9).
export const EVENT_FORMATS = [
  { id: 'in-person', label: 'In person', icon: 'map-pin' },
  { id: 'online', label: 'Online', icon: 'monitor' },
  { id: 'hybrid', label: 'Hybrid', icon: 'globe' },
]

const blank = { title: '', date: '', time: '', venue: '', description: '', cover: '', coverFit: 'cover', category: '', format: 'in-person', capacity: '', inviteOnly: false, keepFor: '', endTime: '', paid: false, tickets: [newTicket()], cohosts: '' }

// An unfinished event is kept on this device as a draft (Events note:
// "save drafts"), one per place the form is opened from.
const draftKey = (community) => `voidaj_event_draft_${community?.id || 'open'}`
const readDraft = (community) => { try { return JSON.parse(localStorage.getItem(draftKey(community)) || 'null') } catch { return null } }
const writeDraft = (community, form) => {
  try {
    if (form.title.trim() || form.description.trim()) localStorage.setItem(draftKey(community), JSON.stringify({ ...form, cover: '' }))
    else localStorage.removeItem(draftKey(community))
  } catch { /* private mode */ }
}

// `editing` is an existing event: the same form, filled in, saving changes.
// "6:00 PM" <-> "18:00" for the time picker. Anything it can't read stays blank.
function to24(t) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?$/i.exec((t || '').trim())
  if (!m) return /^\d{2}:\d{2}$/.test(t || '') ? t : ''
  let h = Number(m[1]) % 12
  if (m[3].toLowerCase() === 'p') h += 12
  return `${String(h).padStart(2, '0')}:${m[2] || '00'}`
}
function to12(v) {
  if (!/^\d{2}:\d{2}$/.test(v || '')) return ''
  const [h, m] = v.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

// A box with a short label above it (and an optional hint under the label).
function Field({ label, hint, children }) {
  return (
    <div className="ef-field">
      <span className="ef-label">{label}{hint && <em> {hint}</em>}</span>
      {children}
    </div>
  )
}

// Search links for an address in both map apps.
export function mapsLinks(where) {
  const q = encodeURIComponent(where)
  return { google: `https://www.google.com/maps/search/?api=1&query=${q}`, apple: `https://maps.apple.com/?q=${q}` }
}

export function EventForm({ community, onCreated, onCancel, heading, editing }) {
  const { profile } = useApp()
  const [form, setForm] = useState(() => editing
    ? { ...blank, ...editing, capacity: editing.capacity ?? '', category: editing.category || '', inviteOnly: !!editing.inviteOnly }
    : { ...blank, ...(readDraft(community) || {}) })
  const [hadDraft] = useState(() => !editing && !!readDraft(community))
  useEffect(() => { if (!editing) writeDraft(community, form) }, [form]) // eslint-disable-line react-hooks/exhaustive-deps
  const [audience, setAudience] = useState(community ? 'community' : 'public')
  const [communityId, setCommunityId] = useState(community?.id ?? profile.communities[0] ?? '')
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const today = new Date().toISOString().slice(0, 10)
  const city = profile.city || 'your city'
  const mine = profile.communities.map(findCommunity).filter(Boolean)
  const ready = form.title.trim() && form.date && form.category && (editing || audience !== 'community' || communityId)
  // Say what's missing instead of a button that silently does nothing (Nuel, Nov 28: "no progress").
  const missing = [!form.title.trim() && 'a title', !form.date && 'a date', !form.category && 'a category',
    !editing && audience === 'community' && !communityId && 'a community'].filter(Boolean)

  const submit = async (e) => {
    e.preventDefault()
    if (!ready || busy) return
    setBusy(true); setError('')
    try {
      if (editing) {
        onCreated(await api.updateEvent(editing.id, { ...form, capacity: form.capacity === '' ? null : form.capacity }))
        setBusy(false)
        return
      }
      // The time is in the zone of the device making it (shown to others
      // as "6:00 PM WAT", with their own time beside it).
      const body = { ...form, tickets: form.paid ? form.tickets : [], cohosts: form.cohosts.match(/@?[a-z0-9_.]+/gi) || [], timezone: deviceTimeZone() }
      const ev = community
        ? await api.createEvent(community.id, body)
        : await api.createOpenEvent({ ...body, audience, communityId: audience === 'community' ? communityId : undefined })
      setForm(blank)
      writeDraft(community, blank)
      onCreated(ev)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <form className="card composer-full event-form" onSubmit={submit}>
      {heading && <div className="side-card-head"><Icon name="calendar" size={15} /> {heading}</div>}
      {hadDraft && <p className="meta-dim ev-draft-note"><Icon name="edit" size={13} /> Picking up your draft. <button type="button" className="link-btn" onClick={() => setForm(blank)}>Start again</button></p>}
      {!community && !editing && (
        <>
          <div className="fc-audience" role="radiogroup" aria-label="Who is this event for?">
            {AUDIENCES.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={audience === a.id} className={audience === a.id ? 'on' : ''} onClick={() => setAudience(a.id)}>
                <Icon name={a.icon} size={14} /> {a.id === 'city' ? city : a.label}
              </button>
            ))}
          </div>
          {audience === 'community' && (
            mine.length ? (
              <select className="job-select" value={communityId} onChange={(e) => setCommunityId(e.target.value)} aria-label="Community">
                {mine.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            ) : <p className="meta-dim">Join a community first to make an event in it. <Link to="/communities">Find one</Link></p>
          )}
        </>
      )}
      {/* Nuel, Dec 3: "there is no statement on what the box is for", so
          every box now has a small label above it, not just a placeholder. */}
      <Field label="Event name">
        <input className="composer-title" value={form.title} onChange={set('title')} placeholder="e.g. Cake dinner night" maxLength={100} autoFocus aria-label="Event title" />
      </Field>
      <Field label="Date">
        <input className="job-input" type="date" min={today} value={form.date} onChange={set('date')} aria-label="Date" required />
      </Field>
      <div className="job-form-row two">
        {/* A real time picker (Nuel, Nov 28: "Is there an easier way to input it"); stored as "6:00 PM" like before. */}
        <Field label="Start time">
          <input className="job-input" type="time" step="900" value={to24(form.time)} onChange={(e) => setForm((f) => ({ ...f, time: to12(e.target.value) }))} aria-label="Time" />
        </Field>
        <Field label="End time">
          <input className="job-input" type="time" step="900" value={to24(form.endTime)} onChange={(e) => setForm((f) => ({ ...f, endTime: to12(e.target.value) }))} aria-label="End time" />
        </Field>
      </div>
      <div className="job-form-row two">
        <Field label="What type of event?" hint="Tap to choose. Pick Other to type your own.">
          <CategorySelect value={form.category} onChange={(category) => setForm((f) => ({ ...f, category }))} />
        </Field>
        <Field label="How many people can come?" hint="Leave empty for no limit.">
          <input className="job-input" type="number" min="1" inputMode="numeric" value={form.capacity} onChange={set('capacity')} placeholder="e.g. 50" aria-label="Capacity" />
        </Field>
      </div>
      <Field label="How do people attend?">
        <div className="fc-audience" role="radiogroup" aria-label="How do people attend?">
          {EVENT_FORMATS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={form.format === f.id} className={form.format === f.id ? 'on' : ''} onClick={() => setForm((x) => ({ ...x, format: f.id }))}>
              <Icon name={f.icon} size={14} /> {f.label}
            </button>
          ))}
        </div>
      </Field>
      {!editing && (
        <Field label="Free or paid?">
          <div className="fc-audience" role="radiogroup" aria-label="Free or paid?">
            <button type="button" role="radio" aria-checked={!form.paid} className={!form.paid ? 'on' : ''} onClick={() => setForm((f) => ({ ...f, paid: false }))}><Icon name="heart" size={14} /> Free</button>
            <button type="button" role="radio" aria-checked={form.paid} className={form.paid ? 'on' : ''} onClick={() => setForm((f) => ({ ...f, paid: true }))}><Icon name="ticket" size={14} /> Tickets</button>
          </div>
          {form.paid && (
            <>
              <TicketEditor value={form.tickets} onChange={(tickets) => setForm((f) => ({ ...f, tickets }))} />
              <p className="meta-dim">People pay with Paystack, straight to your bank account. <Link to="/settings/payments">Add your bank account</Link> if you haven’t; paid tickets go on sale once it’s there.</p>
            </>
          )}
        </Field>
      )}
      {/* Nuel, Dec 3: the venue should be an address people can open in
          Google Maps or Apple Maps, so ask for the address and show both. */}
      {form.format === 'online' ? (
        <Field label="Where online?">
          <input className="job-input" value={form.venue} onChange={set('venue')} placeholder="Link or platform (e.g. Zoom, Google Meet)" maxLength={200} aria-label="Venue" />
        </Field>
      ) : (
        <Field label={form.format === 'hybrid' ? 'Venue address (and the online link in the description)' : 'Venue address'}
          hint={form.venue.trim() ? null : 'The full address, so people can open it in Google Maps or Apple Maps.'}>
          <input className="job-input" value={form.venue} onChange={set('venue')} placeholder="e.g. 12 Admiralty Way, Lekki Phase 1" maxLength={200} aria-label="Venue address" autoComplete="street-address" />
          {form.venue.trim() && (
            <span className="ef-maps">
              Check it: <a href={mapsLinks([form.venue, city === 'your city' ? '' : city].filter(Boolean).join(', ')).google} target="_blank" rel="noopener noreferrer">Google Maps</a>
              {' · '}<a href={mapsLinks([form.venue, city === 'your city' ? '' : city].filter(Boolean).join(', ')).apple} target="_blank" rel="noopener noreferrer">Apple Maps</a>
            </span>
          )}
        </Field>
      )}
      <Field label="About the event" hint="Optional">
        <textarea className="composer-body" value={form.description} onChange={set('description')} placeholder="Tell people what to expect: the plan, what to bring, dress code…" rows={3} maxLength={600} aria-label="About the event" />
      </Field>
      <CoverPicker kind="event" label="Event photo (optional)" value={form.cover} onChange={(cover) => setForm((f) => ({ ...f, cover }))} onBusy={setUploading}
        fit={form.coverFit} onFit={(coverFit) => setForm((f) => ({ ...f, coverFit }))} />
      {!editing && (
        <label className="field">
          <span>Keep this event up for <em>after the day it happens</em></span>
          <select className="job-select" value={form.keepFor} onChange={set('keepFor')}>
            <option value="">No end. Keep it up</option>
            <option value="1w">1 week</option>
            <option value="1m">1 month</option>
            <option value="3m">3 months</option>
          </select>
        </label>
      )}
      {!editing && (
        <Field label="Co-organisers" hint="Optional. They can edit the event and manage who’s coming.">
          <MentionTextarea className="job-input ef-cohosts" rows={1} value={form.cohosts} onChange={set('cohosts')} placeholder="@username, @another" aria-label="Co-organisers" />
        </Field>
      )}
      <label className="evd-visible ev-invite-only">
        <input type="checkbox" checked={!!form.inviteOnly} onChange={(e) => setForm((f) => ({ ...f, inviteOnly: e.target.checked }))} />
        <span>Invite only <em>People ask to join and you approve them, or you invite them yourself.</em></span>
      </label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="composer-foot">
        {onCancel && <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>}
        {!ready && missing.length > 0 && <span className="meta-dim ef-missing">Add {missing.join(', ').replace(/, ([^,]*)$/, ' and $1')} to create it.</span>}
        <button className="btn primary small" disabled={!ready || busy || uploading}>{busy ? (editing ? 'Saving…' : 'Creating…') : editing ? 'Save changes' : 'Create event'}</button>
      </div>
    </form>
  )
}
