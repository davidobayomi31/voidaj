// Your adverts: what you've asked for, where each one is up to, and Pay once
// it's approved (server/ads.js).
import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon, IconTile } from '../components/Icons.jsx'
import { AdvertiseForm, adWhere } from '../components/AdsRail.jsx'
import { money, usePaid, PaidNote } from '../components/Plans.jsx'

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
function status(a) {
  if (a.status === 'pending') return ['Being reviewed', 'We’ll email you once someone has looked at it, usually within a day.']
  if (a.status === 'approved') return ['Approved', 'Pay and it goes live straight away.']
  if (a.status === 'rejected') return ['Not approved', a.reviewNote]
  if (a.status === 'paused') return ['Taken down', 'It isn’t showing right now.']
  if (a.endsAt && a.endsAt < Date.now()) return ['Ended', `It ran until ${day(a.endsAt)}.`]
  return ['Live', a.endsAt ? `Until ${day(a.endsAt)}.` : '']
}

export default function Adverts() {
  const { user, loading } = useApp()
  const [list, setList] = useState(null)
  const [form, setForm] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const load = () => api.myAds().then(setList).catch((e) => { setError(e.message); setList([]) })
  useEffect(() => { if (user) load() }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const paid = usePaid('ad', load)
  if (loading) return <div className="page"><p className="meta-dim">Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />
  const pay = async (a) => {
    setBusy(a.id); setError('')
    try { const { url } = await api.payAd(a.id); window.location.assign(url) } catch (e) { setError(e.message); setBusy('') }
  }
  return (
    <div className="page adv-page">
      <header className="page-head svc-head">
        <div><h1>Your adverts</h1><p className="meta-dim">Every advert is reviewed before it goes live.</p></div>
        <button type="button" className="btn primary" onClick={() => setForm(true)}><Icon name="plus" size={15} /> New advert</button>
      </header>
      <PaidNote state={paid}>Payment received. Your advert is live.</PaidNote>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {list === null ? <p className="meta-dim">Loading…</p> : list.length === 0 ? (
        <div className="card feed-empty"><IconTile name="tag" tone="grad" size={52} /><strong>No adverts yet</strong><span className="meta-dim">Put your business in front of people in your city, your country, or everywhere.</span></div>
      ) : (
        <div className="stack">
          {list.map((a) => {
            const [label, text] = status(a)
            return (
              <section key={a.id} className="card adv-row">
                <div><b>{a.businessName}</b><span className={`cat-tag plain adv-${a.status}`}>{label}</span></div>
                <p className="meta-dim">{a.days || 30} days · {adWhere(a)}{a.price ? ` · ${money(a.price, a.currency)}${a.paid ? ' paid' : ''}` : ''}</p>
                {text && <p>{text}</p>}
                {a.status === 'approved' && a.price > 0 && <button type="button" className="btn primary small" disabled={busy === a.id} onClick={() => pay(a)}>{busy === a.id ? 'One moment…' : `Pay ${money(a.price, a.currency)}`}</button>}
              </section>
            )
          })}
        </div>
      )}
      {form && <AdvertiseForm onClose={() => { setForm(false); load() }} />}
    </div>
  )
}
