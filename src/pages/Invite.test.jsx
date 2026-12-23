// Invite & Unlock (Dec 23): the tiers, progress and what's next.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { tierState } from './Invite.jsx'
import Invite from './Invite.jsx'
import { LockedNote, nextStepText } from '../unlocks.jsx'

const { TIERS } = vi.hoisted(() => ({ TIERS: [
  { tier: 1, name: 'Resident', friends: 5, unlocks: [{ id: 'photo-filters', name: '4 more photo filters', blurb: '' }, { id: 'custom-title', name: 'A custom profile title', blurb: '' }] },
  { tier: 2, name: 'Neighbour', friends: 15, unlocks: [{ id: 'disappearing-messages', name: 'Disappearing messages', blurb: '' }, { id: 'status-extras', name: 'Status extras', blurb: '' }] },
  { tier: 3, name: 'Local Voice', friends: 30, unlocks: [{ id: 'start-community', name: 'Start a community', blurb: '' }, { id: 'free-promotion', name: 'A free promotion every month', blurb: '' }] },
  { tier: 4, name: 'Community Pillar', friends: 50, unlocks: [{ id: 'live-first', name: 'Host Live rooms first', blurb: '' }, { id: 'gold-ring', name: 'A gold profile ring', blurb: '' }] },
] }))

vi.mock('../state.jsx', () => ({ useApp: () => ({ user: null, loading: false }) }))
const { table } = vi.hoisted(() => ({ table: { anyLocked: true } }))
vi.mock('../api.js', () => ({ unlockTiers: () => Promise.resolve({ tiers: TIERS, anyLocked: table.anyLocked }), myUnlocks: () => Promise.resolve(null) }))

describe('Invite & Unlock', () => {
  it('shows every tier and what it unlocks, signed out too', async () => {
    render(<MemoryRouter><Invite /></MemoryRouter>)
    expect(await screen.findByText('Start a community')).toBeInTheDocument()
    for (const t of TIERS) expect(screen.getByText(t.name)).toBeInTheDocument()
    expect(screen.getByText(/30 active friends, or reach Local Voice/)).toBeInTheDocument()
    expect(screen.getByText('Sign up to get your invite link')).toBeInTheDocument()
  })

  it('shows no locks while an admin has them all switched off', async () => {
    table.anyLocked = false
    try {
      render(<MemoryRouter><Invite /></MemoryRouter>)
      expect(await screen.findByText('Everything is open to everyone right now')).toBeInTheDocument()
      expect(screen.getAllByText('Open to everyone')).toHaveLength(4)
    } finally { table.anyLocked = true }
  })

  it('labels each tier as unlocked or how many to go', () => {
    const d = { friends: 7 }
    expect(tierState({ ...TIERS[0], unlocked: true, byFriends: true }, d)).toEqual({ label: 'Unlocked', on: true })
    expect(tierState({ ...TIERS[2], unlocked: true, byFriends: false, byLevel: true }, d)).toEqual({ label: 'Unlocked by level', on: true })
    expect(tierState({ ...TIERS[1], unlocked: false }, d)).toEqual({ label: '8 to go', on: false })
  })

  it('says how many friends to the next tier', () => {
    expect(nextStepText({ next: { name: 'Neighbour', friendsToGo: 1 } })).toBe('1 more active friend to Neighbour')
    expect(nextStepText({ next: { name: 'Resident', friendsToGo: 3 } })).toBe('3 more active friends to Resident')
    expect(nextStepText({ next: null })).toBe('You’ve unlocked everything.')
  })

  it('points a locked extra to the invite page', () => {
    render(<MemoryRouter><LockedNote name="Start a community" tierName="Local Voice" friends={30} /></MemoryRouter>)
    expect(screen.getByText('Start a community unlocks at Local Voice.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See how' })).toHaveAttribute('href', '/invite')
  })
})
