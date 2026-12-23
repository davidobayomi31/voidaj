// Photo filters (Dec 23): four for everyone, four more with Resident.
import { describe, it, expect } from 'vitest'
import { PHOTO_FILTERS, cssFilter, filterMatrix, applyFilter, filterById } from './photoFilters.js'

const px = (r, g, b) => new Uint8ClampedArray([r, g, b, 255])

describe('photo filters', () => {
  it('has four filters for everyone and four that Resident unlocks', () => {
    expect(PHOTO_FILTERS.filter((f) => !f.unlock).map((f) => f.name)).toEqual(['Original', 'Bright', 'Warm', 'Mono'])
    expect(PHOTO_FILTERS.filter((f) => f.unlock === 'photo-filters').map((f) => f.name)).toEqual(['Vintage', 'Cool', 'Drama', 'Fade'])
  })

  it('writes the preview as a CSS filter', () => {
    expect(cssFilter([])).toBe('none')
    expect(cssFilter([['sepia', 0.5], ['hue-rotate', -12]])).toBe('sepia(0.5) hue-rotate(-12deg)')
  })

  it('leaves the photo alone with Original', () => {
    expect([...applyFilter(px(10, 120, 240), filterById('none').steps)]).toEqual([10, 120, 240, 255])
    expect(filterMatrix([])).toEqual([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]])
  })

  it('turns colour grey with a full grayscale', () => {
    const [r, g, b] = applyFilter(px(200, 40, 90), [['grayscale', 1]])
    expect(r).toBe(g)
    expect(g).toBe(b)
  })

  it('applies steps in order, like CSS', () => {
    // Brighten then raise contrast is not the same as the other way round.
    const a = [...applyFilter(px(90, 90, 90), [['brightness', 1.2], ['contrast', 3]])]
    const b = [...applyFilter(px(90, 90, 90), [['contrast', 3], ['brightness', 1.2]])]
    expect(a[0]).toBe(69) // 108 * 3 - 255
    expect(b[0]).toBe(18) // (270 - 255) * 1.2
  })

  it('keeps values inside 0 to 255', () => {
    expect([...applyFilter(px(250, 250, 250), [['brightness', 2]])].slice(0, 3)).toEqual([255, 255, 255])
  })
})
