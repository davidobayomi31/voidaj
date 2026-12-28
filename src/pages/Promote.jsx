// Promote Post — screens 5 and 6 of Nuel's "Business on VOIDAJ" mockup:
// the listing, a goal, an audience and how long; then "Promotion Live!" with
// its numbers. The price is what a founder set for that many days, or free.
// We never estimate how many people it will reach (Nuel, Dec 23).
import { useEffect, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from '../components/Icons.jsx'
import { naira, useBusinessMeta } from '../components/BusinessBits.jsx'
import { priceText } from '../countries.js'
import { SiteNote, useNotes } from '../components/Notes.jsx'

const num = (n) => Number(n).toLocaleString('en-NG')

export default function Promote() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { user, loading } = useApp()
  const notes = useNotes('promote.buy')
  const meta = useBusinessMeta()
  const [biz, setBiz] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ listingId: params.get('listing') || '', goal: 'enquiries', audience: 'nearby', days: 7 })
  const [offer, setOffer] = useState(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)

  useEffect(() => {
    api.getBusiness(id).then((b) => {
      setBiz(b)
      setForm((f) => ({ ...f, listingId: f.listingId || b.listings.find((l) => !l.promoted)?.id || '' }))
    }).catch((e) => setError(e.message))
  }, [id])

  useEffect(() => { if (user) api.promotionOffer().then(setOffer).catch(() => setOffer({ prices: {}, freeLeft: 0 })) }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />
  if (error && !biz) return <div className="page"><div className="card feed-empty"><strong>{error}</strong><Link to="/businesses">Explore businesses</Link></div></div>
  if (!biz || !meta) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!biz.canManage) return <Navigate to={`/business/${id}`} replace />

  const listing = biz.listings.find((l) => l.id === form.listingId)
  const price = offer?.prices[form.days] || 0
  const free = !price || (offer.freeLeft > 0 && form.days <= (offer.freeDays || 0))
  // A free promotion from VOIDAJ Journey, when there's one long enough.
  const reward = !free && !!offer?.rewards?.some((r) => r.days >= form.days)
  const audienceLabel = (a) => (a.id === 'nearby' ? `${biz.city} and nearby areas` : a.id === 'city' ? biz.city : a.label)

  if (done) {
    return (
      <div className="page promo-page">
        <section className="card promo-live">
          <span className="promo-live-icon"><Icon name="megaphone" size={40} /><Icon name="check" size={18} className="promo-live-tick" /></span>
          <h1>Promotion Live!</h1>
          <p className="meta-dim">Your post is now being promoted across VOIDAJ.</p>
          {done.listing && (
            <div className="promo-listing">
              {done.listing.image && <img src={done.listing.image} alt="" />}
              <div><b>{done.listing.title}</b><span>{[naira(done.listing.price, done.listing.currency), done.listing.area].filter(Boolean).join(' · ')}</span><span className="biz-promoted inline">Promoted</span></div>
            </div>
          )}
          <div className="promo-numbers">
            <div><Icon name="eye" size={20} /><b>{num(done.views)}</b><span>Views</span></div>
            <div><Icon name="message-circle" size={20} /><b>{num(done.enquiries)}</b><span>Enquiries</span></div>
            <div><Icon name="clock" size={20} /><b>{done.days}</b><span>Days</span></div>
          </div>
          <p className="meta-dim">The numbers fill in as people see it and enquire.</p>
          <Link to={`/business/${biz.id}`} className="btn primary large full"><Icon name="trending-up" size={16} /> View performance</Link>
        </section>
      </div>
    )
  }

  const submit = async () => {
    setBusy(true); setError('')
    try {
      const r = await api.promoteListing(biz.id, { ...form, reward })
      if (r.url) window.location.assign(r.url)
      else setDone(r.promotion)
    } catch (e) { setError(e.message); setBusy(false) }
  }
  const Chips = ({ k, options, label }) => (
    <div className="promo-chips">
      {options.map((o) => <button key={o} type="button" className={form[k] === o ? 'on' : ''} onClick={() => setForm((f) => ({ ...f, [k]: o }))}>{label(o)}</button>)}
    </div>
  )

  return (
    <div className="page promo-page">
      <header className="page-head">
        <Link to={`/business/${biz.id}`} className="back-link"><Icon name="chevron-left" size={16} /> {biz.name}</Link>
        <h1>Promote Post</h1>
      </header>

      <section className="card promo-form">
        {biz.listings.length === 0 ? (
          <div className="feed-empty"><strong>Post something first</strong><span className="meta-dim">Add a listing to your business, then promote it.</span><Link to={`/business/${biz.id}`} className="btn primary small">Back to your business</Link></div>
        ) : (
          <>
            <label className="field"><span>Listing</span>
              <select className="job-select" value={form.listingId} onChange={(e) => setForm((f) => ({ ...f, listingId: e.target.value }))}>
                {biz.listings.map((l) => <option key={l.id} value={l.id} disabled={l.promoted}>{l.title}{l.promoted ? ' (being promoted)' : ''}</option>)}
              </select>
            </label>
            {listing && (
              <div className="promo-listing">
                {listing.image && <img src={listing.image} alt="" />}
                <div><b>{listing.title}</b><span>{[naira(listing.price, listing.currency), listing.area].filter(Boolean).join(' · ')}</span></div>
              </div>
            )}

            <label className="field"><span><Icon name="trending-up" size={14} /> Promotion goal</span>
              <select className="job-select" value={form.goal} onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))}>
                {meta.promotion.goals.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
            </label>
            <label className="field"><span><Icon name="users" size={14} /> Audience</span>
              <select className="job-select" value={form.audience} onChange={(e) => setForm((f) => ({ ...f, audience: e.target.value }))}>
                {meta.promotion.audiences.map((a) => <option key={a.id} value={a.id}>{audienceLabel(a)}</option>)}
              </select>
            </label>
            <div className="field"><span><Icon name="calendar" size={14} /> Duration</span><Chips k="days" options={meta.promotion.days} label={(d) => `${d} Days`} /></div>
            {offer && <p className="promo-beta"><Icon name="wallet" size={14} /> {!price ? <span><b>Free</b> for now.</span> : free ? <span><b>Free</b> with your plan this month.</span> : reward ? <span><b>Free</b> with your Journey reward.</span> : <span><b>{priceText(price, offer.currency)}</b> for {form.days} days, paid once through Paystack.</span>}</p>}
            <SiteNote place="promote.buy" />
            {error && <div className="auth-error"><Icon name="info" size={14} /> {error}</div>}
            <button className="btn primary large full" onClick={submit} disabled={busy || !offer || !listing || listing.promoted || notes.blocked}>{busy ? 'One moment…' : <>{free || reward ? 'Start promotion' : `Pay ${priceText(price, offer.currency)}`} <Icon name="arrow" size={16} /></>}</button>
          </>
        )}
      </section>
    </div>
  )
}
