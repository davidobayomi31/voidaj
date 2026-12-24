// The shared Event & Community categories (src/categories.js) as UI: a
// picker for the create forms, the small tab on each card that says which
// category it falls under, and the row of filter chips on the list pages.
import { useState } from 'react'
import { CATEGORIES, findCategory, isCustom, customLabel, CUSTOM } from '../categories.js'
import { Icon } from './Icons.jsx'

// Picking "Other" opens a box to type your own (Nuel, Nov 29). A typed one
// is sent as "custom:<text>"; left empty it stays plain Other.
export function CategorySelect({ value, onChange, id = 'category', optional = false }) {
  const custom = isCustom(value)
  const [typing, setTyping] = useState(custom || value === 'other')
  const picked = custom ? 'other' : value || ''
  return (
    <>
      <select id={id} className="job-select" value={picked} aria-label="Category" required={!optional}
        onChange={(e) => { const v = e.target.value; setTyping(v === 'other'); onChange(v) }}>
        <option value="" disabled={!optional}>{optional ? 'None' : 'Pick a category'}</option>
        {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.id === 'other' ? 'Other (type your own)' : c.label}</option>)}
      </select>
      {typing && (
        <input className="cat-own" value={customLabel(value)} maxLength={40} autoFocus
          placeholder="Type your category, e.g. Photography walks" aria-label="Your own category"
          onChange={(e) => onChange(e.target.value.trim() ? CUSTOM + e.target.value : 'other')} />
      )}
    </>
  )
}

export function CategoryTag({ id, short = true }) {
  const c = findCategory(id)
  if (!c) return null
  return <span className="cat-tag" title={c.label}><Icon name={c.icon} size={11} /> {short ? c.short : c.label}</span>
}

// `counts` (optional) hides categories with nothing in them.
export function CategoryChips({ value, onChange, counts }) {
  const shown = counts ? CATEGORIES.filter((c) => counts[c.id]) : CATEGORIES
  return (
    <div className="chip-row cat-chips" role="tablist" aria-label="Categories">
      <button type="button" role="tab" aria-selected={!value} className={!value ? 'on' : ''} onClick={() => onChange('')}>All</button>
      {shown.map((c) => (
        <button key={c.id} type="button" role="tab" aria-selected={value === c.id} className={value === c.id ? 'on' : ''} onClick={() => onChange(value === c.id ? '' : c.id)}>
          <Icon name={c.icon} size={13} /> {c.short}
        </button>
      ))}
    </div>
  )
}
