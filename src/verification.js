// ── Is ID verification real? ─────────────────────────────────────────
// Yes: members send a photo of their ID and a selfie, and the VOIDAJ team
// approves it on the Admin page (server/id-checks.js). Matches the server
// flag in server/verification.js.
export const VERIFICATION_IS_REAL = true

// What to call the badge in the interface.
// Dec 18: the ID check is called "ID checked" so it can't be mixed up with
// the blue "Verified" check people request (see components/Badges.jsx).
export const verifiedLabel = () => (VERIFICATION_IS_REAL ? 'ID checked' : 'Demo badge')
export const verifiedLongLabel = () => (VERIFICATION_IS_REAL ? 'ID checked: a real person (photo ID and selfie checked by VOIDAJ)' : 'Demo badge — not a real ID check')

// The blue check: an approved "account" or "business" verification request.
export const hasBlueCheck = (u) => (u?.verifiedKinds || []).some((k) => k === 'account' || k === 'business')
export const BLUE_CHECK_NOTE = 'Verified by VOIDAJ: an authentic, notable account. Not an ID check.'

// Whether to paint the trust tick at all. While the badge is self-assigned
// it would be a lie next to someone's name, so it stays off.
export const showVerifiedTick = () => VERIFICATION_IS_REAL
