// Type to find your bank, then pick it from the ones Paystack can pay
// (David, Dec 24: "make the add bank a way to type in a bank"). Only a bank
// from the list counts, so nobody saves one that can't be paid.
import { useId, useMemo, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'

// What people call a bank when it isn't the name on Paystack's list.
const ALSO = {
  'guaranty trust': 'gtb gtbank gt bank', 'united bank for africa': 'uba', 'first city monument': 'fcmb',
  'first bank of nigeria': 'fbn firstbank', 'stanbic ibtc': 'stanbic', moniepoint: 'monie point', palmpay: 'palm pay', opay: 'o pay paycom',
}
const plain = (s) => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const MAX = 40

export function findBanks(banks, text) {
  const words = plain(text).split(' ').filter(Boolean)
  const seen = new Set()
  const rows = []
  for (const b of banks) {
    const name = plain(b.name)
    const key = `${b.code} ${name}`
    if (seen.has(key)) continue
    seen.add(key)
    const extra = Object.entries(ALSO).filter(([k]) => name.includes(k)).map(([, v]) => v).join(' ')
    const parts = `${name} ${extra}`.split(' ')
    if (!words.every((w) => parts.some((p) => p.startsWith(w)))) continue
    // Names that start with what was typed come first.
    rows.push({ ...b, rank: words.length && (name.startsWith(words.join(' ')) || extra.split(' ').includes(words[0])) ? 0 : 1 })
  }
  return rows.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
}

export function BankPicker({ banks, value, onChange, others = false }) {
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const input = useRef(null)
  const all = useMemo(() => findBanks(banks || [], text), [banks, text])
  const shown = all.slice(0, MAX)
  const pick = (b) => { onChange(b.code); setText(b.name); setOpen(false) }
  const type = (e) => { setText(e.target.value); setOpen(true); setAt(0); if (value) onChange('') }
  const keys = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return setOpen(true)
      const next = Math.max(0, Math.min(shown.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
      setAt(next)
      document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && open) {
      e.preventDefault() // picks a bank instead of sending the form
      if (shown[at]) pick(shown[at])
    } else if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false) }
  }
  return (
    <div className="settings-field bank-picker">
      <label className="settings-label" htmlFor={id}>Bank</label>
      <span className="bank-box">
        <input ref={input} id={id} value={text} onChange={type} onKeyDown={keys} onFocus={() => setOpen(!value)} onBlur={() => setOpen(false)}
          role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && shown[at] ? `${id}-${at}` : undefined}
          autoComplete="off" autoCorrect="off" spellCheck={false} disabled={!banks} placeholder={banks ? 'Type your bank’s name' : 'Loading banks…'} />
        {value && <Icon name="check" size={16} />}
      </span>
      {open && banks && (shown.length ? (
        <ul id={`${id}-list`} className="bank-list" role="listbox" aria-label="Banks">
          {shown.map((b, i) => (
            <li key={`${b.code} ${b.name}`} id={`${id}-${i}`} role="option" aria-selected={i === at} className={i === at ? 'on' : ''}
              onMouseDown={(e) => { e.preventDefault(); pick(b) }}>{b.name}</li>
          ))}
          {all.length > MAX && <li className="bank-more" role="presentation" onMouseDown={(e) => e.preventDefault()}>Keep typing to see more</li>}
        </ul>
      ) : (
        <p className="bank-none" role="status">No Nigerian bank matches “{text.trim()}”. Check the spelling, or try part of the name. {others ? 'For a Canadian or US bank, pick that country above.' : 'Banks in Canada, the US and other countries can’t be paid yet.'}</p>
      ))}
      <span className="meta-dim settings-hint">{others ? '' : 'Nigerian banks only for now. '}You only need this to get paid. To hire someone, add a card below.</span>
    </div>
  )
}
