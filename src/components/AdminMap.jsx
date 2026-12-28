// Admin → Settings → Map: switch the map, or one kind of thing on it, off.
import { useEffect, useState } from 'react'
import * as api from '../api.js'

const LABELS = { event: 'Events', community: 'Communities', job: 'Jobs', service: 'Services', business: 'Businesses' }
export function AdminMap() {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.adminMap().then(setD).catch((e) => setError(e.message)) }, [])
  if (!d) return <p className="meta-dim">{error || 'Loading…'}</p>
  const save = async (body) => { setBusy(true); setError(''); try { setD(await api.saveAdminMap(body)) } catch (e) { setError(e.message) } setBusy(false) }
  return (
    <section className="card price-group">
      <h3>Map</h3>
      <p className="meta-dim">{d.founder ? 'Changes apply straight away.' : 'Only founders can change this.'} Exact spots are only ever shown for public events. Everything else is shown by area or city.</p>
      <label className="check-row"><input type="checkbox" checked={d.on} disabled={!d.founder || busy} onChange={(e) => save({ on: e.target.checked })} /><span><b>Map open</b> · off takes it away for everyone</span></label>
      {Object.entries(LABELS).map(([k, label]) => <label key={k} className="check-row"><input type="checkbox" checked={d.kinds[k]} disabled={!d.founder || !d.on || busy} onChange={(e) => save({ kinds: { [k]: e.target.checked } })} /><span>{label}</span></label>)}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  )
}
