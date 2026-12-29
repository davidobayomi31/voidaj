// Create Business — "Set up your business identity on VOIDAJ" (screen 3
// of Nuel's Business mockup): logo, name, category, description and
// location, then Create Business. The same form edits a business
// (/business/:id/edit), with a cover photo, contact details and hours.
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from '../components/Icons.jsx'
import { CoverPicker } from '../components/CoverPicker.jsx'
import { LookPicker } from '../components/LookPicker.jsx'
import { compressPhoto } from '../components/Media.jsx'
import { cities as citiesIn } from '../places.js'
import { useBusinessMeta } from '../components/BusinessBits.jsx'
import { PhoneInput, HoursPicker } from '../components/ContactPickers.jsx'

function LogoPicker({ value, name, onChange, onBusy }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); onBusy?.(true); setError('')
    try {
      const photo = await compressPhoto(file)
      onChange(await api.uploadImage(photo.src, 'business-logo'))
    } catch (err) { setError(err.message) }
    setBusy(false); onBusy?.(false)
  }
  const initials = (name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return (
    <div className="biz-logo-pick">
      <button type="button" className="biz-logo-img large" onClick={() => input.current?.click()} aria-label={value ? 'Change logo' : 'Add a logo'} disabled={busy}>
        {value ? <img src={value} alt="" /> : initials || <Icon name="store" size={30} />}
        <span className="biz-logo-cam"><Icon name={busy ? 'clock' : 'camera'} size={15} /></span>
      </button>
      <span className="meta-dim">{error || (value ? 'Tap to change your logo' : 'Add your logo')}</span>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden onChange={pick} />
    </div>
  )
}

const blank = { name: '', category: '', categoryOther: '', description: '', city: '', area: '', logo: '', cover: '', phone: '', website: '', hours: '' }

export default function BusinessNew() {
  const { id } = useParams()
  const editing = !!id
  const { user, loading } = useApp()
  const meta = useBusinessMeta()
  const navigate = useNavigate()
  const [form, setForm] = useState(null)
  const [style, setStyle] = useState(null) // { can, listings }: the Prime extras
  const [isBusiness, setIsBusiness] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user) return
    if (!editing) { setForm({ ...blank, city: user.city || '' }); return }
    api.getBusiness(id).then((b) => {
      if (!b.canManage) { setError('Only the owner and their team can edit this business.'); return }
      setForm({ ...Object.fromEntries(Object.keys(blank).map((k) => [k, b[k] ?? ''])), ...(b.canStyle ? { style: b.look || '', pinned: b.listings.find((l) => l.pinned)?.id || '' } : {}) })
      setStyle({ can: b.canStyle, listings: b.listings })
    }).catch((e) => setError(e.message))
  }, [user, id, editing])

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />
  if (error && !form) return <div className="page"><div className="card feed-empty"><strong>{error}</strong><Link to="/businesses">Explore businesses</Link></div></div>
  if (!form) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const b = editing ? await api.updateBusiness(id, form) : await api.createBusiness(form)
      navigate(`/business/${b.id}`, { replace: true })
    } catch (err) { setError(err.message); setBusy(false) }
  }
  const remove = async () => {
    if (!window.confirm(`Delete ${form.name}? Its listings, followers and reviews go with it. You can get it back for a while in Settings → Data. Promotions you paid for aren’t refunded.`)) return
    await api.deleteBusiness(id)
    navigate('/businesses', { replace: true })
  }

  return (
    <div className="page biz-new">
      <header className="page-head">
        <h1>{editing ? 'Edit business' : 'Create Business'}</h1>
        <p className="meta-dim">Set up your business identity on VOIDAJ.</p>
      </header>

      {/* Sections instead of one long column, and a preview of how the
          page will look at the top (Nuel, Nov 13 + 18: "give this a new
          design look"). */}
      <form className="biz-form2" onSubmit={submit}>
        <div className="biz-preview" style={form.cover ? { '--img': `url(${form.cover})` } : undefined}>
          <span className="biz-preview-name">
            <b>{form.name || 'Your business name'}</b>
            <em>{(form.category === 'other' && form.categoryOther.trim()) || meta?.categories.find((c) => c.id === form.category)?.label || 'Category'}{form.city ? ` · ${form.area ? `${form.area}, ` : ''}${form.city}` : ''}</em>
          </span>
        </div>

        <section className="card biz-sec" role="group" aria-labelledby="biz-sec-1">
          <h2 className="biz-sec-title" id="biz-sec-1"><Icon name="store" size={15} /> About the business</h2>
          <LogoPicker value={form.logo} name={form.name} onChange={(logo) => setForm((f) => ({ ...f, logo }))} onBusy={setUploading} />
          <label className="field"><span>Business name</span>
            <input value={form.name} onChange={set('name')} placeholder="e.g. Akinyede Estates" maxLength={80} required autoFocus={!editing} />
          </label>
          <label className="field"><span>Category</span>
            <select className="job-select" value={form.category} onChange={set('category')} required>
              <option value="" disabled>Pick a category</option>
              {meta?.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          {/* Not on the list? Pick Other and type it (Nuel, Nov 28). */}
          {form.category === 'other' && (
            <label className="field"><span>Your category</span>
              <input value={form.categoryOther} onChange={set('categoryOther')} maxLength={40} placeholder="e.g. Photography, Logistics, Printing" autoFocus />
            </label>
          )}
          <label className="field"><span>Description</span>
            <textarea rows={4} className="biz-desc" value={form.description} onChange={set('description')} maxLength={600} placeholder="What you do, e.g. Real estate · Property management · Sales & rentals" />
          </label>
        </section>

        <section className="card biz-sec" role="group" aria-labelledby="biz-sec-2">
          <h2 className="biz-sec-title" id="biz-sec-2"><Icon name="map-pin" size={15} /> Where you are</h2>
          <div className="settings-row">
            <label className="field"><span>City or town</span>
              <input value={form.city} onChange={set('city')} placeholder="Your city" maxLength={40} list="biz-cities" autoComplete="address-level2" required />
              <datalist id="biz-cities">{citiesIn(user.country || 'NG').map((c) => <option key={c.id} value={c.name} />)}</datalist>
            </label>
            <label className="field"><span>Area (optional)</span>
              <input value={form.area} onChange={set('area')} placeholder="A neighbourhood or district" maxLength={60} />
            </label>
          </div>
        </section>

        {editing && (
          <>
            <section className="card biz-sec" role="group" aria-labelledby="biz-sec-3">
          <h2 className="biz-sec-title" id="biz-sec-3"><Icon name="image" size={15} /> Cover photo</h2>
              <CoverPicker kind="business-cover" label="Shown across the top of your business page" value={form.cover} onChange={(cover) => setForm((f) => ({ ...f, cover }))} onBusy={setUploading} />
            </section>
            <section className="card biz-sec" role="group" aria-labelledby="biz-sec-6">
              <h2 className="biz-sec-title" id="biz-sec-6"><Icon name="star" size={15} /> Page style</h2>
              {!style?.can ? <p className="meta-dim">Pick your page’s colour and pin a listing to the top with the Prime plan. <Link to="/settings/plan">See plans</Link></p> : (
                <>
                  <LookPicker label="Page colour" value={form.style} onChange={(v) => setForm((f) => ({ ...f, style: v }))} />
                  <label className="field"><span>Pinned listing</span>
                    <select className="job-select" value={form.pinned} onChange={set('pinned')}>
                      <option value="">None</option>
                      {style.listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
                    </select>
                  </label>
                </>
              )}
            </section>
            <section className="card biz-sec" role="group" aria-labelledby="biz-sec-4">
          <h2 className="biz-sec-title" id="biz-sec-4"><Icon name="phone" size={15} /> Contact</h2>
              <div className="settings-row">
                <div className="field"><span>Phone (optional)</span><PhoneInput value={form.phone} defaultCountry={user.country || 'NG'} onChange={(phone) => setForm((f) => ({ ...f, phone }))} /></div>
                <label className="field"><span>Website (optional)</span><input value={form.website} onChange={set('website')} placeholder="yourbusiness.com" maxLength={200} /></label>
              </div>
            </section>
            <section className="card biz-sec" role="group" aria-labelledby="biz-sec-5">
          <h2 className="biz-sec-title" id="biz-sec-5"><Icon name="clock" size={15} /> Opening hours</h2>
              <HoursPicker value={form.hours} onChange={(hours) => setForm((f) => ({ ...f, hours }))} />
            </section>
          </>
        )}

        {!editing && (
          <label className="card biz-toggle">
            <input type="checkbox" checked={isBusiness} onChange={(e) => setIsBusiness(e.target.checked)} />
            <span><b>Mark as business account</b><em>Your business gets its own page, separate from your personal profile. You stay the owner.</em></span>
          </label>
        )}

        {error && <div className="auth-error"><Icon name="info" size={14} /> {error}</div>}
        <div className="biz-savebar">
          {editing && <button type="button" className="btn ghost small danger" onClick={remove}><Icon name="trash" size={14} /> Delete business</button>}
          <button className="btn primary" disabled={busy || uploading || !form.name.trim() || !form.category || !form.city.trim() || (!editing && !isBusiness)}>
            {busy ? 'Saving…' : editing ? 'Save changes' : <>Create Business <Icon name="check" size={16} /></>}
          </button>
        </div>
      </form>
    </div>
  )
}
