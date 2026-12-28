// Choosing the card colour, the profile theme and the decorative badge. Each
// comes with a paid plan, or on its own for a month (server/plans.js).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { ChoicePicker, LookPicker } from './LookPicker.jsx'
import { DECOR } from '../decor.js'

export function ProfileLooks() {
  const { user, setUser } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const g = user.planGives || {}
  const save = async (body) => {
    setBusy(true); setError('')
    try { setUser(await api.setLook(body)) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  const badges = [{ id: '', mark: '–', label: 'None' }, ...DECOR]
  const parts = [
    { id: 'card', has: g.cardStyles, title: 'Card design', about: 'The colour of your digital card.', pick: (p) => <LookPicker label="Card colour" value={user.look || ''} onChange={(look) => save({ look })} {...p} /> },
    { id: 'theme', has: g.profileStyles, title: 'Profile theme', about: 'The colour at the top of your profile. A cover photo goes over it.', pick: (p) => <LookPicker label="Profile theme" value={user.profileLook || ''} onChange={(profileLook) => save({ profileLook })} {...p} /> },
    { id: 'decor', has: g.decor, title: 'Decorative badge', about: 'Shows beside your name. It’s for fun, not a verification.', pick: (p) => <ChoicePicker className="decor-picker" items={badges} picture={(d) => <i aria-hidden="true">{d.mark}</i>} label="Decorative badge" value={user.decor || ''} onChange={(decor) => save({ decor })} {...p} /> },
    { id: 'chat', has: g.chatStyles, title: 'Chat background', about: 'Behind your chats. Only you see it.', planOnly: true, pick: (p) => <LookPicker label="Chat background" value={user.chatLook || ''} onChange={(chatLook) => save({ chatLook })} {...p} /> },
  ]
  // What they have comes first, away from what they'd have to buy (Nuel, Dec 28).
  const mine = parts.filter((p) => p.has)
  const locked = parts.filter((p) => !p.has)
  const section = (p) => (
    <section key={p.id} className="card id-looks">
      <h3>{p.title}</h3>
      <p className="meta-dim">{p.has ? p.about : p.planOnly ? <>Comes with a paid plan. <Link to="/settings/plan">See plans</Link></> : <>Comes with a paid plan, or on its own. <Link to="/settings/plan">See plans and extras</Link></>}</p>
      {p.pick({ disabled: busy || !p.has, apart: !!p.has })}
    </section>
  )
  return (
    <>
      {mine.length > 0 && <h2 className="id-looks-head">Yours to use</h2>}
      {mine.map(section)}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {locked.length > 0 && <h2 className="id-looks-head">{mine.length ? 'Not yours yet' : 'Make it yours'}</h2>}
      {locked.map(section)}
    </>
  )
}
