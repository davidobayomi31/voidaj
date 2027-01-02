// Tells people what a check found, on GitHub itself, so nobody has to go
// looking through run pages (David, Jan 2).
//   node scripts/qa-tell.mjs --file report.md --name "QA robot" --result success|failure [--pr 12]
// With --pr: one comment on the pull request, rewritten on every run.
// Without: one open issue for this check. It's opened when the check fails,
// gets a new comment each time it fails again, and closes when it passes.
//
// The repo is public, so only hand this reports that are safe to read by
// anyone: the robot's made-up people, or the live check's lines, which never
// carry page text or anybody's name.
import fs from 'fs'
import { execFileSync } from 'child_process'
import { pathToFileURL } from 'url'

const MOST = 60_000 // GitHub refuses anything over 65,536 characters

export const mark = (name) => `<!-- voidaj-check: ${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')} -->`
export function message({ name, report, passed, run }) {
  const body = report.trim() || 'The check stopped before it could write a report. Open the run to see why.'
  return [mark(name), `${passed ? '✅' : '❌'} **${name}: ${passed ? 'nothing broken' : 'found problems'}**${run ? ` · [open the run](${run})` : ''}`, '',
    body.length > MOST ? `${body.slice(0, MOST)}\n\n…the rest is on the run’s page.` : body].join('\n')
}
// What to do, given what's already there.
export function plan({ pr, passed, had }) {
  if (pr) return had ? 'rewrite' : 'comment'
  if (passed) return had ? 'close' : 'nothing'
  return had ? 'again' : 'open'
}

export function tell({ name, report, passed, pr, repo, run, gh }) {
  const body = message({ name, report, passed, run })
  const api = (path, method, data) => gh(['api', `repos/${repo}/${path}`, ...(method ? ['--method', method, '--input', '-'] : ['--paginate', '--slurp'])], data && JSON.stringify(data))
  // Only what this check wrote itself: anyone can write the mark in a comment.
  const ours = (x) => x.user?.login === 'github-actions[bot]' && String(x.body || '').includes(mark(name))
  const list = (path) => JSON.parse(api(path) || '[]').flat()
  if (pr) {
    const had = list(`issues/${pr}/comments?per_page=100`).find(ours)
    const what = plan({ pr, passed, had })
    if (what === 'rewrite') api(`issues/comments/${had.id}`, 'PATCH', { body })
    else api(`issues/${pr}/comments`, 'POST', { body })
    return what
  }
  const had = list('issues?state=open&per_page=100').find((x) => !x.pull_request && ours(x))
  const what = plan({ passed, had })
  if (what === 'open') api('issues', 'POST', { title: `${name} found problems`, body, labels: ['bug'] })
  if (what === 'again') api(`issues/${had.number}/comments`, 'POST', { body })
  if (what === 'close') {
    api(`issues/${had.number}/comments`, 'POST', { body })
    api(`issues/${had.number}`, 'PATCH', { state: 'closed', state_reason: 'completed' })
  }
  return what
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? '' : process.argv[i + 1] || '' }
  const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id, GITHUB_SERVER_URL: site = 'https://github.com' } = process.env
  const report = fs.existsSync(arg('file')) ? fs.readFileSync(arg('file'), 'utf8') : ''
  const gh = (args, input) => execFileSync('gh', args, { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  console.log(`${arg('name')}: ${tell({ name: arg('name'), report, passed: arg('result') === 'success', pr: arg('pr'), repo, run: id && `${site}/${repo}/actions/runs/${id}`, gh })}`)
}
