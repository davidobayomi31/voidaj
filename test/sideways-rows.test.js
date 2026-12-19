// Guard for sideways-scrolling rows: tab rows, chip rows, rails, photo strips
// (Nuel's video, Dec 19: the Community tabs went blank, then came back cut off).
//
// In CSS, `overflow-x: auto` on its own quietly makes the row scrollable up
// and down too. Any tab or pill even 1px taller than its row lets a swipe
// push the whole row up out of sight. So every rule that scrolls sideways
// must also say what happens vertically (normally `overflow-y: hidden`).
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(__dirname, '..', 'src')

describe('sideways rows never scroll up and down', () => {
  it('every overflow-x: auto/scroll rule also sets overflow-y', () => {
    const offenders = []
    for (const f of readdirSync(SRC).filter((n) => n.endsWith('.css'))) {
      const css = readFileSync(join(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        const [, selector, body] = m
        if (/overflow-x:\s*(auto|scroll)/.test(body) && !/overflow-y:/.test(body)) offenders.push(`${f}: ${selector.trim()}`)
      }
    }
    expect(offenders, 'Add overflow-y: hidden to these rules').toEqual([])
  })
})
