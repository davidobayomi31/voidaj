import { describe, it, expect } from 'vitest'
import { adTarget } from './AdsRail.jsx'

describe('where an advert goes', () => {
  it('opens our own pages in place, and nothing that only looks like ours', () => {
    const to = (link) => adTarget({ id: 'a1', link })
    expect(to('https://voidaj.com/event/e1?x=1')).toBe('/event/e1?x=1')
    expect(to('https://www.voidaj.com')).toBe('/')
    expect(to('')).toBe('/business/a1')
    // Left whole, so they open as outside links in a new tab.
    for (const link of ['https://voidaj.com/\\evil.example', 'https://voidaj.com//evil.example', 'https://voidaj.com/a\\b', 'https://shop.example/x']) expect(to(link)).toBe(link)
  })
})
