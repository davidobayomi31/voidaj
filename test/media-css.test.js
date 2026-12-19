// Guard for the feed photos (David, Dec 19: "this was not the first time ...
// I want to get this down so it doesn't happen again").
//
// The photo rules used to be spread over six stylesheets, and every fix
// added one more override that fought the others. They now live only in
// src/media.css, which main.jsx imports last. These tests fail if a rule for
// them turns up in any other stylesheet, if media.css stops being last, or if
// the two rules behind the Dec 19 bugs are taken out.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(__dirname, '..', 'src')
const OWNED = /\.media-(view|strip|photo|carousel|video|count|dots|arrow|zoom)\b/
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')

describe('photo and video styles live in one file', () => {
  it('no other stylesheet styles the photo strip', () => {
    const offenders = []
    for (const f of readdirSync(SRC).filter((n) => n.endsWith('.css') && n !== 'media.css')) {
      stripComments(readFileSync(join(SRC, f), 'utf8')).split('\n').forEach((line, i) => {
        if (OWNED.test(line)) offenders.push(`${f}:${i + 1}  ${line.trim()}`)
      })
    }
    expect(offenders, 'Move these rules into src/media.css').toEqual([])
  })

  it('media.css is the last stylesheet main.jsx imports', () => {
    const imports = [...readFileSync(join(SRC, 'main.jsx'), 'utf8').matchAll(/import '\.\/([\w-]+\.css)'/g)].map((m) => m[1])
    expect(imports.at(-1)).toBe('media.css')
  })

  it('keeps the two fixes for Nuel\'s Dec 19 video', () => {
    const css = stripComments(readFileSync(join(SRC, 'media.css'), 'utf8'))
    const strip = css.match(/\.media-strip\s*\{([^}]*)\}/)?.[1] || ''
    // Slides must not stretch to the tallest photo (the black box).
    expect(strip).toMatch(/align-items:\s*flex-start/)
    // The strip is its own layer, clipped by its carousel (stuck on iPhone).
    expect(strip).toMatch(/translateZ\(0\)/)
    expect(css).toMatch(/\.media-carousel\s*\{[^}]*overflow:\s*hidden/)
  })
})
