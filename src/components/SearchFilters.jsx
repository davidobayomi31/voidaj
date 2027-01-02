// The Filters button and panel on Explore (src/searchFilters.js).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { Icon } from './Icons.jsx'
import { KNOWN_CITIES } from '../places.js'
import { CATEGORIES } from '../categories.js'
import { PRICE, SORT, WHEN, filtersFor, inUse } from '../searchFilters.js'

export function SearchFilters({ value, kind, onChange, onClear }) {
  const { user } = useApp()
  const [open, setOpen] = useState(false)
  const has = !!user?.planGives?.searchFilters
  const shows = filtersFor(kind)
  const n = has ? inUse(value, kind).length + (value.sort ? 1 : 0) : 0
  const pick = (k, label, any, options) => (shows.includes(k) || k === 'sort') && (
    <label className="field"><span>{label}</span>
      <select className="job-select" value={value[k]} onChange={(e) => onChange(k, e.target.value)}>
        <option value="">{any}</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  )
  const tick = (k, label) => shows.includes(k) && (
    <label className="check-row"><input type="checkbox" checked={!!value[k]} onChange={(e) => onChange(k, e.target.checked ? '1' : '')} /><span>{label}</span></label>
  )
  return (
    <div className="sf">
      <button type="button" className="btn ghost small" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <Icon name="filter" size={14} /> <span className="sf-word">Filters</span>{n ? ` · ${n}` : ''}
      </button>
      {open && !has && <p className="card sf-panel">Filter by city, date, price and more with a paid plan. <Link to={user ? '/settings/plan' : '/auth'}>{user ? 'See plans' : 'Sign in'}</Link></p>}
      {open && has && (
        <div className="card sf-panel" role="group" aria-label="Filters">
          <div className="sf-grid">
            {shows.includes('city') && <label className="field"><span>City</span><input className="job-input" value={value.city} maxLength={60} placeholder="Any city" list="sf-cities" onChange={(e) => onChange('city', e.target.value)} /><datalist id="sf-cities">{[...new Set(KNOWN_CITIES.map((c) => c.name))].map((c) => <option key={c} value={c} />)}</datalist></label>}
            {pick('cat', 'Category', 'Any category', CATEGORIES.map((c) => [c.id, c.label]))}
            {pick('when', kind === 'events' ? 'Happening' : kind === 'all' ? 'Date' : 'Posted', 'Any time', WHEN)}
            {pick('price', 'Event price', 'Free or paid', PRICE)}
            {pick('sort', 'Order', 'Usual order', SORT)}
          </div>
          {tick('checked', kind === 'people' ? 'ID checked only' : 'Checked by VOIDAJ only')}
          {tick('photos', 'With photos or video')}
          {n > 0 && <button type="button" className="link-btn" onClick={onClear}>Clear filters</button>}
        </div>
      )}
    </div>
  )
}
