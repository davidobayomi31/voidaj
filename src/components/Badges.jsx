// ── Two different "verified" marks (David, Dec 18) ──────────────────
// ID checked (green shield): the VOIDAJ team checked a photo ID and a
//   selfie, so this is a real person. It's the anti-scam mark, and what
//   verified-only jobs ask for.
// Verified (blue seal, like Instagram's check): Nuel's request badge for an
//   authentic, notable account or business. No ID is needed for it, and it
//   says nothing about being checked for scams.
import { Icon } from './Icons.jsx'
import { decorOf } from '../decor.js'
import { showVerifiedTick, hasBlueCheck, verifiedLongLabel, BLUE_CHECK_NOTE } from '../verification.js'

export function BlueCheck({ size = 15, className = '' }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={`blue-check ${className}`} role="img" aria-label="Verified">
      <title>{BLUE_CHECK_NOTE}</title>
      <path fill="#1D9BF0" d="M12 1.5l2.4 1.8 3-.2 1 2.8 2.6 1.5-.6 2.9 1.3 2.7-2.2 2 .1 3-2.9.8-1.5 2.6-2.9-.7L12 22.5l-2.3-1.8-2.9.7-1.5-2.6-2.9-.8.1-3-2.2-2 1.3-2.7-.6-2.9 2.6-1.5 1-2.8 3 .2z" />
      <path d="m8 12.2 2.7 2.7L16.2 9.4" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IdCheck({ size = 14, className = '' }) {
  return <span className={`id-check ${className}`} title={verifiedLongLabel()}><Icon name="badge-check" size={size} /></span>
}

// What goes right after a member's name: the blue check, the shield, then
// the paid plan they're on. That one is a worded pill, never a round mark,
// so it can't be taken for a verification (Nuel, Dec 24).
export function PlanBadge({ user }) {
  if (!user?.plus) return null
  const name = user.plusName || 'Plus'
  return <span className={`plus-badge plus-${user.plus}`} title={`On the ${name} plan. It isn’t a verification.`}><Icon name={user.plus === 'business' ? 'briefcase' : 'star'} size={9} />{name}</span>
}
// A picture they picked for fun (src/decor.js).
export function DecorBadge({ user }) {
  const d = decorOf(user?.decor)
  return d ? <span className="decor-mark" role="img" aria-label={`Decorative badge: ${d.label}`} title="A decorative badge. It isn’t a verification.">{d.mark}</span> : null
}
export function NameBadges({ user, size = 14 }) {
  if (!user) return null
  const blue = hasBlueCheck(user)
  const id = showVerifiedTick() && user.idVerified
  if (!blue && !id && !user.plus && !user.decor) return null
  return <span className="name-badges">{blue && <BlueCheck size={size + 1} />}{id && <IdCheck size={size} />}<DecorBadge user={user} /><PlanBadge user={user} /></span>
}
