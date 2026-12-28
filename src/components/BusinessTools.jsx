// The Prime plan's tools on a business page: how it's doing, and the
// people who help run it. Without the plan it says where to get them.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { Avatar } from './bits.jsx'
import { useApp } from '../state.jsx'
import { HandOver } from './HandOver.jsx'

function Performance({ business }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.businessPerformance(business.id).then(setD).catch((e) => setError(e.code === 'plan_limit' ? 'plan' : e.message)) }, [business.id])
  if (error === 'plan') return business.isOwner ? <p className="meta-dim">See views and enquiries for each listing with the Prime plan. <Link to="/settings/plan">See plans</Link></p> : null
  if (!d) return <p className="meta-dim">{error || 'Loading…'}</p>
  return (
    <>
      <dl className="bt-nums">
        {[['Page views', d.views], ['Enquiries', d.enquiries], ['Followers', d.followers], ['New followers, 30 days', d.newFollowers], ['New reviews, 30 days', d.newReviews]].map(([l, n]) => <div key={l}><dt>{l}</dt><dd>{n}</dd></div>)}
      </dl>
      {d.listings.length > 0 && (
        <table className="bt-table"><thead><tr><th>Listing</th><th>Views</th><th>Enquiries</th></tr></thead>
          <tbody>{d.listings.map((l) => <tr key={l.id}><td><Link to={`/business/${business.id}?listing=${l.id}`}>{l.title}</Link></td><td>{l.views}</td><td>{l.enquiries}</td></tr>)}</tbody></table>
      )}
      {d.promotions.length > 0 && (
        <table className="bt-table"><thead><tr><th>Promotion</th><th>Views</th><th>Enquiries</th></tr></thead>
          <tbody>{d.promotions.map((p) => <tr key={p.id}><td>{p.listing?.title || 'Removed listing'} · {p.days} days{p.live ? ' · live' : ''}</td><td>{p.views}</td><td>{p.enquiries}</td></tr>)}</tbody></table>
      )}
    </>
  )
}

function Team({ business }) {
  const { user } = useApp()
  const [team, setTeam] = useState(null)
  const [find, setFind] = useState('')
  const [found, setFound] = useState([])
  const [error, setError] = useState('')
  useEffect(() => { api.businessTeam(business.id).then(setTeam).catch((e) => setError(e.message)) }, [business.id])
  useEffect(() => {
    if (find.trim().length < 2) { setFound([]); return }
    let on = true
    const t = setTimeout(() => api.searchPeople(find.trim()).then((p) => on && setFound(p.slice(0, 6))).catch(() => {}), 250)
    return () => { on = false; clearTimeout(t) }
  }, [find])
  if (!team) return <p className="meta-dim">{error || 'Loading…'}</p>
  const act = async (call) => { setError(''); try { setTeam(await call()); setFind('') } catch (e) { setError(e.message) } }
  return (
    <>
      {team.most === 0 ? <p className="meta-dim">Let others post listings and promote for you with the Prime plan.{team.people.length ? ' The people below can’t manage this page until then.' : ''} <Link to="/settings/plan">See plans</Link></p>
        : <p className="meta-dim">They can post listings, edit this page and promote it. Only you can delete it. {team.people.length} of {team.most} added.</p>}
      <ul className="bt-people">{team.people.map((p) => <li key={p.id}><Link to={`/profile/${p.id}`}><Avatar user={p} size={34} /> <b>{p.name}</b></Link><button type="button" className="btn ghost small" onClick={() => act(() => api.removeFromTeam(business.id, p.id))}>Remove</button></li>)}</ul>
      {team.people.length < team.most && (
        <>
          <input className="job-input" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find someone by name or username" aria-label="Find someone to add" />
          <ul className="bt-people">{found.filter((p) => p.id !== user?.id && !team.people.some((x) => x.id === p.id)).map((p) => <li key={p.id}><span><Avatar user={p} size={34} /> <b>{p.name}</b></span><button type="button" className="btn primary small" onClick={() => act(() => api.addToTeam(business.id, p.id))}>Add</button></li>)}</ul>
        </>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </>
  )
}

export function BusinessTools({ business }) {
  const [open, setOpen] = useState('')
  const tools = [['performance', 'trending-up', 'Performance'], ...(business.isOwner ? [['team', 'users', 'Team'], ['handover', 'user-check', 'Hand over']] : [])]
  return (
    <section className="card biz-tools">
      {tools.map(([id, icon, label]) => (
        <div key={id}>
          <button type="button" className="bt-head" aria-expanded={open === id} onClick={() => setOpen(open === id ? '' : id)}><Icon name={icon} size={16} /> <b>{label}</b> <span className="bt-arrow"><Icon name="chevron-down" size={16} /></span></button>
          {open === id && <div className="bt-body">{id === 'team' ? <Team business={business} /> : id === 'handover' ? <><p className="meta-dim">Give this page to someone else. They have to say yes, and it stays yours until then.</p><HandOver kind="business" id={business.id} name={business.name} /></> : <Performance business={business} />}</div>}
        </div>
      ))}
    </section>
  )
}
