import { LOOKS } from '../looks.js'

// One choice out of several. With `apart`, what's in use now sits by itself
// above the rest (Nuel, Dec 28: "if something is purchased or applied it
// should be separate from the others").
export function ChoicePicker({ className, items, value, onChange, disabled, label, picture, apart = false }) {
  const now = apart ? items.find((x) => x.id === value) : null
  const button = (x) => (
    <button key={x.id || 'none'} type="button" role="radio" aria-checked={value === x.id} className={`${value === x.id ? 'on' : ''} ${now === x ? 'pick-now' : ''}`} disabled={disabled} onClick={() => onChange(x.id)}>
      {picture(x)}<span>{x.label}</span>
    </button>
  )
  return (
    <div className={className} role="radiogroup" aria-label={label}>
      {now && <p key="now-head" className="pick-head">In use now</p>}
      {now && button(now)}
      {now && <p key="more-head" className="pick-head">Change it to</p>}
      {items.filter((x) => x !== now).map(button)}
    </div>
  )
}

export function LookPicker(props) {
  return <ChoicePicker className="look-picker" items={LOOKS} picture={(l) => <i data-look={l.id || 'classic'} aria-hidden="true" />} {...props} />
}
