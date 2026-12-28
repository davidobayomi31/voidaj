// Every `something.name` used from a file imported whole (import * as api)
// has to exist there. The builder and the linter don't check: the Journey
// page's news switch called api.updateMe, which was never written, and only
// failed when pressed (Dec 28, found by the QA robot).
import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]))
const plain = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')
const exported = (file) => {
  const t = plain(fs.readFileSync(file, 'utf8'))
  const names = new Set([...t.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/g)].map((m) => m[1]))
  for (const m of t.matchAll(/export\s*\{([^}]*)\}/g)) for (const n of m[1].split(',')) names.add(n.trim().split(/\s+as\s+/).pop())
  return names
}

describe('calls to functions that don’t exist', () => {
  it('finds none', () => {
    const missing = []
    for (const f of [...walk('src'), ...walk('server')].filter((x) => /\.jsx?$/.test(x) && !/\.test\./.test(x))) {
      const t = plain(fs.readFileSync(f, 'utf8'))
      for (const [, as, from] of t.matchAll(/import\s*\*\s*as\s+([\w$]+)\s+from\s*['"](\.[^'"]+)['"]/g)) {
        const has = exported(path.join(path.dirname(f), from))
        for (const [, name] of t.matchAll(new RegExp(`(?<![\\w$./])${as}\\.([\\w$]+)`, 'g'))) if (!has.has(name)) missing.push(`${f}: ${as}.${name}`)
      }
    }
    expect([...new Set(missing)]).toEqual([])
  })
})
