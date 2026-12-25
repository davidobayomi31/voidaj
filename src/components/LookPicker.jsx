import { LOOKS } from '../looks.js'

export function LookPicker({ value, onChange, disabled, label }) {
  return (
    <div className="look-picker" role="radiogroup" aria-label={label}>
      {LOOKS.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={value === l.id} className={value === l.id ? 'on' : ''} disabled={disabled} onClick={() => onChange(l.id)}>
          <i data-look={l.id || 'classic'} aria-hidden="true" /><span>{l.label}</span>
        </button>
      ))}
    </div>
  )
}
