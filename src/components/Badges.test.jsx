// The two marks next to a name must never be confused (Dec 18):
// green "ID checked" = a real person, blue "Verified" = authentic account.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NameBadges } from './Badges.jsx'
import { hasBlueCheck, verifiedLabel, BLUE_CHECK_NOTE } from '../verification.js'

describe('verification wording', () => {
  it('calls the ID check "ID checked", never "Verified"', () => {
    expect(verifiedLabel()).toBe('ID checked')
  })
  it('gives the blue check only for account or business approvals', () => {
    expect(hasBlueCheck({ verifiedKinds: ['account'] })).toBe(true)
    expect(hasBlueCheck({ verifiedKinds: ['business'] })).toBe(true)
    expect(hasBlueCheck({ verifiedKinds: ['pro:Tailor'] })).toBe(false)
    expect(hasBlueCheck({ idVerified: true })).toBe(false)
    expect(hasBlueCheck(null)).toBe(false)
  })
  it('says the blue check is not an ID check', () => {
    expect(BLUE_CHECK_NOTE).toMatch(/not an ID check/i)
  })
})

describe('NameBadges', () => {
  it('shows nothing for an ordinary member', () => {
    const { container } = render(<NameBadges user={{ name: 'A' }} />)
    expect(container).toBeEmptyDOMElement()
  })
  it('shows only the blue check for a verified account without an ID check', () => {
    const { container } = render(<NameBadges user={{ verifiedKinds: ['account'] }} />)
    expect(screen.getByRole('img', { name: 'Verified' })).toBeInTheDocument()
    expect(container.querySelector('.id-check')).toBeNull()
  })
  it('shows only the ID shield for someone ID checked without a blue check', () => {
    const { container } = render(<NameBadges user={{ idVerified: true }} />)
    expect(container.querySelector('.id-check')).not.toBeNull()
    expect(screen.queryByRole('img', { name: 'Verified' })).toBeNull()
  })
  it('shows both, blue first, when someone has both', () => {
    const { container } = render(<NameBadges user={{ idVerified: true, verifiedKinds: ['business'] }} />)
    const kids = [...container.querySelector('.name-badges').children]
    expect(kids[0].classList.contains('blue-check')).toBe(true)
    expect(kids[1].classList.contains('id-check')).toBe(true)
  })
})
