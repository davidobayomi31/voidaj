// Admin → Dashboard Settings → VOIDAJ Journey (server/journey.js): levels,
// when an invite counts, achievements, rewards, invites to look at, and one
// person's record. Founders change things; other admins look at invites.
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { askConfirm } from './ConfirmHost.jsx'
import AdminUnlocks from './AdminUnlocks.jsx'
import { INVITE_DOES, GROUPS, MEASURES, STYLES, REWARD_TYPES, FRAMES, WAYS, PROMO_DAYS } from '../journeyKinds.js'

const TABS = [['checks', 'Overview'], ['levels', 'Levels'], ['achievements', 'Achievements'], ['rewards', 'Rewards'], ['person', 'One person'], ['locks', 'Locks']]
const FLAG = { device: 'Same phone or computer as the person who invited them', inbox: 'The same email inbox, written another way', burst: 'Many sign-ups from one place in a day' }
const num = (n) => Number(n).toLocaleString('en-GB')
const naira = (n) => `₦${num(n)}`
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const toDate = (t) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '')
// A start is the beginning of that day here, an end is the end of it.
const fromDate = (v, end) => (v ? new Date(`${v}T${end ? '23:59:59' : '00:00:00'}`).getTime() : 0)
const Field = ({ label, children }) => <label className="settings-field"><span className="settings-label">{label}</span>{children}</label>
const Pick = ({ label, value, onChange, options }) => <Field label={label}><select className="job-select" value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="" disabled>Pick one</option>{options.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></Field>
const Num = ({ label, value, onChange, min = 0, max }) => <Field label={label}><input type="number" min={min} max={max} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>
const Dates = ({ x, set }) => <div className="settings-row"><Field label="Starts (optional)"><input type="date" value={toDate(x.starts)} onChange={(e) => set({ starts: fromDate(e.target.value) })} /></Field><Field label="Ends (optional)"><input type="date" value={toDate(x.ends)} onChange={(e) => set({ ends: fromDate(e.target.value, true) })} /></Field></div>
const Person = ({ p }) => (p ? <a href={`/profile/${encodeURIComponent(p.handle)}`} target="_blank" rel="noreferrer">{p.name} <span className="meta-dim">{p.handle}</span></a> : 'Someone')

function Checks({ d, run, busy }) {
  const [no, setNo] = useState(null)
  return (
    <>
      <ul className="jn-totals"><li><b>{num(d.totals.members)}</b>members</li><li><b>{num(d.totals.invited)}</b>came from an invite</li><li><b>{num(d.totals.lately)}</b>of them in 30 days</li><li><b>{naira(d.totals.cost)}</b>worth of rewards used</li></ul>
      <h3>Invites to look at</h3>
      <p className="fd-note">These don’t count until you decide. Families and people sharing Wi-Fi can look like one person, so check before you say no.</p>
      {d.held.length === 0 ? <p className="meta-dim">Nothing to look at.</p> : <ul className="note-list">{d.held.map((h) => (
        <li key={h.id}><p><Person p={h.who} />, invited by <Person p={h.inviter} /></p><p className="meta-dim">{h.flags.map((f) => FLAG[f]).join('. ')}. Joined {day(h.joined)}.</p>
          {no?.id === h.id ? <form className="settings-form note-form" onSubmit={(e) => { e.preventDefault(); run(() => api.decideInvite(h.id, { ok: false, reason: no.why }), 'It doesn’t count.').then((ok) => ok && setNo(null)) }}>
            <Field label="Why (the person who invited them sees this)"><input value={no.why} maxLength={300} onChange={(e) => setNo({ ...no, why: e.target.value })} /></Field>
            <div className="settings-actions"><button className="btn primary small" disabled={busy}>Turn it down</button><button type="button" className="btn ghost small" onClick={() => setNo(null)}>Cancel</button></div></form>
            : <div className="settings-actions"><button type="button" className="btn ghost small" disabled={busy} onClick={() => run(() => api.decideInvite(h.id, { ok: true }), 'It counts now.')}>Let it count</button><button type="button" className="link-btn danger" onClick={() => setNo({ id: h.id, why: '' })}>Turn it down</button></div>}</li>
      ))}</ul>}
      <h3>Who brings the most people</h3>
      {d.top.length === 0 ? <p className="meta-dim">Nobody yet.</p> : <ul className="note-people">{d.top.map((p) => <li key={p.id}><Person p={p} /><em>{p.counted} count, {p.joined} joined</em></li>)}</ul>}
    </>
  )
}

function Levels({ d, run, locked }) {
  const [list, setList] = useState(d.levels)
  const [rules, setRules] = useState(d.rules)
  const set = (i, patch) => setList(list.map((l, n) => (n === i ? { ...l, ...patch } : l)))
  return (
    <>
      <p className="fd-note">A level opens with enough counted invites or enough points, whichever comes first. The first five open the older unlocks, so they can be renamed but not removed.</p>
      <form onSubmit={(e) => { e.preventDefault(); run(() => api.saveJourney('levels', list), 'Levels saved.') }}>
        <ol className="jn-edit">{list.map((l, i) => (
          <li key={i}><div className="settings-row"><Field label={`Level ${i + 1}`}><input value={l.name} maxLength={24} onChange={(e) => set(i, { name: e.target.value })} /></Field>
            {i > 0 && <><Num label="Invites" min={1} value={l.invites} onChange={(v) => set(i, { invites: v })} /><Num label="Points" min={1} value={l.at} onChange={(v) => set(i, { at: v })} /></>}</div>
          <Field label="A few words"><input value={l.blurb} maxLength={80} onChange={(e) => set(i, { blurb: e.target.value })} /></Field>
          <p className="meta-dim">{num(l.people || 0)} {l.people === 1 ? 'person' : 'people'} here{i >= 5 && i === list.length - 1 && !locked && <> · <button type="button" className="link-btn danger" onClick={() => setList(list.slice(0, -1))}>Remove</button></>}</p></li>
        ))}</ol>
        {!locked && <div className="settings-actions"><button className="btn primary small">Save levels</button>{list.length < 12 && <button type="button" className="btn ghost small" onClick={() => setList([...list, { name: '', blurb: '', at: Number(list.at(-1).at) + 1000, invites: Number(list.at(-1).invites) + 100 }])}>Add a level</button>}</div>}
      </form>
      <h3>When an invite counts</h3>
      <form className="settings-form note-form" onSubmit={(e) => { e.preventDefault(); run(() => api.saveJourney('rules', rules), 'Saved.') }}>
        <p className="fd-note">They always have to confirm their email. Then they have to do some of these:</p>
        {INVITE_DOES.map(([id, label]) => <label key={id} className="check-row"><input type="checkbox" checked={rules.does.includes(id)} onChange={(e) => setRules({ ...rules, does: e.target.checked ? [...rules.does, id] : rules.does.filter((x) => x !== id) })} /><span>{label}</span></label>)}
        <div className="settings-row"><Num label="How many of those" min={1} max={5} value={rules.need} onChange={(need) => setRules({ ...rules, need })} /><Num label="Days they have" min={1} max={90} value={rules.days} onChange={(v) => setRules({ ...rules, days: v })} /></div>
        <label className="check-row"><input type="checkbox" checked={rules.check} onChange={(e) => setRules({ ...rules, check: e.target.checked })} /><span>Hold invites that look like the same person twice, for the team to check</span></label>
        {rules.check && <Num label="Hold this many sign-ups or more from one place in a day" min={2} max={100} value={rules.burst} onChange={(burst) => setRules({ ...rules, burst })} />}
        {!locked && <div className="settings-actions"><button className="btn primary small">Save</button></div>}
      </form>
    </>
  )
}

const ACH = { group: 'community', name: '', how: '', measure: 'communities', target: 1, points: 10, style: 'violet', on: true }
const REW = { name: '', type: 'frame', of: 'ocean', way: 'level', level: 1, on: false, uses: 1, amount: 1, days: 0, most: 0, worth: 0 }
const typeOf = (r) => REWARD_TYPES.find((t) => t.id === r.type)
function rewardText(r, d) {
  const of = r.type === 'tool' ? d.tools.find((t) => t.id === r.of)?.label : r.type === 'room' ? `${r.amount || 1} more ${d.rooms.find((t) => t.id === r.of)?.label}` : ''
  const way = r.way === 'level' ? `at ${d.levels[r.level]?.name}` : r.way === 'achievement' ? `with “${d.achievements.find((a) => a.id === r.achievement)?.name}”` : r.way === 'campaign' ? `campaign${r.campaign ? `: ${r.campaign}` : ''}` : 'only from the team'
  return [typeOf(r).label, of, way, r.days ? `${r.days} days` : r.uses ? '' : 'for good', r.uses ? `${r.uses} ${r.uses === 1 ? 'use' : 'uses'}` : '', r.starts ? `from ${day(r.starts)}` : '', r.ends ? `until ${day(r.ends)}` : ''].filter(Boolean).join(' · ')
}

// Achievements and rewards are edited the same way: one list, one form.
function Things({ part, d, run, locked, blank, one, text, stat, children }) {
  const list = d[part]
  const [edit, setEdit] = useState(null)
  const save = (next, ok) => run(() => api.saveJourney(part, next), ok)
  const submit = async (e) => {
    e.preventDefault()
    if (await save(edit.i < 0 ? [...list, edit.x] : list.map((x, i) => (i === edit.i ? edit.x : x)), 'Saved.')) setEdit(null)
  }
  const form = edit && <form className="settings-form note-form" onSubmit={submit}>{children(edit.x, (patch) => setEdit((e) => ({ ...e, x: { ...e.x, ...patch } })))}
    <div className="settings-actions"><button className="btn primary small" disabled={locked}>Save</button><button type="button" className="btn ghost small" onClick={() => setEdit(null)}>Cancel</button>
      {edit.i >= 0 && <button type="button" className="link-btn danger" onClick={async () => { if (await askConfirm({ title: `Delete “${edit.x.name}”?`, body: 'People who already have it keep it. You can also just switch it off.', confirmLabel: 'Delete' }) && await save(list.filter((_, i) => i !== edit.i), 'Deleted.')) setEdit(null) }}>Delete</button>}</div></form>
  return (
    <>
      {!edit && !locked && <button type="button" className="btn primary small" onClick={() => setEdit({ i: -1, x: blank })}><Icon name="plus" size={14} /> New {one}</button>}
      {edit?.i === -1 && form}
      <ul className="note-list">{list.map((x, i) => (
        <li key={x.id} className={x.on ? '' : 'off'}>
          <div className="note-row"><span><b>{x.name}</b>{!x.on && <i className="plan-state off">Off</i>}</span><label className="settings-toggle"><input type="checkbox" role="switch" aria-label={`${x.name} on`} checked={x.on} disabled={locked} onChange={() => save(list.map((y, n) => (n === i ? { ...y, on: !y.on } : y)), x.on ? 'Switched off. People who have it keep it.' : 'Switched on.')} /><span className="switch" aria-hidden="true" /></label></div>
          {edit?.i === i ? form : <><p>{text(x)}</p><p className="meta-dim">{stat(x)}</p>{!locked && <button type="button" className="btn ghost small" aria-label={`Edit ${x.name}`} onClick={() => setEdit({ i, x })}>Edit</button>}</>}
        </li>
      ))}</ul>
    </>
  )
}

function OnePerson({ d, locked }) {
  const [who, setWho] = useState('')
  const [p, setP] = useState(null)
  const [why, setWhy] = useState('')
  const [give, setGive] = useState('')
  const [msg, setMsg] = useState({})
  const run = async (fn, ok) => { setMsg({ busy: true }); try { setP(await fn()); setMsg({ ok }); setWhy('') } catch (e) { setMsg({ error: e.message }) } }
  const act = (what, id, ok) => run(() => api.journeyAct(p.person.id, { do: what, id, reason: why }), ok)
  const off = locked || msg.busy || why.trim().length < 5
  return (
    <>
      <form className="ask-new" onSubmit={(e) => { e.preventDefault(); run(() => api.journeyPerson(who)) }}><input aria-label="Username" placeholder="@username" value={who} onChange={(e) => setWho(e.target.value)} /><button className="btn primary small" disabled={!who.trim() || msg.busy}>Find</button></form>
      {msg.error && <p className="auth-error" role="alert">{msg.error}</p>}{msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}
      {p && <>
        <h3><Person p={p.person} /></h3><p className="meta-dim">{p.level} · {num(p.points)} points{p.hold ? ` · rewards paused: ${p.hold}` : ''}</p>
        {!locked && <><Field label="Reason (needed for any change; they can see it)"><input value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} /></Field>
          <div className="settings-actions jn-give"><select className="job-select" aria-label="Reward to give" value={give} onChange={(e) => setGive(e.target.value)}><option value="">Pick a reward</option>{d.rewards.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
            <button type="button" className="btn ghost small" disabled={off || !give} onClick={() => act('give', give, 'Given.')}>Give it</button>
            {p.hold ? <button type="button" className="btn ghost small" disabled={msg.busy} onClick={() => act('release', '', 'They can claim rewards again.')}>Let them claim again</button> : <button type="button" className="btn ghost small" disabled={off} onClick={() => act('hold', '', 'Their rewards are paused.')}>Pause their rewards</button>}</div></>}
        <h3>Rewards</h3>{p.grants.length === 0 ? <p className="meta-dim">None yet.</p> : <ul className="note-people">{p.grants.map((g) => <li key={g.id}><span><b>{g.name}</b> <span className="meta-dim">{{ ready: 'to claim', active: 'in use', used: 'used', expired: 'ended', revoked: 'taken back' }[g.status]}, {day(g.at)}{g.reason ? `: ${g.reason}` : ''}</span></span>{g.status !== 'revoked' && !locked && <button type="button" className="link-btn danger" disabled={off} aria-label={`Take back ${g.name}`} onClick={() => act('take', g.id, 'Taken back.')}>Take back</button>}</li>)}</ul>}
        <h3>Achievements</h3>{p.achievements.length === 0 ? <p className="meta-dim">None yet.</p> : <ul className="note-people">{p.achievements.map((a) => <li key={a.id}><span><b>{a.name}</b> <span className="meta-dim">{day(a.at)}{a.revoked ? `, taken back: ${a.reason}` : ''}</span></span>{!a.revoked && !locked && <button type="button" className="link-btn danger" disabled={off} aria-label={`Take back ${a.name}`} onClick={() => act('take-achievement', a.id, 'Taken back.')}>Take back</button>}</li>)}</ul>}
        <h3>Invited</h3>{p.invites.length === 0 ? <p className="meta-dim">Nobody yet.</p> : <ul className="note-people">{p.invites.map((x) => <li key={x.id}><Person p={x} /><em>{{ counted: 'counts', waiting: 'not yet', checking: 'to look at', late: 'too late', refused: 'turned down' }[x.state]}</em></li>)}</ul>}
      </>}
    </>
  )
}

export function AdminJourney() {
  const [d, setD] = useState(null)
  const [tab, setTab] = useState('checks')
  const [msg, setMsg] = useState({ ok: '', error: '', busy: false })
  useEffect(() => { api.adminJourney().then(setD).catch((e) => setMsg({ error: e.message })) }, [])
  if (!d) return <p className="meta-dim">{msg.error || 'Loading…'}</p>
  const run = async (fn, ok) => { setMsg({ busy: true }); try { setD(await fn()); setMsg({ ok }); return true } catch (e) { setMsg({ error: e.message }); return false } }
  const locked = !d.founder || msg.busy
  return (
    <section className="card adm-panel fd-panel wide jn-admin">
      <h2><Icon name="rocket" size={16} /> VOIDAJ Journey</h2>
      <p className="fd-note">Separate from Basic, Pro and Prime. To stop all claiming at once, use Site switches → Journey rewards.</p>
      <div className="seg jn-tabs" role="tablist">{TABS.map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { setTab(id); setMsg({}) }}>{l}{id === 'checks' && d.held.length > 0 && <i className="jn-count">{d.held.length}</i>}</button>)}</div>
      {msg.ok && <p className="settings-note ok" role="status">{msg.ok}</p>}{msg.error && <p className="auth-error" role="alert">{msg.error}</p>}
      {!d.founder && !['checks', 'person'].includes(tab) && <p className="fd-note">Only founders can change these.</p>}
      {tab === 'checks' && <Checks d={d} run={run} busy={msg.busy} />}
      {tab === 'levels' && <Levels d={d} run={run} locked={locked} />}
      {tab === 'achievements' && <Things key="a" part="achievements" d={d} run={run} locked={locked} blank={ACH} one="achievement" text={(a) => a.how} stat={(a) => `${a.points} points · earned by ${num(a.earned)}${a.starts ? ` · from ${day(a.starts)}` : ''}${a.ends ? ` · until ${day(a.ends)}` : ''}`}>{(x, set) => <>
        <Field label="Name"><input value={x.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="What to do, in their words"><input value={x.how} maxLength={120} onChange={(e) => set({ how: e.target.value })} /></Field>
        <div className="settings-row"><Pick label="What it counts" value={x.measure} options={MEASURES} onChange={(measure) => set({ measure })} /><Num label="How many" min={1} value={x.target} onChange={(target) => set({ target })} /></div>
        <div className="settings-row"><Pick label="Group" value={x.group} options={GROUPS} onChange={(group) => set({ group })} /><Num label="Points" max={500} value={x.points} onChange={(points) => set({ points })} /><Pick label="Badge colour" value={x.style} options={STYLES.map((s) => [s, s[0].toUpperCase() + s.slice(1)])} onChange={(style) => set({ style })} /></div>
        <Dates x={x} set={set} /></>}</Things>}
      {tab === 'rewards' && <>
        <p className="fd-note">Frames cost nothing, so they start on. Everything else would normally be paid for, so it starts off until you decide.{!d.limitsOn && ' Room for one more only helps once creation limits are on.'}</p>
        <Things key="r" part="rewards" d={d} run={run} locked={locked} blank={REW} one="reward" text={(r) => rewardText(r, d)} stat={(r) => `${num(r.given)} given · ${num(r.claimed)} claimed${typeOf(r).credit ? ` · ${num(r.used)} used` : ''}${r.most ? ` · ${num(r.most)} at most` : ''}${r.worth ? ` · ${naira(r.cost)} so far` : ''}`}>{(x, set) => <>
          <Field label="Name"><input value={x.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Pick label="What it is" value={x.type} options={REWARD_TYPES.map((t) => [t.id, t.label])} onChange={(type) => set({ type, of: { frame: 'ocean', tool: d.tools[0]?.id, room: d.rooms[0]?.id }[type] || '', amount: type === 'promo' ? 3 : 1, uses: 1 })} />
          <p className="fd-note">{typeOf(x).about}</p>
          {x.type === 'frame' && <Pick label="Which frame" value={x.of} options={FRAMES} onChange={(of) => set({ of })} />}
          {x.type === 'tool' && <Pick label="Which tool" value={x.of} options={d.tools.map((t) => [t.id, t.label])} onChange={(of) => set({ of })} />}
          {x.type === 'room' && <div className="settings-row"><Pick label="Room for" value={x.of} options={d.rooms.map((t) => [t.id, t.label])} onChange={(of) => set({ of })} /><Num label="How many more" min={1} max={10} value={x.amount} onChange={(amount) => set({ amount })} /></div>}
          {x.type === 'promo' && <Pick label="Longest promotion" value={x.amount} options={PROMO_DAYS.map((n) => [n, `${n} days`])} onChange={(v) => set({ amount: Number(v) })} />}
          <Pick label="How people get it" value={x.way} options={WAYS} onChange={(way) => set({ way, level: x.level || 1 })} />
          {x.way === 'level' && <Pick label="Level" value={x.level} options={d.levels.slice(1).map((l) => [l.level, l.name])} onChange={(v) => set({ level: Number(v) })} />}
          {x.way === 'achievement' && <Pick label="Achievement" value={x.achievement} options={d.achievements.map((a) => [a.id, a.name])} onChange={(achievement) => set({ achievement })} />}
          {x.way === 'campaign' && <Field label="Campaign name"><input value={x.campaign || ''} maxLength={40} onChange={(e) => set({ campaign: e.target.value })} /></Field>}
          <div className="settings-row">{typeOf(x).credit && <Num label="Times it can be used" min={1} max={20} value={x.uses} onChange={(uses) => set({ uses })} />}<Num label="Days it lasts once claimed (0: for good)" value={x.days || 0} onChange={(v) => set({ days: v })} /></div>
          <div className="settings-row"><Num label="Most to give out (0: no limit)" value={x.most || 0} onChange={(most) => set({ most })} /><Num label="Worth in naira, for the totals" value={x.worth || 0} onChange={(worth) => set({ worth })} /></div>
          <Dates x={x} set={set} /></>}</Things></>}
      {tab === 'person' && <OnePerson d={d} locked={locked} />}
      {tab === 'locks' && <AdminUnlocks />}
    </section>
  )
}
