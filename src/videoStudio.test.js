// Camera Studio, first version (Dec 23): trim, cover and text helpers.
import { describe, it, expect } from 'vitest'
import { clampTrim, isTrimmed, clipLength, clipSrc, cleanText, cleanPosition, textY, wrapText, TEXT_MAX } from './videoStudio.js'

describe('trim', () => {
  it('keeps a trim inside the video', () => {
    expect(clampTrim(-3, 99, 30)).toEqual({ start: 0, end: 30 })
    expect(clampTrim(4.26, 12.34, 30)).toEqual({ start: 4.3, end: 12.3 })
  })

  it('never leaves less than a second', () => {
    expect(clampTrim(10, 10.2, 30)).toEqual({ start: 10, end: 11 })
    expect(clampTrim(29.8, 30, 30)).toEqual({ start: 29, end: 30 })
  })

  it('caps the clip at the longest a post can play', () => {
    expect(clampTrim(5, 100, 120, 60)).toEqual({ start: 5, end: 65 })
  })

  it('does nothing before the length is known', () => {
    expect(clampTrim(3, 8, 0)).toEqual({ start: 0, end: 0 })
  })

  it('knows when something was cut off, and how long the clip plays', () => {
    expect(isTrimmed({ duration: 20 })).toBe(false)
    expect(isTrimmed({ duration: 20, start: 0, end: 20 })).toBe(false)
    expect(isTrimmed({ duration: 20, start: 2 })).toBe(true)
    expect(isTrimmed({ duration: 20, end: 15 })).toBe(true)
    expect(clipLength({ duration: 20, start: 2, end: 9.5 })).toBe(7.5)
    expect(clipLength({ duration: 20, start: 5 })).toBe(15)
    expect(clipLength({ duration: 20 })).toBe(20)
  })

  it('loads a trimmed video from its start, and old ones at their first frame', () => {
    expect(clipSrc({ src: '/v.mp4', start: 2, end: 9.5 })).toBe('/v.mp4#t=2,9.5')
    expect(clipSrc({ src: '/v.mp4', start: 3 })).toBe('/v.mp4#t=3')
    expect(clipSrc({ src: '/v.mp4', poster: '/p.jpg' })).toBe('/v.mp4')
    expect(clipSrc({ src: '/v.mp4' })).toBe('/v.mp4#t=0.1')
  })
})

describe('text', () => {
  it('is one short line', () => {
    expect(cleanText('  Big\n\nsale   today ')).toBe('Big sale today')
    expect(cleanText('a'.repeat(200))).toHaveLength(TEXT_MAX)
    expect(cleanText(null)).toBe('')
  })

  it('sits at the top, middle or bottom', () => {
    expect(cleanPosition('top')).toBe('top')
    expect(cleanPosition('sideways')).toBe('bottom')
    expect(textY('top', 1000, 50)).toBeCloseTo(55)
    expect(textY('middle', 1000, 50)).toBe(500)
    expect(textY('bottom', 1000, 50)).toBeCloseTo(945)
  })

  it('wraps to fit the picture', () => {
    const measure = (s) => s.length * 10
    expect(wrapText('one two three four', 90, measure)).toEqual(['one two', 'three', 'four'])
    expect(wrapText('short', 500, measure)).toEqual(['short'])
  })
})
