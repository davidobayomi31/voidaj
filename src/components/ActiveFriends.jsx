// Friends on VOIDAJ right now (Nuel, Nov 29: "a spot that show all active
// friends at the moment"). People you're connected to or follow who were
// around in the last few minutes; tap one to message them. Refreshes every
// minute while Home is open.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api.js'
import { Avatar } from './bits.jsx'

export function ActiveFriends() {
  const [people, setPeople] = useState(null)
  useEffect(() => {
    let live = true
    const load = () => api.activeFriends().then((p) => live && setPeople(p)).catch(() => live && setPeople((x) => x || []))
    load()
    const t = setInterval(load, 60 * 1000)
    return () => { live = false; clearInterval(t) }
  }, [])
  if (!people) return null
  return (
    <section className="active-friends" aria-label="Friends active now">
      <div className="af-head">
        <span className="af-dot" aria-hidden="true" />
        <b>Active now</b>
        <span className="meta-dim">{people.length ? `${people.length} ${people.length === 1 ? 'friend' : 'friends'}` : 'No friends online right now'}</span>
      </div>
      {people.length > 0 && (
        <div className="af-row">
          {people.map((p) => (
            <Link key={p.id} to={`/chats?dm=${p.id}`} className="af-person" title={`Message ${p.name}`}>
              <Avatar user={p} size={44} />
              <span>{p.name.split(' ')[0]}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
