// Dashboard Settings -> Referral unlocks (David, Dec 23): switch each
// referral lock on or off. Off means the feature is open to everyone; every
// lock starts off while VOIDAJ is new. The gold ring and the free promotion
// block nobody, so they have no switch (server/unlocks.js).
import { useEffect, useState } from 'react'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'

export default function AdminUnlocks() {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { api.adminUnlocks().then(setData).catch((e) => setError(e.message)) }, [])

  const save = async (locks) => {
    setBusy(true); setError('')
    try { setData(await api.setAdminUnlocks(locks)) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  if (error && !data) return <p className="auth-error">{error}</p>
  if (!data) return <p className="meta-dim">Loading…</p>
  const onCount = data.switches.filter((s) => s.locked).length
  const all = (on) => save(Object.fromEntries(data.switches.map((s) => [s.id, on])))

  return (
    <div className="card">
      <p className="meta-dim">
        A locked feature opens once someone brings enough active friends or reaches that citizen level.
        Switched off, it’s open to everyone. {onCount === 0 ? 'Every lock is off right now, so everything is open to everyone.' : `${onCount} of ${data.switches.length} locks are on.`}
      </p>
      {data.overridden && <p className="unlock-note"><Icon name="info" size={15} /><span>The server setting REFERRAL_LOCKS=off is keeping every lock off, whatever these switches say.</span></p>}
      <div className="composer-foot" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className="btn ghost small" disabled={busy || onCount === 0} onClick={() => all(false)}>Turn all off</button>
        <button type="button" className="btn ghost small" disabled={busy || onCount === data.switches.length} onClick={() => all(true)}>Turn all on</button>
      </div>
      <table className="admin-table">
        <thead><tr><th style={{ textAlign: 'left' }}>Feature</th><th style={{ textAlign: 'left' }}>Opens at</th><th>Locked</th></tr></thead>
        <tbody>
          {data.switches.map((s) => (
            <tr key={s.id}>
              <th style={{ textAlign: 'left' }}>{s.name}</th>
              <td>{s.tierName} · {s.friends} friends</td>
              <td style={{ textAlign: 'center' }}>
                <label className="admin-check">
                  <input type="checkbox" checked={s.locked} disabled={busy} aria-label={`Lock ${s.name}`} onChange={(e) => save({ [s.id]: e.target.checked })} />
                  {s.locked ? 'On' : 'Off'}
                </label>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {error && <p className="auth-error">{error}</p>}
      <p className="meta-dim">Changes take effect straight away and are recorded in the audit log.</p>
    </div>
  )
}
