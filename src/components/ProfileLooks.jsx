// Choosing the card colour, the profile theme and the decorative badge. Each
// comes with a paid plan, or on its own for a month (server/plans.js).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { LookPicker } from './LookPicker.jsx'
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
  const note = (has, yes) => <p className="meta-dim">{has ? yes : <>Comes with a paid plan, or on its own. <Link to="/settings/plan">See plans and extras</Link></>}</p>
  return (
    <>
      <section className="card id-looks">
        <h2>Card design</h2>
        {note(g.cardStyles, 'The colour of your digital card.')}
        <LookPicker label="Card colour" value={user.look || ''} onChange={(look) => save({ look })} disabled={busy || !g.cardStyles} />
      </section>
      <section className="card id-looks">
        <h2>Profile theme</h2>
        {note(g.profileStyles, 'The colour at the top of your profile. A cover photo goes over it.')}
        <LookPicker label="Profile theme" value={user.profileLook || ''} onChange={(profileLook) => save({ profileLook })} disabled={busy || !g.profileStyles} />
      </section>
      <section className="card id-looks">
        <h2>Decorative badge</h2>
        {note(g.decor, 'Shows beside your name. It’s for fun, not a verification.')}
        <div className="decor-picker" role="radiogroup" aria-label="Decorative badge">
          {[{ id: '', mark: '–', label: 'None' }, ...DECOR].map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={(user.decor || '') === d.id} className={(user.decor || '') === d.id ? 'on' : ''} disabled={busy || !g.decor} onClick={() => save({ decor: d.id })}>
              <i aria-hidden="true">{d.mark}</i><span>{d.label}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="card id-looks">
        <h2>Chat background</h2>
        <p className="meta-dim">{g.chatStyles ? 'Behind your chats. Only you see it.' : <>Comes with a paid plan. <Link to="/settings/plan">See plans</Link></>}</p>
        <LookPicker label="Chat background" value={user.chatLook || ''} onChange={(chatLook) => save({ chatLook })} disabled={busy || !g.chatStyles} />
      </section>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </>
  )
}
