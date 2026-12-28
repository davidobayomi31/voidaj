// Turns what the QA robot wrote (qa-results/*.json, e2e/qa/robot.js) into one
// readable page: node scripts/qa-report.mjs [folder]
import fs from 'fs'

const dir = process.argv[2] || 'qa-results'
const all = fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8'))) : []
const cell = (s) => String(s).replace(/[|\n<>]/g, ' ').slice(0, 220)
const table = (kind, head) => {
  const seen = new Map()
  for (const r of all) for (const x of r[kind]) {
    const key = x.what.replace(/\d+/g, '#')
    const had = seen.get(key) || { ...x, screens: new Set(), times: 0 }
    had.screens.add(r.screen); had.times++
    seen.set(key, had)
  }
  const rows = [...seen.values()].sort((a, b) => b.times - a.times)
  return [`## ${head}: ${rows.length}`, '', ...(rows.length ? ['| What | Where | Screens | Times |', '|---|---|---|---|', ...rows.slice(0, 80).map((r) => `| ${cell(r.what)} | ${cell(r.where)} | ${[...r.screens].join(', ')} | ${r.times} |`)] : ['None.']), '']
}
const screens = [...new Set(all.map((r) => r.screen))]
console.log([
  '# QA robot', '',
  `Pressed ${all.reduce((n, r) => n + r.pressed, 0)} buttons on ${all.length} page checks (${screens.map((s) => `${s}: ${all.filter((r) => r.screen === s).length}`).join(', ') || 'nothing ran'}).`, '',
  ...table('bugs', 'Problems'),
  ...table('notes', 'Worth a look (these don’t fail the check)'),
].join('\n'))
