// Referral unlocks in the app (server/unlocks.js has the rules). Extras
// open at 5, 15, 30 and 50 active friends, or at the matching citizen
// level. The server decides; this only shows what's open and what's locked.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from './state.jsx'
import * as api from './api.js'
import { Icon } from './components/Icons.jsx'

// One request per page load, shared by every screen that asks.
let cached = null
let cachedFor = null
const listeners = new Set()

export function refreshUnlocks() {
  cached = cachedFor ? api.myUnlocks().catch(() => null) : null
  cached?.then((d) => listeners.forEach((fn) => fn(d)))
  return cached
}

// { data, has(id), ready }. Signed out, nothing is unlocked.
export function useUnlocks() {
  const user = useApp()?.user // no app around it (some tests): signed out
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!user) { setData(null); return undefined }
    if (cachedFor !== user.id || !cached) { cachedFor = user.id; refreshUnlocks() }
    let live = true
    cached?.then((d) => { if (live) setData(d) })
    const fn = (d) => { if (live) setData(d) }
    listeners.add(fn)
    return () => { live = false; listeners.delete(fn) }
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return { data, ready: !!data, has: (id) => !!data?.unlocked?.includes(id) }
}

// What a locked extra says, with the way to unlock it. `tier` is a tier
// from the server ({ name, friends }).
export function LockedNote({ name, tierName, friends, compact = false }) {
  return (
    <div className={`unlock-note ${compact ? 'compact' : ''}`} role="note">
      <Icon name="lock" size={compact ? 13 : 15} />
      <span>
        <b>{name} unlocks at {tierName}.</b>{' '}
        Bring {friends} active friends to VOIDAJ, or reach {tierName} as a citizen.{' '}
        <Link to="/invite">See how</Link>
      </span>
    </div>
  )
}

// The note for an unlock by its id, from the tiers in `data`.
export function LockedNoteFor({ data, id, compact }) {
  const tier = data?.tiers?.find((t) => t.unlocks.some((u) => u.id === id))
  if (!tier) return null
  const u = tier.unlocks.find((x) => x.id === id)
  return <LockedNote name={u.name} tierName={tier.name} friends={tier.friends} compact={compact} />
}

// How far along the next tier is, as words.
export function nextStepText(d) {
  if (!d) return ''
  if (!d.next) return 'You’ve unlocked everything.'
  const n = d.next.friendsToGo
  return `${n} more active ${n === 1 ? 'friend' : 'friends'} to ${d.next.name}`
}
