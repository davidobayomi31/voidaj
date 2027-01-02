// Admin — the CEO's view of everyone on VOIDAJ: sign-up numbers at a
// glance, then every account in a sortable, searchable table that
// downloads as a spreadsheet. Only accounts marked admin can open it (the
// server checks; this page just explains if you aren't one).
import { EnforceDialog, AdminDeleted } from '../components/AdminCare.jsx'
import { AdminAlerts } from '../components/Alerts.jsx'
import { AdminHandovers } from '../components/HandOver.jsx'
import { AdminManage } from '../components/AdminManage.jsx'
import { AdminPrices, money } from '../components/Plans.jsx'
import { adWhere } from '../components/AdsRail.jsx'
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from '../components/Icons.jsx'
import { AdminAccounts } from '../components/AdminAccounts.jsx'
import { AdminUsernames } from '../components/AdminUsernames.jsx'
import { AdminAnalytics } from '../components/AdminAnalytics.jsx'
import { AdminMap } from '../components/AdminMap.jsx'
import { AdminSite } from '../components/AdminSite.jsx'
import { AdminFooter } from '../components/AdminFooter.jsx'
import { AdMark, coverOf } from '../components/AdsRail.jsx'
import {
  PeriodBar, useFounderStats, FounderOverview, UsersGrowth, Engagement, CommunitiesEvents, BusinessSkills, JobsServices,
  AdsPromotions, Finance, Geographic, SafetyStats, Platform, ReportsExports, DashboardSettings, SiteReports, Bans,
} from '../components/FounderDashboard.jsx'
import { TwoStepGate, AdminTickets, AdminVerification, AdminPolicies, AdminLimits } from '../components/Dec18.jsx'
import { AdminJourney } from '../components/AdminJourney.jsx'
import { NameBadges } from '../components/Badges.jsx'
import { AdminMailings } from '../components/AdminMailings.jsx'
import { AdminAsks } from '../components/Asks.jsx'
import { AdminNotes } from '../components/Notes.jsx'

const DAY = 24 * 3600 * 1000
const fmt = (ts) => (ts ? new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const ago = (ts) => {
  if (!ts) return 'Never'
  const d = Math.floor((Date.now() - ts) / DAY)
  return d < 1 ? 'Today' : d === 1 ? 'Yesterday' : d < 30 ? `${d} days ago` : fmt(ts)
}

const COLUMNS = [
  { id: 'name', label: 'Name' },
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Phone' },
  { id: 'city', label: 'Location' },
  { id: 'joinedAt', label: 'Joined' },
  { id: 'lastActiveAt', label: 'Last active' },
  { id: 'idVerified', label: 'ID checked' },
  { id: 'communities', label: 'Communities' },
  { id: 'posts', label: 'Posts' },
  { id: 'jobsPosted', label: 'Jobs' },
]

// The Founder Dashboard's thirteen sections (Nuel's spec, Dec 3). The
// tools that were already here live inside the section they belong to:
// Members and Usernames under Users & Growth, advert approvals under
// Advertisements, ID checks and disputes under Safety, company accounts
// under Settings.
const GROUPS = ['', 'Growth', 'Activity', 'Money', 'Trust', 'System']
const SECTIONS = [
  { id: 'overview', group: '', icon: 'home', label: 'Overview', blurb: 'The most important numbers, and what needs you today.', stats: true },
  { id: 'users', group: 'Growth', icon: 'users', label: 'Users & Growth', short: 'Users', blurb: 'Who joined, who is active, and who comes back.', stats: true,
    tools: [['stats', 'Numbers'], ['members', 'Members'], ['usernames', 'Usernames'], ['trends', 'Sign-up path'], ['emails', 'Emails']] },
  { id: 'geo', group: 'Growth', icon: 'globe', label: 'Geographic Analytics', short: 'Places', blurb: 'Where members are and where things happen.', stats: true },
  { id: 'engagement', group: 'Activity', icon: 'zap', label: 'Engagement & Content', short: 'Engagement', blurb: 'Posts, Sparks, Takes, Looms and Stashes.', stats: true },
  { id: 'community', group: 'Activity', icon: 'community', label: 'Communities & Events', short: 'Communities', blurb: 'How communities and events are doing, and tools to suspend or remove one.', stats: true,
    tools: [['stats', 'Numbers'], ['manage', 'Manage']] },
  { id: 'business', group: 'Activity', icon: 'store', label: 'Business & Skills', short: 'Business', blurb: 'How people find businesses and skilled people.', stats: true },
  { id: 'jobs', group: 'Activity', icon: 'briefcase', label: 'Jobs & Services', short: 'Jobs', blurb: 'Opportunities posted, asked about and finished.', stats: true },
  { id: 'ads', group: 'Money', icon: 'tag', label: 'Advertisements & Promotions', short: 'Ads', blurb: 'Adverts and promoted listings, counted apart.',
    tools: [['stats', 'Numbers'], ['approvals', 'Approvals']] },
  { id: 'finance', group: 'Money', icon: 'lock', label: 'Revenue & Finance', short: 'Finance', blurb: 'Founders and the developer: revenue, expenses and cash.', stats: true },
  { id: 'prices', group: 'Money', icon: 'wallet', label: 'Prices & Plans', short: 'Prices', blurb: 'What plans, adverts, promoted listings and tickets cost.' },
  { id: 'safety', group: 'Trust', icon: 'shield', label: 'Safety & Moderation', short: 'Safety', blurb: 'Reports, ID checks, disputes and possible fraud.',
    tools: [['stats', 'Numbers'], ['reports', 'Reports'], ['tickets', 'Tickets'], ['verify', 'Verification'], ['bans', 'Limits & bans'], ['deleted', 'Deleted'], ['handovers', 'Handovers'], ['ids', 'ID checks'], ['disputes', 'Job disputes']] },
  { id: 'platform', group: 'System', icon: 'trending-up', label: 'Platform Performance', short: 'Platform', blurb: 'Errors, storage and alerts.' },
  { id: 'reports', group: 'System', icon: 'file-text', label: 'Reports & Exports', short: 'Exports', blurb: 'Download the numbers as spreadsheets.', stats: true },
  { id: 'settings', group: 'System', icon: 'settings', label: 'Dashboard Settings', short: 'Settings', blurb: 'Who can see what, the audit log, and company accounts.',
    tools: [['access', 'Access & audit log'], ['site', 'Site switches'], ['alerts', 'Notifications'], ['notices', 'Notices'], ['questions', 'Questions'], ['policies', 'Policies'], ['limits', 'Limits'], ['unlocks', 'VOIDAJ Journey'], ['map', 'Map'], ['footer', 'Footer'], ['accounts', 'Company accounts']] },
]
// Old links (?tab=members and so on) still land in the right place.
const OLD_TABS = { members: ['users', 'members'], usernames: ['users', 'usernames'], analytics: ['users', 'trends'], ids: ['safety', 'ids'], disputes: ['safety', 'disputes'], accounts: ['settings', 'accounts'] }

// Admins confirm an emailed code first (two-step sign-in, Dec 18).
export default function Admin() {
  const { user } = useApp()
  return user?.isAdmin ? <TwoStepGate><AdminPage /></TwoStepGate> : <AdminPage />
}

function AdminPage() {
  const { user, loading } = useApp()
  const [users, setUsers] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [samples, setSamples] = useState(false)
  // Drawing every member at once froze the page on phones (Dec 29).
  const [most, setMost] = useState(50)
  const [sort, setSort] = useState({ by: 'joinedAt', desc: true })
  const [params, setParams] = useSearchParams()
  const asked = OLD_TABS[params.get('tab')] || [params.get('tab'), params.get('tool')]
  const tab = SECTIONS.some((s) => s.id === asked[0]) ? asked[0] : 'overview'
  const current = SECTIONS.find((s) => s.id === tab)
  const tool = current.tools?.some(([id]) => id === asked[1]) ? asked[1] : current.tools?.[0][0]
  // setTab('ids') and the like still work: old names open the right section and tool.
  const setTab = (t, sub) => {
    const [to, toTool] = OLD_TABS[t] || [t, sub]
    setParams((p) => { to !== 'overview' ? p.set('tab', to) : p.delete('tab'); toTool ? p.set('tool', toTool) : p.delete('tool'); return p }, { replace: true })
    window.scrollTo({ top: 0 })
  }
  const [filters, setFilters] = useState({ days: 30 })
  // The filters only where there are numbers: not on Members, Usernames and other tools.
  const showStats = current.tools ? tool === 'stats' : !!current.stats
  const stats = useFounderStats(filters, !!user?.isAdmin)
  const [overview, setOverview] = useState(null)
  const [enforcing, setEnforcing] = useState(null)

  useEffect(() => {
    if (!user?.isAdmin) return
    api.adminUsers().then(setUsers).catch((e) => setError(e.message))
  }, [user?.isAdmin])
  // The waiting counts show on the menu too, so they're fetched whichever
  // section is open, and again on coming back to the overview.
  useEffect(() => {
    if (!user?.isAdmin) return
    api.adminOverview().then(setOverview).catch(() => {})
  }, [user?.isAdmin, tab])

  const real = useMemo(() => (users ?? []).filter((u) => !u.sample), [users])
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase()
    const list = (samples ? users ?? [] : real).filter((u) =>
      !term || [u.name, u.handle, u.email, u.phone, u.city, u.area].join(' ').toLowerCase().includes(term))
    const text = ['name', 'email', 'phone', 'city'].includes(sort.by)
    return [...list].sort((a, b) => {
      const c = text
        ? String(a[sort.by] || '').localeCompare(String(b[sort.by] || ''))
        : Number(a[sort.by] || 0) - Number(b[sort.by] || 0)
      return sort.desc ? -c : c
    })
  }, [users, real, samples, q, sort])

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth?mode=login" replace />
  if (!user.isAdmin) {
    return (
      <div className="page admin-page">
        <div className="card ghost-card left" style={{ marginTop: 40 }}>
          <Icon name="lock" size={22} />
          <p><strong>Admins only.</strong><br />This page lists every account on VOIDAJ. Ask the VOIDAJ team if you need access.</p>
        </div>
      </div>
    )
  }

  // Remove a fake or spam account, with its posts (Nuel, Nov 27).
  const remove = async (u) => {
    if (!window.confirm(`Remove ${u.name}${u.email ? ` (${u.email})` : ''}? Their account, messages and posts are deleted. This can’t be undone.`)) return
    try {
      await api.adminRemoveUser(u.id)
      setUsers((list) => list.filter((x) => x.id !== u.id))
    } catch (e) { window.alert(e.message) }
  }

  // Suspend (reversible) and ban (removes and blocks the email and username),
  // Nuel, Dec 3.
  const unsuspend = async (u) => {
      if (!window.confirm(`Lift ${u.name}’s suspension? They can sign in again and their posts, takes and jobs come back.`)) return
      try { await api.adminUnsuspend(u.id); setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, suspended: false, suspendedReason: '' } : x))) } catch (e) { window.alert(e.message) }
  }
  const ban = async (u) => {
    const reason = window.prompt(`Ban ${u.name}? Their account is removed, and ${u.email || 'their email'} and ${u.handle || 'their username'} can’t be used again. You can lift the ban later under Safety → Limits & bans.\n\nReason (only admins see this):`, '')
    if (reason === null) return
    try { await api.adminBan(u.id, reason); setUsers((list) => list.filter((x) => x.id !== u.id)) } catch (e) { window.alert(e.message) }
  }

  const toggleSort = (by) => setSort((s) => (s.by === by ? { by, desc: !s.desc } : { by, desc: true }))

  const waiting = overview?.waiting || {}
  const badge = { ads: waiting.ads, safety: (waiting.ids || 0) + (waiting.disputes || 0) + (waiting.reports || 0) + (waiting.handovers || 0) + (waiting.tickets || 0), tickets: waiting.tickets, handovers: waiting.handovers, ids: waiting.ids, disputes: waiting.disputes, approvals: waiting.ads, reports: waiting.reports }

  return (
    <div className="page admin-page adm">
      <aside className="adm-side" aria-label="Admin sections">
        <div className="adm-brand"><span className="adm-brand-mark"><Icon name="shield" size={16} /></span><b>Founder Dashboard</b></div>
        {GROUPS.map((g) => (
          <div key={g} className="adm-group">
            {g && <span className="adm-group-label">{g}</span>}
            {SECTIONS.filter((s) => s.group === g).map((s) => (
              <button key={s.id} type="button" className={`adm-link${tab === s.id ? ' on' : ''}`} aria-current={tab === s.id ? 'page' : undefined} onClick={() => setTab(s.id)}>
                <Icon name={s.icon} size={16} /><span>{s.label}</span>
                {badge[s.id] > 0 && <b className="adm-count">{badge[s.id]}</b>}
              </button>
            ))}
          </div>
        ))}
      </aside>

      <main className="adm-main">
        <header className="adm-head">
          <div>
            <span className="adm-crumb">Founder Dashboard{stats.data && showStats ? ` · ${stats.data.period.label}` : ''}</span>
            <h1>{current.label}</h1>
            <p className="meta-dim">{current.blurb}</p>
          </div>
          {tab === 'users' && tool === 'members' && <a href={api.adminUsersCsvUrl} className="btn primary small" download><Icon name="arrow-down" size={14} /> Download CSV</a>}
        </header>

        <nav className="adm-chips" aria-label="Admin sections">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" className={tab === s.id ? 'on' : ''} aria-current={tab === s.id ? 'page' : undefined} onClick={() => setTab(s.id)}>
              <Icon name={s.icon} size={14} /> {s.short || s.label}
              {badge[s.id] > 0 && <b className="adm-count">{badge[s.id]}</b>}
            </button>
          ))}
        </nav>

        {current.tools && (
          <div className="seg fd-tools" role="tablist" aria-label={`${current.label} tools`}>
            {current.tools.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tool === id} className={tool === id ? 'on' : ''} onClick={() => setTab(tab, id)}>
                {label}{badge[id] > 0 && <b className="adm-count">{badge[id]}</b>}
              </button>
            ))}
          </div>
        )}
        {showStats && tab !== 'reports' && <PeriodBar value={filters} onChange={setFilters} countries={stats.data?.users.byCountry || []} />}
        {tab === 'reports' && <PeriodBar value={filters} onChange={setFilters} countries={stats.data?.users.byCountry || []} />}

      {tab === 'overview' ? <><FounderOverview state={stats} go={setTab} /><AdminOverview users={users} real={real} overview={overview} go={setTab} /></>
        : tab === 'users' && tool === 'stats' ? <UsersGrowth state={stats} />
        : tab === 'users' && tool === 'usernames' ? <AdminUsernames />
        : tab === 'users' && tool === 'trends' ? <AdminAnalytics />
        : tab === 'users' && tool === 'emails' ? <AdminMailings />
        : tab === 'geo' ? <Geographic state={stats} />
        : tab === 'engagement' ? <Engagement state={stats} />
        : tab === 'community' ? (tool === 'manage' ? <AdminManage /> : <CommunitiesEvents state={stats} />)
        : tab === 'business' ? <BusinessSkills state={stats} />
        : tab === 'jobs' ? <JobsServices state={stats} />
        : tab === 'ads' ? (tool === 'approvals' ? <AdminAds /> : <AdsPromotions state={stats} />)
        : tab === 'finance' ? <Finance filters={filters} founder={!!stats.data?.founder} seesMoney={!!stats.data?.seesMoney} />
        : tab === 'prices' ? <AdminPrices />
        : tab === 'safety' ? (tool === 'tickets' ? <AdminTickets /> : tool === 'deleted' ? <AdminDeleted /> : tool === 'handovers' ? <AdminHandovers /> : tool === 'verify' ? <AdminVerification /> : tool === 'reports' ? <SiteReports /> : tool === 'bans' ? <Bans /> : tool === 'ids' ? <AdminIdChecks /> : tool === 'disputes' ? <AdminDisputes /> : <SafetyStats state={stats} />)
        : tab === 'platform' ? <Platform />
        : tab === 'reports' ? <ReportsExports filters={filters} founder={!!stats.data?.seesMoney} label={stats.data?.period.label} />
        : tab === 'settings' ? (tool === 'accounts' ? <AdminAccounts /> : tool === 'map' ? <AdminMap /> : tool === 'site' ? <AdminSite /> : tool === 'alerts' ? <AdminAlerts /> : tool === 'notices' ? <AdminNotes /> : tool === 'questions' ? <AdminAsks /> : tool === 'footer' ? <AdminFooter /> : tool === 'policies' ? <AdminPolicies founder={!!stats.data?.founder} /> : tool === 'limits' ? <AdminLimits /> : tool === 'unlocks' ? <AdminJourney /> : <DashboardSettings />)
        : <>

      <div className="admin-tools">
        <form className="search-pill" role="search" onSubmit={(e) => e.preventDefault()}>
          <Icon name="search" size={16} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, phone, area…" aria-label="Search accounts" />
        </form>
        <label className="admin-check">
          <input type="checkbox" checked={samples} onChange={(e) => setSamples(e.target.checked)} /> Show sample accounts
        </label>
        <span className="meta-dim">{shown.length} {shown.length === 1 ? 'account' : 'accounts'}</span>
      </div>

      {error && <p className="auth-error">{error}</p>}
      {users === null && !error ? <p className="meta-dim">Loading accounts…</p> : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c.id} aria-sort={sort.by === c.id ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                    <button type="button" onClick={() => toggleSort(c.id)}>
                      {c.label} {sort.by === c.id && <Icon name={sort.desc ? 'arrow-down' : 'arrow-up'} size={12} />}
                    </button>
                  </th>
                ))}
                <th><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, most).map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link to={`/profile/${u.id}`} className="admin-name">{u.name}</Link>
                    <span className="meta-dim">{u.handle}{u.sample && ' · sample'}{u.admin && ' · admin'}{!u.onboarded && ' · didn’t finish sign-up'}</span>
                    {u.suspended && <span className="adm-suspended" title={u.suspendedReason || ''}>Suspended</span>}
                    {u.paused && <span className="adm-suspended">{u.leaving ? 'Leaving' : 'Paused'}</span>}
                  </td>
                  <td>{u.email ? <a href={`mailto:${u.email}`}>{u.email}</a> : '—'}</td>
                  <td>{u.phone || '—'}</td>
                  <td>{[u.area, u.city].filter(Boolean).join(', ') || '—'}</td>
                  <td>{fmt(u.joinedAt)}</td>
                  <td>{ago(u.lastActiveAt)}</td>
                  <td>{u.idVerified ? <span className="verified-tag"><Icon name="badge-check" size={12} /> Yes</span> : 'No'}</td>
                  <td className="num">{u.communities}</td>
                  <td className="num">{u.posts}</td>
                  <td className="num">{u.jobsPosted}</td>
                  <td>{!u.admin && u.id !== user.id && (
                    <span className="adm-acts">
                      <button type="button" className="link-btn" onClick={() => (u.suspended ? unsuspend(u) : setEnforcing(u))} aria-label={`${u.suspended ? 'Lift suspension for' : 'Warn, limit or suspend'} ${u.name}`}>
                        <Icon name={u.suspended ? 'check' : 'shield'} size={13} /> {u.suspended ? 'Unsuspend' : 'Warn or limit'}
                      </button>
                      <button type="button" className="link-btn danger" onClick={() => ban(u)} aria-label={`Ban ${u.name}`}>
                        <Icon name="x" size={13} /> Ban
                      </button>
                      <button type="button" className="link-btn danger" onClick={() => remove(u)} aria-label={`Remove ${u.name}`}>
                        <Icon name="trash" size={13} /> Remove
                      </button>
                    </span>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="adm-member-cards">
            {shown.slice(0, most).map((u) => (
              <li key={u.id}>
                <span className="adm-avatar" style={{ '--c': u.color || 'var(--brand)' }}>{u.photo ? <img src={u.photo} alt="" /> : (u.name || '?')[0]}</span>
                <span className="adm-member-main">
                  <Link to={`/profile/${u.id}`} className="admin-name">{u.name}<NameBadges user={u} size={13} /></Link>
                  <span className="meta-dim">{u.handle}{u.admin && ' · admin'}{u.sample && ' · sample'}{!u.onboarded && ' · didn’t finish sign-up'}{u.suspended && ' · suspended'}{u.paused && (u.leaving ? ' · leaving' : ' · paused')}</span>
                  <span className="meta-dim">{u.email || u.phone || 'No contact'}{(u.area || u.city) && ` · ${[u.area, u.city].filter(Boolean).join(', ')}`}</span>
                  <span className="adm-member-meta">Joined {fmt(u.joinedAt)} · active {ago(u.lastActiveAt).toLowerCase()} · {u.posts} posts</span>
                </span>
                {!u.admin && u.id !== user.id && (
                  <span className="adm-card-acts">
                    <button type="button" className="adm-remove" onClick={() => (u.suspended ? unsuspend(u) : setEnforcing(u))} aria-label={`${u.suspended ? 'Lift suspension for' : 'Warn, limit or suspend'} ${u.name}`} title={u.suspended ? 'Unsuspend' : 'Warn or limit'}><Icon name={u.suspended ? 'check' : 'shield'} size={15} /></button>
                    <button type="button" className="adm-remove" onClick={() => ban(u)} aria-label={`Ban ${u.name}`} title="Ban"><Icon name="x" size={15} /></button>
                    <button type="button" className="adm-remove" onClick={() => remove(u)} aria-label={`Remove ${u.name}`} title="Remove"><Icon name="trash" size={15} /></button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {shown.length > most && <button type="button" className="btn ghost small" onClick={() => setMost(most + 100)}>Show more ({most} of {shown.length})</button>}
        </div>
      )}
      </>}
      {enforcing && <EnforceDialog user={enforcing} onClose={() => setEnforcing(null)} onSuspended={(reason) => setUsers((list) => list.map((x) => (x.id === enforcing.id ? { ...x, suspended: true, suspendedReason: reason } : x)))} />}
      </main>
    </div>
  )
}

// Under the overview's numbers: what needs an admin today, and the people.
function AdminOverview({ users, real, overview, go }) {
  const w = overview?.waiting || {}
  const tasks = [
    { id: 'ids', icon: 'badge-check', n: w.ids, one: 'ID check to look at', many: 'ID checks to look at' },
    { id: 'safety', tool: 'handovers', icon: 'user-check', n: w.handovers, one: 'handover to look at', many: 'handovers to look at' },
    { id: 'ads', tool: 'approvals', icon: 'tag', n: w.ads, one: 'advert waiting for approval', many: 'adverts waiting for approval' },
    { id: 'disputes', icon: 'flag', n: w.disputes, one: 'job dispute or payment check', many: 'job disputes and payment checks' },
    { id: 'safety', tool: 'reports', icon: 'flag', n: w.reports, one: 'report on a job or person', many: 'reports on jobs and people' },
    { id: 'safety', tool: 'tickets', icon: 'mail', n: w.tickets, one: 'problem report or message to answer', many: 'problem reports and messages to answer' },
  ]
  const open = tasks.filter((t) => t.n > 0)
  const newest = [...real].sort((a, b) => (b.joinedAt || 0) - (a.joinedAt || 0)).slice(0, 6)
  const busiest = [...real].sort((a, b) => (b.posts + b.communities) - (a.posts + a.communities)).filter((u) => u.posts + u.communities > 0).slice(0, 5)

  return (
    <div className="adm-overview fd-overview-more">
      <section className="card adm-panel adm-todo">
        <h2><Icon name="bell" size={16} /> Needs you</h2>
        {!overview ? <p className="meta-dim">Checking…</p> : open.length ? (
          <ul>
            {open.map((t) => (
              <li key={`${t.id}-${t.tool || ''}`}>
                <button type="button" onClick={() => go(t.id, t.tool)}>
                  <span className="adm-todo-icon"><Icon name={t.icon} size={16} /></span>
                  <span><b>{t.n}</b> {t.n === 1 ? t.one : t.many}</span>
                  <Icon name="chevron-right" size={16} />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="adm-clear"><Icon name="check" size={16} /> All clear. Nothing is waiting for an admin.</p>}
      </section>

      <section className="card adm-panel adm-people">
        <h2><Icon name="user-plus" size={16} /> Newest members <button type="button" className="link-btn" onClick={() => go('members')}>See all</button></h2>
        <ul>
          {newest.map((u) => (
            <li key={u.id}>
              <span className="adm-avatar" style={{ '--c': u.color || 'var(--brand)' }}>{u.photo ? <img src={u.photo} alt="" /> : (u.name || '?')[0]}</span>
              <span><Link to={`/profile/${u.id}`} className="admin-name">{u.name}</Link><span className="meta-dim">{[u.city, ago(u.joinedAt)].filter(Boolean).join(' · ')}</span></span>
            </li>
          ))}
          {users !== null && !newest.length && <li className="meta-dim">No members yet.</li>}
        </ul>
      </section>

      {busiest.length > 0 && (
        <section className="card adm-panel adm-people">
          <h2><Icon name="flame" size={16} /> Most involved</h2>
          <ul>
            {busiest.map((u) => (
              <li key={u.id}>
                <span className="adm-avatar" style={{ '--c': u.color || 'var(--brand)' }}>{u.photo ? <img src={u.photo} alt="" /> : (u.name || '?')[0]}</span>
                <span><Link to={`/profile/${u.id}`} className="admin-name">{u.name}</Link><span className="meta-dim">{u.posts} posts · {u.communities} communities</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

// Problems reported on Quick Jobs (server/jobs-flow.js), and the payment
// checks that need a look (server/job-safety.js). Opening a dispute shows
// both accounts, the photos and the job's record; deciding it pays the
// worker in full or in part, or cancels with nothing owed.
const KIND = { not_done: 'Work not done', poor_quality: 'Poor quality', no_show: 'No-show', not_paid: 'Not paid', damage: 'Damage or theft', off_platform: 'Asked to pay outside VOIDAJ', other: 'Other' }
const FLAG = { code_twice: 'Discount code paid with twice', same_person: 'Same person on both sides', shared_connection: 'Same internet connection', shared_bank: 'Bank account on two accounts', shared_card: 'Card on two accounts', name_mismatch: 'Bank name doesn’t match', chargeback: 'Chargeback', paid_twice: 'Job paid twice', overpaid: 'Refund needed', sold_out: 'Refund a ticket' }
const day = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function DisputeDetail({ id, onDone }) {
  const [d, setD] = useState(null)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [unfounded, setUnfounded] = useState(false)
  const [noShow, setNoShow] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { api.adminDispute(id).then(setD).catch((e) => setMsg(e.message)) }, [id])
  if (!d) return <p className="meta-dim">{msg || 'Loading…'}</p>
  const decide = async (outcome) => {
    setMsg('')
    try {
      const r = await api.resolveDispute(id, { outcome, amount, note, unfounded, noShow })
      if (r.warning) window.alert(r.warning)
      onDone()
    } catch (e) { setMsg(e.message) }
  }
  const open = d.disputeStatus === 'open'
  return (
    <div className="admin-dispute-detail">
      <p><b>{d.byRole === 'poster' ? d.poster?.name : d.worker?.name}</b> ({d.byRole}) · {KIND[d.category] || d.category}: “{d.reason}”</p>
      <p>{d.response ? <><b>Answer:</b> “{d.response}”</> : <span className="meta-dim">No answer yet (due {day(d.respondBy)})</span>}</p>
      {d.agreement && <p className="meta-dim">Agreed: {d.agreement.price}{d.agreement.terms ? ` · ${d.agreement.terms}` : ''} · sent back {d.agreement.changeRounds}×</p>}
      {d.payments.map((p) => <p key={p.id} className="meta-dim">{p.kind}: {p.label} · {p.status}{p.chargeback ? ` · chargeback ${p.chargeback}` : ''}</p>)}
      {d.photos.length > 0 && <div className="job-photos"><div>{d.photos.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer" title={p.purpose}><img src={p.url} alt={p.purpose} /></a>)}</div></div>}
      <details><summary>Job record ({d.events.length})</summary>
        <ul className="admin-events">{d.events.map((e, i) => <li key={i}>{day(e.at)} · <b>{e.by}</b> · {e.action}{e.detail ? ` (${e.detail})` : ''}{e.ip ? ` · ${e.ip}` : ''}</li>)}</ul>
      </details>
      {open && (
        <div className="admin-decide">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to both (optional)" maxLength={600} />
          <label className="check-row"><input type="checkbox" checked={unfounded} onChange={(e) => setUnfounded(e.target.checked)} /> The report was made up</label>
          <label className="check-row"><input type="checkbox" checked={noShow} onChange={(e) => setNoShow(e.target.checked)} /> Count a no-show against the worker</label>
          <span className="composer-foot">
            <button className="btn ghost small" onClick={() => decide('cancel')}>Cancel, nothing owed</button>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Part, e.g. 10,000" maxLength={20} style={{ width: 130 }} />
            <button className="btn ghost small" disabled={!amount} onClick={() => decide('pay_part')}>Pay part</button>
            <button className="btn primary small" onClick={() => decide('pay_full')}>Pay in full</button>
          </span>
        </div>
      )}
      {msg && <p className="auth-error" role="alert">{msg}</p>}
    </div>
  )
}

function AdminDisputes() {
  const [list, setList] = useState(null)
  const [flags, setFlags] = useState([])
  const [openId, setOpenId] = useState('')
  const load = () => {
    api.adminDisputes().then(setList).catch(() => setList([]))
    api.adminFlags().then(setFlags).catch(() => setFlags([]))
  }
  useEffect(() => { load() }, [])
  if (!list) return <p className="meta-dim">Loading…</p>
  return (
    <div className="stack">
      {flags.length > 0 && (
        <div className="card admin-dispute">
          <b><Icon name="shield" size={15} /> Payment checks ({flags.length})</b>
          <ul className="admin-flags">
            {flags.map((f) => (
              <li key={f.id}>
                <span><b>{FLAG[f.kind] || f.kind}</b> · {f.user?.name}{f.other ? ` and ${f.other.name}` : ''}{f.jobId ? <> · <Link to={`/jobs?job=${f.jobId}`}>job</Link></> : ''}<em className="meta-dim"> {f.detail}</em></span>
                <button className="btn ghost small" onClick={async () => { await api.clearFlag(f.id); load() }}>Looked at it</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!list.length && <p className="meta-dim empty-note">No job disputes.</p>}
      {list.map((d) => (
        <div key={d.id} className="card admin-dispute">
          <b><Link to={`/jobs?job=${d.jobId}`}>{d.jobTitle}</Link></b>
          <p>{KIND[d.category] || 'Other'}: “{d.reason}”</p>
          <em className="meta-dim">Raised by {d.by?.name} · {day(d.at)} · {d.status === 'open' ? (d.answered ? 'answered' : `answer due ${day(d.respondBy)}`) : `decided: ${d.outcome || 'closed'}`}</em>
          <span className="composer-foot"><button className="btn ghost small" onClick={() => setOpenId(openId === d.id ? '' : d.id)}>{openId === d.id ? 'Close' : d.status === 'open' ? 'Look at it' : 'Details'}</button></span>
          {openId === d.id && <DisputeDetail id={d.id} onDone={() => { setOpenId(''); load() }} />}
        </div>
      ))}
    </div>
  )
}

// ID checks waiting for a person to look at them (server/id-checks.js).
// Compare the selfie with the ID photo and the name with the account;
// deciding deletes both photos.
const REJECT_REASONS = [
  'We couldn’t see your face clearly. Record again in good light.',
  'You didn’t look up, down, left and right. Record again and follow the arrows.',
  'The photo is blurry or cut off. Please retake it with all four corners showing.',
  'The face in the selfie doesn’t match the ID.',
  'The name on the ID doesn’t match the name you typed.',
  'This ID has expired.',
]
function AdminIdChecks() {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [reasons, setReasons] = useState({})
  const [busy, setBusy] = useState('')
  const load = () => api.adminVerifications().then(setList).catch((e) => { setError(e.message); setList([]) })
  useEffect(() => { load() }, [])
  if (!list) return <p className="meta-dim">Loading…</p>
  const decide = async (c, decision) => {
    setBusy(c.id); setError('')
    try { await api.decideVerification(c.id, decision, reasons[c.id] || ''); await load() } catch (e) { setError(e.message) }
    setBusy('')
  }
  const pending = list.filter((c) => c.status === 'pending')
  const done = list.filter((c) => c.status !== 'pending')
  return (
    <div className="stack">
      {error && <p className="auth-error">{error}</p>}
      <p className="meta-dim" style={{ marginTop: 12 }}>{pending.length ? `${pending.length} waiting.` : 'Nothing waiting.'} Watch the video: a real face that looks up, down, left and right (and matches their profile photo if they have one). The video is deleted when you decide.</p>
      {pending.map((c) => (
        <div key={c.id} className="card admin-idcheck">
          <div className="admin-idcheck-head">
            <b>{c.user?.name || 'Unknown'}</b>
            <span className="meta-dim">{c.user?.email} · {c.docLabel} · sent {fmt(c.submittedAt)}{c.user?.birthDate ? ` · born ${c.user.birthDate}` : ''}</span>
            <span>{c.docType === 'liveness' ? 'Name (as typed)' : 'Name on ID (as typed)'}: <b>{c.legalName}</b></span>
          </div>
          {c.docType === 'liveness' ? (
            // Liveness video (Nuel, Dec 20): a real face turning up, down, left
            // and right, and matching their profile photo.
            <div className="admin-idcheck-photos">
              {c.selfie ? <video className="adm-liveness" src={c.selfie} controls playsInline /> : <p className="meta-dim">Video missing.</p>}
              {c.user?.photo && <img src={c.user.photo} alt="Their profile photo" />}
            </div>
          ) : (
            <div className="admin-idcheck-photos">
              <a href={c.document} target="_blank" rel="noreferrer"><img src={c.document} alt="ID document" /></a>
              <a href={c.selfie} target="_blank" rel="noreferrer"><img src={c.selfie} alt="Selfie with ID" /></a>
            </div>
          )}
          <select className="job-select" value={reasons[c.id] || ''} onChange={(e) => setReasons((r) => ({ ...r, [c.id]: e.target.value }))}>
            <option value="">Reason if rejecting…</option>
            {REJECT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <span className="composer-foot">
            <button className="btn ghost small" disabled={busy === c.id || !reasons[c.id]} onClick={() => decide(c, 'reject')}>Reject</button>
            <button className="btn primary small" disabled={busy === c.id} onClick={() => decide(c, 'approve')}><Icon name="check" size={14} /> Approve</button>
          </span>
        </div>
      ))}
      {done.length > 0 && <h3 className="admin-sub">Decided</h3>}
      {done.map((c) => (
        <div key={c.id} className="card admin-dispute">
          <b>{c.user?.name} <span className={c.status === 'approved' ? 'verified-tag' : 'meta-dim'}>{c.status}</span></b>
          <em className="meta-dim">{c.docLabel} · {fmt(c.reviewedAt)}{c.reviewer ? ` by ${c.reviewer.name}` : ''}{c.reason ? ` · “${c.reason}”` : ''}</em>
          {c.status === 'approved' && c.user && (
            <span className="composer-foot"><button className="btn ghost small" onClick={async () => { if (confirm(`Remove ${c.user.name}'s ID checked badge?`)) { await api.revokeVerification(c.user.id); load() } }}>Remove badge</button></span>
          )}
        </div>
      ))}
    </div>
  )
}

// Advert requests waiting for a person to look at them (server/ads.js).
// Shown the way they'll appear in the Adverts panel. Deciding emails the
// advertiser.
const AD_REJECT = [
  'We can’t advertise this kind of business on VOIDAJ.',
  'The picture or text isn’t suitable. Please change it and send it again.',
  'We couldn’t tell what the business offers. Please add a clearer line.',
  'We couldn’t reach you on the contact details given.',
]
function AdminAds() {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState({})
  const [busy, setBusy] = useState('')
  const [days, setDays] = useState({})
  const load = () => api.adminAds().then(setList).catch((e) => { setError(e.message); setList([]) })
  useEffect(() => { load() }, [])
  if (!list) return <p className="meta-dim">Loading…</p>
  const decide = async (a, decision, free) => {
    setBusy(a.id); setError('')
    try { await api.decideAd(a.id, decision, notes[a.id] || '', decision === 'approve' ? Number(days[a.id] || (a.status === 'paused' ? 0 : a.days || 30)) || undefined : undefined, free); await load() } catch (e) { setError(e.message) }
    setBusy('')
  }
  const remove = async (a) => {
    if (!window.confirm(`Delete the advert for ${a.businessName}? It can’t be brought back.`)) return
    setBusy(a.id); setError('')
    try { await api.deleteAd(a.id); await load() } catch (e) { setError(e.message) }
    setBusy('')
  }
  const runFor = (a) => (
    <label className="meta-dim ad-run">Runs for
      <select className="job-select" value={days[a.id] || (a.status === 'paused' ? '' : a.days || 30)} onChange={(e) => setDays((d) => ({ ...d, [a.id]: e.target.value }))}>
        {a.status === 'paused' && <option value="">the rest of its time</option>}
        {[...new Set([7, 14, 30, 60, 90, a.days || 30])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n} days</option>)}
      </select>
    </label>
  )
  const ends = (a) => (a.endsAt ? (a.endsAt > Date.now() ? ` · ends ${fmt(a.endsAt)}` : ` · ended ${fmt(a.endsAt)}`) : '')
  const pending = list.filter((a) => a.status === 'pending')
  const rest = list.filter((a) => a.status !== 'pending')
  return (
    <div className="stack">
      {error && <p className="auth-error">{error}</p>}
      <p className="meta-dim" style={{ marginTop: 12 }}>{pending.length ? `${pending.length} waiting.` : 'Nothing waiting.'} Approving emails the advertiser. If the advert has a price, it goes live once they’ve paid.</p>
      {pending.map((a) => (
        <div key={a.id} className="card admin-idcheck">
          <div className="admin-idcheck-head">
            <b>{a.businessName}</b>
            <span className="meta-dim">{a.owner?.name} · {a.contactEmail}{a.phone ? ` · ${a.phone}` : ''} · sent {fmt(a.createdAt)}</span>
            <span className="meta-dim"><b>{a.days || 30} days</b> · {adWhere(a)} · {a.price ? money(a.price, a.currency) : 'Free'}{a.size ? ` · ${a.size} size` : ''}</span>
            {a.details && <span className="meta-dim">“{a.details}”</span>}
            {a.link && <span className="meta-dim">Link: <a href={a.link} target="_blank" rel="noreferrer">{a.link}</a></span>}
          </div>
          <div className="ad2" style={{ '--accent': a.accent, maxWidth: 260 }}>
            <span className="ad2-cover" style={coverOf(a) ? { '--img': `url(${coverOf(a)})` } : undefined}><span className="ad2-tag">Advert</span></span>
            <span className="ad2-body"><AdMark ad={a} size={40} /><strong>{a.businessName}</strong><span className="ad2-line">{a.tagline}</span><span className="ad2-cta">{a.ctaLabel}</span></span>
          </div>
          <select className="job-select" value={notes[a.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [a.id]: e.target.value }))}>
            <option value="">Reason if rejecting…</option>
            {AD_REJECT.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          {runFor(a)}
          <span className="composer-foot">
            <button className="btn ghost small" disabled={busy === a.id || !notes[a.id]} onClick={() => decide(a, 'reject')}>Reject</button>
            {a.price > 0 && !a.paid && <button className="btn ghost small" disabled={busy === a.id} onClick={() => decide(a, 'approve', true)}>Approve free</button>}
            <button className="btn primary small" disabled={busy === a.id} onClick={() => decide(a, 'approve')}><Icon name="check" size={14} /> {a.price > 0 && !a.paid ? 'Approve, then they pay' : 'Approve'}</button>
          </span>
        </div>
      ))}
      {rest.length > 0 && <h3 className="admin-sub">Everything else</h3>}
      {rest.map((a) => (
        <div key={a.id} className="card admin-dispute">
          <b>{a.businessName} <span className={a.status === 'live' && !(a.endsAt && a.endsAt < Date.now()) ? 'verified-tag' : 'meta-dim'}>{a.status === 'live' && a.endsAt && a.endsAt < Date.now() ? 'ended' : a.status === 'approved' ? 'waiting for payment' : a.status}</span></b>
          <em className="meta-dim">{a.owner?.name || 'Example'} · {adWhere(a)}{a.price ? ` · ${money(a.price, a.currency)}${a.paid ? ' paid' : ''}` : ''}{ends(a)}{a.reviewNote ? ` · “${a.reviewNote}”` : ''}</em>
          {(a.status === 'paused' || (a.endsAt && a.endsAt < Date.now())) && runFor(a)}
          <span className="composer-foot">
            {a.status === 'approved' && <button className="btn ghost small" disabled={busy === a.id} onClick={() => decide(a, 'approve', true)}>Let it run free</button>}
            {a.status === 'live' && !(a.endsAt && a.endsAt < Date.now()) && <button className="btn ghost small" disabled={busy === a.id} onClick={() => decide(a, 'pause')}>Take down</button>}
            {(a.status === 'paused' || (a.status === 'live' && a.endsAt && a.endsAt < Date.now())) && <button className="btn ghost small" disabled={busy === a.id} onClick={() => decide(a, 'approve')}>Put back</button>}
            <button className="btn ghost small danger" disabled={busy === a.id} onClick={() => remove(a)}><Icon name="trash" size={13} /> Delete</button>
          </span>
        </div>
      ))}
    </div>
  )
}
