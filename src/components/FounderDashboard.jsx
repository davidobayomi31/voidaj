// ── The Founder Dashboard's sections (Nuel's spec, Dec 3) ────────────
// Each section reads the same numbers (server/founder.js) for the chosen
// period and place, and compares them with the period before. Money only
// shows for founders. Where something isn't measured yet the page says
// so instead of showing a made-up number.
import { EnforcementLog } from './AdminCare.jsx'
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { countryName } from '../countries.js'

const naira = (n, currency = 'NGN') => {
  try { return new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n || 0) } catch { return `${currency} ${Math.round(n || 0).toLocaleString()}` }
}
const n0 = (v) => (v == null ? '—' : Number(v).toLocaleString())
const bytes = (b) => (b == null ? '—' : b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`)
const LABELS = {
  user_registered: 'Signed up', post_published: 'Posts', spark_created: 'Sparks', take_created: 'Takes', loom_created: 'Looms',
  stash_created: 'Stashes', community_joined: 'Joined a community', event_registered: 'Event RSVPs', job_inquiry: 'Job inquiries',
  report_submitted: 'Reports', ad_requested: 'Advert requests', promotion_purchased: 'Promotions', business_viewed: 'Business views',
  content_viewed: 'Post views', ad_impression: 'Advert views', ad_click: 'Advert taps', map_interaction: 'Map use', server_error: 'Server errors',
}

// ── Filters: Today, 7, 30, 90 days or a custom range, and a place ──
export const PERIODS = [{ days: 1, label: 'Today' }, { days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }]
export function PeriodBar({ value, onChange, countries = [] }) {
  const custom = !!value.from
  const [from, setFrom] = useState(value.from || '')
  const [to, setTo] = useState(value.to || '')
  const [open, setOpen] = useState(custom)
  return (
    <div className="fd-filters" role="group" aria-label="Period and place">
      <div className="fd-periods">
        {PERIODS.map((p) => (
          <button key={p.days} type="button" className={!custom && value.days === p.days ? 'on' : ''} aria-pressed={!custom && value.days === p.days}
            onClick={() => { setOpen(false); onChange({ days: p.days, country: value.country, city: value.city }) }}>{p.label}</button>
        ))}
        <button type="button" className={custom || open ? 'on' : ''} aria-pressed={custom} onClick={() => setOpen((o) => !o)}><Icon name="calendar" size={13} /> Custom</button>
      </div>
      {open && (
        <form className="fd-range" onSubmit={(e) => { e.preventDefault(); if (from && to && from <= to) onChange({ from, to, country: value.country, city: value.city }) }}>
          <label>From <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          <button className="btn small primary" disabled={!from || !to || from > to}>Apply</button>
        </form>
      )}
      <div className="fd-place">
        <select value={value.country || ''} onChange={(e) => onChange({ ...value, country: e.target.value, city: '' })} aria-label="Country">
          <option value="">All countries</option>
          {countries.map((c) => <option key={c.label} value={c.label}>{countryName(c.label) || c.label}</option>)}
        </select>
        <input value={value.city || ''} onChange={(e) => onChange({ ...value, city: e.target.value })} placeholder="Any city or state" aria-label="City or state" />
      </div>
    </div>
  )
}

// The numbers for the current filters, shared by every section.
export function useFounderStats(filters, enabled = true) {
  const [state, setState] = useState({ data: null, error: '' })
  const key = JSON.stringify(filters)
  useEffect(() => {
    if (!enabled) return
    let live = true
    setState((s) => ({ ...s, error: '' }))
    // A typed city waits a moment so each key press isn't a request.
    const t = setTimeout(() => api.founderStats(filters).then((data) => live && setState({ data, error: '' })).catch((e) => live && setState({ data: null, error: e.message })), filters.city ? 400 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [key, enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

// ── Building blocks ──
function Change({ c }) {
  if (!c || c.change == null) return c && c.previous === 0 && c.value > 0 ? <em className="fd-change up">new</em> : null
  const up = c.change > 0
  return <em className={`fd-change ${c.change === 0 ? '' : up ? 'up' : 'down'}`}>{c.change === 0 ? 'no change' : `${up ? '▲' : '▼'} ${Math.abs(c.change)}%`}</em>
}
export function Card({ label, value, sub, compare: c, money, lead, icon, onClick }) {
  const v = c ? c.value : value
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} className={`adm-kpi fd-card${lead ? ' adm-lead' : ''}${onClick ? ' fd-click' : ''}`} onClick={onClick}>
      <span>{icon && <Icon name={icon} size={13} />} {label}</span>
      <b>{v == null ? '—' : money ? naira(v) : typeof v === 'string' ? v : n0(v)}</b>
      <em>{c && <Change c={c} />}{c && c.previous != null && <span className="fd-prev"> vs {money ? naira(c.previous) : n0(c.previous)} before</span>}{sub && <span className="fd-sub">{sub}</span>}</em>
    </Tag>
  )
}
function Cards({ children }) { return <section className="adm-kpis fd-cards">{children}</section> }
function Panel({ title, icon, children, wide, note }) {
  return (
    <section className={`card adm-panel fd-panel${wide ? ' wide' : ''}`}>
      <h2>{icon && <Icon name={icon} size={16} />} {title}</h2>
      {children}
      {note && <p className="fd-note">{note}</p>}
    </section>
  )
}
export function Bars({ series, label }) {
  if (!series?.length) return <p className="meta-dim">Nothing yet.</p>
  const top = Math.max(1, ...series.map((d) => d.count))
  const total = series.reduce((a, d) => a + d.count, 0)
  const step = Math.ceil(series.length / 10)
  return (
    <>
      <p className="meta-dim fd-total">{total.toLocaleString()} in all</p>
      <div className="adm-bars fd-bars" role="img" aria-label={`${label}: ${series.map((d) => `${d.date} ${d.count}`).join(', ')}`}>
        {series.map((d, i) => (
          <span key={d.date} className="adm-bar" title={`${new Date(d.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${d.count}`}>
            <i style={{ height: `${Math.max(3, (d.count / top) * 100)}%` }} className={d.count ? '' : 'zero'} />
            <em>{i % step === 0 ? new Date(d.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</em>
          </span>
        ))}
      </div>
    </>
  )
}
export function TallyList({ rows, empty = 'Nothing yet.', format = (l) => l }) {
  if (!rows?.length) return <p className="meta-dim">{empty}</p>
  const top = Math.max(1, ...rows.map((r) => r.count))
  return (
    <ul className="fd-tally">
      {rows.map((r) => (
        <li key={r.label}><span className="fd-tally-label">{format(r.label)}</span><span className="fd-tally-bar"><i style={{ width: `${(r.count / top) * 100}%` }} /></span><b>{r.count.toLocaleString()}</b></li>
      ))}
    </ul>
  )
}
const Pending = ({ text }) => <p className="fd-note"><Icon name="clock" size={13} /> {text}</p>
function Loading({ state }) {
  if (state.error) return <p className="auth-error">{state.error}</p>
  return <p className="meta-dim">Loading the numbers…</p>
}

// ── 1. Overview ──
export function FounderOverview({ state, go }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const o = s.overview, m = s.money
  return (
    <>
      <Cards>
        <Card lead label="Total registered users" value={o.totalUsers} icon="users" sub={`${n0(s.users.newToday)} joined today`} onClick={() => go('users')} />
        <Card label="Daily active users" value={o.dailyActive} sub="did something in the last 24 hours" onClick={() => go('users')} />
        <Card label="Monthly active users" value={o.monthlyActive} sub="in the last 30 days" onClick={() => go('users')} />
        <Card label="New registrations" compare={o.newRegistrations} onClick={() => go('users')} />
        <Card label="Total posts" value={o.totalPosts} sub={`${n0(o.postsInPeriod.value)} in this period`} onClick={() => go('engagement')} />
        <Card label="Active communities" value={o.activeCommunities} sub="posts or new members in this period" onClick={() => go('community')} />
        <Card label="Active events" value={o.activeEvents} sub="today or coming up" onClick={() => go('community')} />
        <Card label="Business & Skills profiles" value={(o.businessProfiles || 0) + (o.skillsProfiles || 0)} sub={`${n0(o.businessProfiles)} businesses · ${n0(o.skillsProfiles)} skills`} onClick={() => go('business')} />
        <Card label="Active Jobs & Services" value={o.activeListings} sub="open now" onClick={() => go('jobs')} />
        <Card label="Pending moderation reports" value={o.pendingReports} icon="flag" onClick={() => go('safety')} />
        {m ? (
          <>
            <Card money label="Advertising revenue" compare={m.adRevenue} onClick={() => go('finance')} />
            <Card money label="Promotion revenue" compare={m.promotionRevenue} onClick={() => go('finance')} />
            <Card money label="Operating expenses" compare={m.totalExpenses} onClick={() => go('finance')} />
            <Card money label="Net operating result" compare={m.operatingResult} sub="profit or loss, not cash" onClick={() => go('finance')} />
          </>
        ) : <div className="adm-kpi fd-card fd-locked"><span><Icon name="lock" size={13} /> Money</span><b>Founders and the developer</b><em>Revenue, expenses and the net result show for founders and the developer.</em></div>}
      </Cards>
      <div className="fd-grid">
        <Panel title="New members" icon="user-plus"><Bars series={s.users.signups} label="New members" /></Panel>
        <Panel title="Activity" icon="trending-up"><Bars series={s.users.active} label="Actions" /></Panel>
      </div>
    </>
  )
}

// ── 2. Users & Growth ──
export function UsersGrowth({ state }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const u = s.users
  return (
    <>
      <Cards>
        <Card lead label="Registered users" value={u.total} sub={`${n0(u.verified)} ID verified`} />
        <Card label="New in this period" compare={u.newInPeriod} />
        <Card label="Active in this period" compare={u.activeInPeriod} sub="posted, took, sparked, messaged, joined…" />
        <Card label="Returning users" value={u.returning} sub="joined before and active now" />
        <Card label="Daily / weekly / monthly active" value={u.dailyActive} sub={`${n0(u.weeklyActive)} this week · ${n0(u.monthlyActive)} this month`} />
        <Card label="New today / week / month" value={u.newToday} sub={`${n0(u.newWeek)} this week · ${n0(u.newMonth)} this month`} />
        <Card label="Inactive" value={u.inactive} sub="nothing in the last 30 days" />
        <Card label="Finished sign-up" value={u.completionRate == null ? null : `${u.completionRate}%`} />
        <Card label="Retention" value={u.retention.rate == null ? null : `${u.retention.rate}%`} sub={`${n0(u.retention.stillActive)} of ${n0(u.retention.joinedBefore)} who joined the period before are active`} />
        <Card label="Deleted accounts" value={u.deleted} sub="in this period" />
        <Card label="Suspended accounts" value={u.suspended} sub="can’t sign in until it’s lifted" />
      </Cards>
      <div className="fd-grid">
        <Panel title="New members" icon="user-plus"><Bars series={u.signups} label="New members" /></Panel>
        <Panel title="Actions by members" icon="trending-up"><Bars series={u.active} label="Actions" /></Panel>
        <Panel title="By country" icon="globe"><TallyList rows={u.byCountry} format={(c) => countryName(c) || c} /></Panel>
        <Panel title="By city or state" icon="map-pin"><TallyList rows={u.byCity} /></Panel>
      </div>
    </>
  )
}

// ── 3. Engagement & Content ──
export function Engagement({ state }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const e = s.engagement
  const since = s.tracking.since ? new Date(s.tracking.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'today'
  return (
    <>
      <Cards>
        <Card lead label="Posts published" compare={e.posts} sub={`${n0(e.totalPosts)} in all`} />
        <Card label="Sparks" compare={e.sparks} />
        <Card label="Takes" compare={e.takes} />
        <Card label="Looms" compare={e.looms} />
        <Card label="Stashes" compare={e.stashes} sub={`counted since ${since}`} />
        <Card label="Unique contributors" value={e.contributors} sub="posted or took in this period" />
        <Card label="Chats started" compare={e.conversations} sub="new conversations; messages are never read" />
        <Card label="Post views" compare={e.contentViews} sub={`counted since ${since}`} />
      </Cards>
      <div className="fd-grid">
        <Panel title="Posts per day" icon="edit"><Bars series={e.byDay} label="Posts" /></Panel>
        <Panel title="Where people post" icon="community"><TallyList rows={e.popularCommunities} /></Panel>
        <Panel title="Most engaged posts" icon="flame" wide>
          {e.mostEngaged.length ? (
            <ul className="fd-rows">{e.mostEngaged.map((p) => <li key={p.id}><a href={`/post/${p.id}`}>Post {p.id.slice(-6)}</a><span className="meta-dim">{p.community || 'Public'}</span><b>{p.takes} takes · {p.sparks} sparks</b></li>)}</ul>
          ) : <p className="meta-dim">No posts in this period.</p>}
        </Panel>
      </div>
      <Pending text="Average sessions per member isn’t measured yet." />
    </>
  )
}

// ── 4. Communities & Events ──
export function CommunitiesEvents({ state }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const c = s.communities, e = s.events
  return (
    <>
      <h3 className="fd-sub-head">Communities</h3>
      <Cards>
        <Card lead label="Communities" value={c.total} />
        <Card label="Created in this period" compare={c.created} />
        <Card label="Active / inactive" value={c.active} sub={`${n0(c.inactive)} quiet in this period`} />
        <Card label="New memberships" compare={c.newMemberships} />
        <Card label="Reports on posts and communities" value={c.reports} />
      </Cards>
      <h3 className="fd-sub-head">Events</h3>
      <Cards>
        <Card lead label="Events" value={e.total} sub={`${n0(e.online)} online`} />
        <Card label="Created in this period" compare={e.created} />
        <Card label="Upcoming · today · finished" value={e.upcoming} sub={`${n0(e.ongoing)} today · ${n0(e.completed)} finished`} />
        <Card label="Registrations" compare={e.registrations} sub={`${n0(e.interested)} interested`} />
      </Cards>
      <div className="fd-grid">
        <Panel title="Most active communities" icon="flame"><TallyList rows={c.mostActive} empty="No posts in communities in this period." /></Panel>
        <Panel title="Community categories" icon="grid"><TallyList rows={c.byCategory} /></Panel>
        <Panel title="Event categories" icon="calendar"><TallyList rows={e.byCategory} /></Panel>
        <Panel title="Events by city" icon="map-pin"><TallyList rows={e.byCity} /></Panel>
      </div>
      <Pending text="Confirmed attendance (check-in on the day) isn’t recorded yet; registrations are." />
    </>
  )
}

// ── 5. Business & Skills ──
export function BusinessSkills({ state }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const b = s.business
  return (
    <>
      <Cards>
        <Card lead label="Business profiles" value={b.businessProfiles} />
        <Card label="Skills profiles" value={b.skillsProfiles} sub="members who list skills" />
        <Card label="New businesses" compare={b.newBusinesses} />
        <Card label="Profile views" value={b.profileViews} sub="business pages and listings, all time" />
        <Card label="Views in this period" compare={b.viewsInPeriod} />
        <Card label="Inquiries" value={b.inquiries} sub="chats started from a business" />
        <Card label="Listings · reviews" value={b.listings} sub={`${n0(b.reviews)} reviews`} />
      </Cards>
      <div className="fd-grid">
        <Panel title="Business categories" icon="store"><TallyList rows={b.byCategory} /></Panel>
        <Panel title="Popular skills" icon="sparkle"><TallyList rows={b.popularSkills} /></Panel>
        <Panel title="Where businesses are" icon="map-pin"><TallyList rows={b.byCity} /></Panel>
      </div>
    </>
  )
}

// ── 6. Jobs & Services ──
export function JobsServices({ state }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const j = s.jobs
  return (
    <>
      <Cards>
        <Card lead label="Jobs posted" compare={j.jobsPosted} />
        <Card label="Services offered" compare={j.servicesOffered} />
        <Card label="Open now" value={j.open} />
        <Card label="Paid · unpaid or exchange" value={j.paid} sub={`${n0(j.unpaid)} volunteer, unpaid or exchange`} />
        <Card label="Local · online" value={j.local} sub={`${n0(j.online)} online`} />
        <Card label="Applications and inquiries" compare={j.inquiries} />
        <Card label="Confirmed · completed" value={j.confirmed} sub={`${n0(j.completed)} completed`} />
        <Card label="Reviews" value={j.reviews} />
      </Cards>
      <div className="fd-grid"><Panel title="Popular categories" icon="briefcase"><TallyList rows={j.byCategory} /></Panel></div>
      <p className="fd-note"><Icon name="shield" size={13} /> Payments between members for jobs are not counted as VOIDAJ revenue.</p>
    </>
  )
}

// ── 7. Advertisements & Promotions (kept apart) ──
export function AdsPromotions({ state }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const a = s.ads.ads, p = s.ads.promotions
  const ctr = a.impressions.value ? `${Math.round((a.clicks.value / a.impressions.value) * 1000) / 10}%` : null
  return (
    <>
      <h3 className="fd-sub-head">Advertisements</h3>
      <Cards>
        <Card lead label="Adverts" value={a.total} sub={`${n0(a.live)} live · ${n0(a.pending)} waiting · ${n0(a.ended)} ended`} />
        <Card label="Requested in this period" compare={a.requested} />
        <Card label="Advertisers" value={a.advertisers} />
        <Card label="Times shown" compare={a.impressions} />
        <Card label="Taps" compare={a.clicks} />
        <Card label="Tap rate" value={ctr} />
      </Cards>
      <h3 className="fd-sub-head">Promoted listings</h3>
      <Cards>
        <Card lead label="Promotions" value={p.total} sub={`${n0(p.active)} running · ${n0(p.completed)} finished`} />
        <Card label="Started in this period" compare={p.started} />
        <Card label="Paid for promotions" value={p.budgetBooked} money />
      </Cards>
      <div className="fd-grid">
        <Panel title="Adverts by reach" icon="tag"><TallyList rows={a.byReach} format={(r) => ({ universal: 'Everywhere', city: 'One city', region: 'One state', country: 'One country' }[r] || r)} /></Panel>
        <Panel title="Promotions by goal" icon="zap"><TallyList rows={p.byGoal} /></Panel>
      </div>
      <Pending text="What adverts and promotions earn is added to Revenue & Finance by itself when someone pays." />
    </>
  )
}

// ── 9. Geographic & Discovery ──
export function Geographic({ state }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const g = s.geo
  return (
    <>
      <Cards><Card lead label="Map use" compare={g.mapInteractions} /></Cards>
      <div className="fd-grid">
        <Panel title="Members by country" icon="globe"><TallyList rows={g.usersByCountry} format={(c) => countryName(c) || c} /></Panel>
        <Panel title="Members by city or state" icon="map-pin"><TallyList rows={g.usersByCity} /></Panel>
        <Panel title="Most active places" icon="flame"><TallyList rows={g.activeByCity} empty="No activity in this period." /></Panel>
        <Panel title="Events by city" icon="calendar"><TallyList rows={g.eventsByCity} /></Panel>
        <Panel title="Businesses by city" icon="store"><TallyList rows={g.businessesByCity} /></Panel>
        <Panel title="Jobs & Services by city" icon="briefcase"><TallyList rows={g.jobsByCity} /></Panel>
      </div>
      <p className="fd-note"><Icon name="shield" size={13} /> Places are counted from the city on each profile; no one’s exact location is used.</p>
    </>
  )
}

// ── 10. Safety & Moderation (numbers; the work lives in the tools) ──
export function SafetyStats({ state }) {
  const s = state.data
  if (!s) return <Loading state={state} />
  const x = s.safety
  return (
    <>
      <Cards>
        <Card lead label="Reports received" compare={x.reports} />
        <Card label="Waiting · resolved" value={x.open} sub={`${n0(x.resolved)} resolved`} />
        <Card label="Average time to resolve" value={x.avgResolutionHours == null ? null : `${x.avgResolutionHours} h`} />
        <Card label="ID checks waiting" value={x.idChecksPending} sub={`${n0(x.idChecks.value)} sent in this period`} />
        <Card label="Job disputes open" value={x.disputesOpen} />
        <Card label="Possible fraud flags" value={x.riskFlagsOpen} />
        <Card label="Suspended accounts" value={x.suspended} sub="can’t sign in until it’s lifted" />
      </Cards>
      <div className="fd-grid">
        <Panel title="Report reasons" icon="flag"><TallyList rows={x.byReason} /></Panel>
        <Panel title="What was reported" icon="shield"><TallyList rows={x.byTarget} /></Panel>
        <Panel title="Fraud flags" icon="alert-triangle"><TallyList rows={x.riskByKind} empty="No open flags." /></Panel>
      </div>
    </>
  )
}

// ── 11. Platform Performance ──
export function Platform() {
  const [p, setP] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.platformStats().then(setP).catch((e) => setError(e.message)) }, [])
  if (error) return <p className="auth-error">{error}</p>
  if (!p) return <p className="meta-dim">Checking…</p>
  const up = p.uptimeSeconds
  return (
    <>
      {p.alerts.length > 0 && (
        <section className="fd-alerts">{p.alerts.map((a) => <p key={a.text} className={`fd-alert ${a.level}`}><Icon name="alert-triangle" size={15} /> {a.text}</p>)}</section>
      )}
      <Cards>
        <Card lead label="Server errors, 24 hours" value={p.serverErrorsDay} sub={`${n0(p.serverErrorsWeek)} in 7 days`} />
        <Card label="Database size" value={bytes(p.databaseBytes)} />
        <Card label="Photos stored" value={p.images?.count} sub={bytes(p.images?.bytes)} />
        <Card label="This server has been up" value={up > 86400 ? `${Math.floor(up / 86400)} d` : up > 3600 ? `${Math.floor(up / 3600)} h` : `${Math.max(1, Math.floor(up / 60))} min`} sub="restarts with each deploy" />
      </Cards>
      <div className="fd-grid"><Panel title="Where errors happened (7 days)" icon="alert-triangle"><TallyList rows={p.recentErrors} empty="No server errors. 🎉" /></Panel></div>
      <Pending text="Site availability is checked every few minutes by the uptime check (GitHub Actions); page-load speed, bandwidth and hosting cost per service aren’t measured here yet. Record hosting costs under Revenue & Finance." />
    </>
  )
}

// ── 12. Reports & Exports ──
export function ReportsExports({ filters, founder, label }) {
  return (
    <div className="fd-grid">
      <Panel title="Summary of this period" icon="file-text">
        <p className="meta-dim">Every main number for {label?.toLowerCase() || 'the period'}, next to the period before. Opens in Excel or Google Sheets.</p>
        <a className="btn primary small" href={api.summaryCsvUrl(filters)} download><Icon name="arrow-down" size={14} /> Download summary (CSV)</a>
      </Panel>
      <Panel title="Members" icon="users">
        <p className="meta-dim">Every account with contact details, joining date and activity.</p>
        <a className="btn ghost small" href={api.adminUsersCsvUrl} download><Icon name="arrow-down" size={14} /> Download members (CSV)</a>
      </Panel>
      <Panel title="Financial records" icon="lock">
        {founder ? (
          <><p className="meta-dim">Every revenue, expense, refund and funding entry.</p>
            <a className="btn ghost small" href={api.financeCsvUrl} download><Icon name="arrow-down" size={14} /> Download finances (CSV)</a></>
        ) : <p className="meta-dim">Founders and the developer only.</p>}
      </Panel>
      <p className="fd-note wide"><Icon name="shield" size={13} /> Each download is written to the audit log under Dashboard Settings.</p>
    </div>
  )
}

// ── 8. Revenue & Finance (founders only) ──
export function Finance({ filters, founder, seesMoney = founder }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ kind: 'expense', category: 'hosting', amount: '', currency: 'NGN', date: new Date().toISOString().slice(0, 10), settled: true, note: '' })
  const [busy, setBusy] = useState(false)
  const key = JSON.stringify({ days: filters.days, from: filters.from, to: filters.to })
  const load = () => api.financeList({ days: filters.days, from: filters.from, to: filters.to }).then(setData).catch((e) => setError(e.message))
  useEffect(() => { if (seesMoney) load() }, [key, seesMoney]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!seesMoney) {
    return <div className="card ghost-card left"><Icon name="lock" size={22} /><p><strong>Founders and the developer only.</strong><br />The financial records are only for founders and the developer. A founder can give you access under Dashboard Settings.</p></div>
  }
  if (error) return <p className="auth-error">{error}</p>
  if (!data) return <p className="meta-dim">Loading…</p>
  const s = data.summary
  const cats = data.kinds[form.kind].categories
  const add = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try { await api.financeAdd(form); setForm((f) => ({ ...f, amount: '', note: '' })); await load() } catch (x) { setError(x.message) }
    setBusy(false)
  }
  const top = Math.max(1, ...data.monthly.map((m) => Math.max(m.revenue, m.expenses)))
  const label = (k, c) => data.kinds[k]?.categories[c] || c
  return (
    <>
      <h3 className="fd-sub-head">Revenue · {data.period.label}</h3>
      <Cards>
        <Card lead money label="Total revenue" value={s.grossRevenue} sub={`${naira(s.refunds)} refunded`} />
        <Card money label="Advertisements" value={s.revenue.advertising} />
        <Card money label="Promotions" value={s.revenue.promotions} />
        <Card money label="Subscriptions" value={s.revenue.subscriptions} />
        <Card money label="Other platform revenue" value={s.revenue.other_revenue} />
        <Card money label="Net revenue" value={s.netRevenue} sub="after refunds" />
      </Cards>
      <h3 className="fd-sub-head">Expenses</h3>
      <Cards>
        <Card lead money label="Total operating expenses" value={s.totalExpenses} />
        {Object.entries(s.expensesByCategory).map(([c, v]) => <Card key={c} money label={label('expense', c)} value={v} />)}
      </Cards>
      <h3 className="fd-sub-head">Summary</h3>
      <Cards>
        <Card lead money label="Operating profit or loss" value={s.operatingResult} sub="earned minus spent; not cash" />
        <Card money label="Cash received" value={s.cashReceived} sub={s.fundsPutIn ? `+ ${naira(s.fundsPutIn)} put in` : 'revenue actually paid to us'} />
        <Card money label="Cash paid" value={s.cashPaid} />
        <Card money label="Owed to us" value={s.owedToUs} sub="revenue not yet received" />
        <Card money label="Outstanding obligations" value={s.outstandingObligations} sub="expenses not yet paid" />
        <Card money label="Available operating funds" value={data.allTime.availableFunds} sub="all time: cash in minus cash out" />
      </Cards>
      {data.others.filter((o) => o.grossRevenue || o.totalExpenses).map((o) => (
        <p key={o.currency} className="fd-note">In {o.currency}: {naira(o.grossRevenue, o.currency)} revenue, {naira(o.totalExpenses, o.currency)} expenses (not converted to naira).</p>
      ))}

      <div className="fd-grid">
        <Panel title="Month by month (₦)" icon="trending-up" wide>
          <div className="fd-months" role="img" aria-label="Revenue and expenses for the last 12 months">
            {data.monthly.map((m) => (
              <span key={m.month} title={`${m.month}: revenue ${naira(m.revenue)}, expenses ${naira(m.expenses)}`}>
                <i className="rev" style={{ height: `${(m.revenue / top) * 100}%` }} /><i className="exp" style={{ height: `${(m.expenses / top) * 100}%` }} />
                <em>{new Date(m.month + '-01').toLocaleDateString('en-GB', { month: 'short' })}</em>
              </span>
            ))}
          </div>
          <p className="fd-legend"><span className="rev" /> Revenue <span className="exp" /> Expenses</p>
        </Panel>

        {founder ? <Panel title="Record money in or out" icon="plus" wide>
          <form className="fd-fin-form" onSubmit={add}>
            <label>Type
              <select value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value, category: Object.keys(data.kinds[e.target.value].categories)[0] }))}>
                {Object.entries(data.kinds).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            <label>Category
              <select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                {Object.entries(cats).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Amount
              <span className="fd-amount">
                <select value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))} aria-label="Currency">{data.currencies.map((c) => <option key={c}>{c}</option>)}</select>
                <input inputMode="decimal" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} placeholder="e.g. 25,000" required />
              </span>
            </label>
            <label>Date<input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></label>
            <label className="fd-wide">Note <input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="e.g. Vercel Pro, November" maxLength={300} /></label>
            <label className="admin-check"><input type="checkbox" checked={form.settled} onChange={(e) => setForm((f) => ({ ...f, settled: e.target.checked }))} /> {form.kind === 'revenue' ? 'Money has been received' : form.kind === 'funding' ? 'Money is in the account' : 'Money has been paid'}</label>
            <button className="btn primary small" disabled={busy || !form.amount}>{busy ? 'Saving…' : 'Add'}</button>
          </form>
        </Panel> : <p className="fd-note wide"><Icon name="eye" size={13} /> You can see the records; only founders can add, change or delete them.</p>}

        <Panel title="Records" icon="file-text" wide>
          {data.entries.length ? (
            <div className="admin-table-wrap">
              <table className="admin-table fd-fin-table">
                <thead><tr><th>Date</th><th>Type</th><th>Category</th><th className="num">Amount</th><th>Status</th><th>Note</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {data.entries.map((e) => (
                    <tr key={e.id}>
                      <td>{e.date}</td><td>{data.kinds[e.kind]?.label}</td><td>{label(e.kind, e.category)}</td>
                      <td className={`num ${e.kind === 'revenue' || e.kind === 'funding' ? 'fd-in' : 'fd-out'}`}>{naira(e.amount, e.currency)}</td>
                      <td>{founder ? <button type="button" className="link-btn" onClick={() => api.financeSettle(e.id, !e.settled).then(load)}>{e.settled ? (e.kind === 'revenue' ? 'Received' : e.kind === 'funding' ? 'In' : 'Paid') : 'Pending'}</button> : (e.settled ? (e.kind === 'revenue' ? 'Received' : e.kind === 'funding' ? 'In' : 'Paid') : 'Pending')}</td>
                      <td>{e.note}</td>
                      <td>{founder && <button type="button" className="link-btn danger" onClick={() => { if (window.confirm('Delete this record? It goes in the audit log.')) api.financeDelete(e.id).then(load) }} aria-label="Delete record"><Icon name="trash" size={13} /></button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="meta-dim">No records yet. Add hosting, domain and developer costs above to see what VOIDAJ costs to run.</p>}
          <a className="btn ghost small" href={api.financeCsvUrl} download><Icon name="arrow-down" size={14} /> Download (CSV)</a>
        </Panel>
      </div>
      <p className="fd-note"><Icon name="shield" size={13} /> Amounts are in naira unless another currency is picked. Payments between members are not VOIDAJ revenue. Payments taken in the app will be recorded here automatically once adverts and promotions are paid for in VOIDAJ.</p>
    </>
  )
}

// ── 13. Dashboard Settings: access and the audit log ──
export function DashboardSettings() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = () => api.adminAccess().then(setData).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  if (error) return <p className="auth-error">{error}</p>
  if (!data) return <p className="meta-dim">Loading…</p>
  const toggleDev = async (a) => {
    if (!window.confirm(a.dev ? `Take developer money access away from ${a.name}?` : `Let ${a.name} see the money (cards, Revenue & Finance, CSV)? They can’t change it.`)) return
    try { await api.setDevAccess(a.id, !a.dev); load() } catch (e) { window.alert(e.message) }
  }
  const toggle = async (a) => {
    if (!window.confirm(a.founder ? `Take founder access away from ${a.name}? They keep admin.` : `Give ${a.name} founder access? They will see and change the financial records.`)) return
    try { await api.setFounderAccess(a.id, !a.founder); load() } catch (e) { window.alert(e.message) }
  }
  return (
    <div className="fd-grid">
      <Panel title="Who can see what" icon="lock" wide>
        <ul className="fd-rows">
          {data.admins.map((a) => (
            <li key={a.id}>
              <b>{a.name}</b>
              <span className="meta-dim">{a.founder ? 'Founder: everything, including money' : a.dev ? 'Developer: statistics, and sees the money' : 'Admin: moderation and statistics'}{a.byEmail ? ' · set by FOUNDER_EMAILS' : ''}{a.devByEmail ? ' · set by DEV_EMAILS' : ''}</span>
              {data.founder && !a.founder && !a.devByEmail && <button type="button" className="btn ghost small" onClick={() => toggleDev(a)}>{a.dev ? 'Remove developer access' : 'Developer: see money'}</button>}
              {data.founder && !a.byEmail && <button type="button" className="btn ghost small" onClick={() => toggle(a)}>{a.founder ? 'Remove founder access' : 'Make founder'}</button>}
            </li>
          ))}
        </ul>
        <p className="fd-note">Marketing, review and revenue team roles aren’t built yet; for now there are admins and founders. Two-factor sign-in isn’t built yet either.</p>
      </Panel>
      <Panel title="Audit log" icon="file-text" wide>
        {!data.founder ? <p className="meta-dim">Founders only.</p> : data.audit.length ? (
          <ul className="fd-rows">{data.audit.map((l) => <li key={l.id}><span className="meta-dim">{new Date(l.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><b>{l.who}</b><span>{l.action.replace(/[._]/g, ' ')}: {l.detail}</span></li>)}</ul>
        ) : <p className="meta-dim">Nothing yet. Money changes, exports, removed members and access changes show here.</p>}
      </Panel>
    </div>
  )
}

// ── Reports on jobs and people, for the VOIDAJ team (Dec 3) ──
export function SiteReports() {
  const [groups, setGroups] = useState(null)
  const [error, setError] = useState('')
  const [showClosed, setShowClosed] = useState(false)
  const load = () => api.adminReports().then(setGroups).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  if (error) return <p className="auth-error">{error}</p>
  if (!groups) return <p className="meta-dim">Loading…</p>
  const act = async (g, action) => {
    const what = g.targetType === 'job' ? `“${g.target?.title || 'this listing'}”` : g.target?.name || 'this person'
    if (action === 'remove_job' && !window.confirm(`Take down ${what}? It disappears from Quick Jobs for everyone.`)) return
    try { await api.adminReportAction(g.reports[0].id, action); load() } catch (e) { window.alert(e.message) }
  }
  const open = groups.filter((g) => g.open)
  const shown = showClosed ? groups : open
  return (
    <div className="fd-grid">
      <Panel title={`Reports on jobs and people · ${open.length} open`} icon="flag" wide>
        <p className="meta-dim">Members report scam or fake listings and fake or impersonator accounts. Reports on posts and takes go to each community’s moderators.</p>
        {groups.length > open.length && <label className="admin-check"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed reports</label>}
        {!shown.length ? <p className="adm-clear"><Icon name="check" size={16} /> Nothing waiting.</p> : (
          <ul className="fd-rows">
            {shown.map((g) => (
              <li key={g.key} className={`fd-report${g.open ? '' : ' closed'}`}>
                <span className="fd-report-head">
                  <span className="cat-tag">{g.targetType === 'job' ? 'Job' : 'Person'}</span>
                  {g.target ? (g.targetType === 'job'
                    ? <><a href={`/jobs?job=${g.targetId}`}><b>{g.target.title}</b></a><span className="meta-dim">by <a href={`/profile/${g.target.owner?.id}`}>{g.target.owner?.name}</a>{g.target.status === 'removed' ? ' · taken down' : ''}</span></>
                    : <><a href={`/profile/${g.targetId}`}><b>{g.target.name}</b></a><span className="meta-dim">{g.target.handle}{g.target.idVerified ? ' · ID verified' : ''}{g.target.deleted ? ' · removed' : ''}</span></>)
                    : <span className="meta-dim">No longer on VOIDAJ</span>}
                  <b className="adm-count">{g.count} {g.count === 1 ? 'report' : 'reports'}</b>
                </span>
                {g.target?.about && <span className="meta-dim">{g.target.about}</span>}
                <ul className="fd-report-list">
                  {g.reports.slice(0, 5).map((r) => (
                    <li key={r.id}><b>{r.reason}</b> · {r.reporter?.name || 'Someone'} · {new Date(r.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}{r.status !== 'open' ? ` · ${r.status}` : ''}</li>
                  ))}
                </ul>
                {g.open && (
                  <span className="fd-report-actions">
                    {g.targetType === 'job' && g.target && g.target.status !== 'removed' && <button type="button" className="btn danger small" onClick={() => act(g, 'remove_job')}><Icon name="trash" size={13} /> Take down listing</button>}
                    {g.targetType === 'user' && <a className="btn ghost small" href="/admin?tab=users&tool=members">Find in Members to remove</a>}
                    <button type="button" className="btn ghost small" onClick={() => act(g, 'resolve')}><Icon name="check" size={13} /> Dealt with</button>
                    <button type="button" className="btn ghost small" onClick={() => act(g, 'dismiss')}>Nothing wrong</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}

// ── Suspended accounts and bans (Dec 3) ──
export function Bans() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = () => api.adminBans().then(setData).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  if (error) return <p className="auth-error">{error}</p>
  if (!data) return <p className="meta-dim">Loading…</p>
  const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const act = async (fn, msg) => { if (!window.confirm(msg)) return; try { await fn(); load() } catch (e) { window.alert(e.message) } }
  return (
    <div className="fd-grid">
      <Panel title="Warnings and limits" icon="shield" wide note="Warn, limit or suspend someone from Users & Growth → Members.">
        <EnforcementLog />
      </Panel>
      <Panel title={`Suspended · ${data.suspended.length}`} icon="clock" wide note="Suspended people can’t sign in, and their profile, posts, takes and open jobs are hidden. Lifting it brings all of that back.">
        {data.suspended.length ? (
          <ul className="fd-rows">{data.suspended.map((u) => (
            <li key={u.id}><b>{u.name}</b><span className="meta-dim">{u.handle} · {u.email} · since {day(u.at)}{u.until ? ` until ${day(u.until)}` : ''}{u.reason ? ` · ${u.reason}` : ''}</span>
              <button type="button" className="btn ghost small" onClick={() => act(() => api.adminUnsuspend(u.id), `Lift ${u.name}’s suspension?`)}>Unsuspend</button></li>
          ))}</ul>
        ) : <p className="meta-dim">No one is suspended.</p>}
      </Panel>
      <Panel title={`Banned emails · ${data.emails.length}`} icon="x" note="A banned email can’t be used to sign up or sign in with Google or Apple.">
        {data.emails.length ? (
          <ul className="fd-rows">{data.emails.map((b) => (
            <li key={b.email}><b>{b.email}</b><span className="meta-dim">{b.name}{b.reason ? ` · ${b.reason}` : ''} · {day(b.at)}</span>
              <button type="button" className="btn ghost small" onClick={() => act(() => api.adminLiftEmailBan(b.email), `Lift the ban on ${b.email}? It can be used to sign up again.`)}>Lift ban</button></li>
          ))}</ul>
        ) : <p className="meta-dim">No banned emails.</p>}
      </Panel>
      <Panel title={`Banned usernames · ${data.handles.length}`} icon="at-sign" note="Nobody can take a banned username.">
        {data.handles.length ? (
          <ul className="fd-rows">{data.handles.map((h) => (
            <li key={h.handle}><b>@{h.handle}</b><span className="meta-dim">{h.note} · {day(h.at)}</span>
              <button type="button" className="btn ghost small" onClick={() => act(() => api.adminLiftHandleBan(h.handle), `Free @${h.handle} so anyone can take it?`)}>Lift ban</button></li>
          ))}</ul>
        ) : <p className="meta-dim">No banned usernames.</p>}
      </Panel>
    </div>
  )
}

export const trackingLabel = (n) => LABELS[n] || n
