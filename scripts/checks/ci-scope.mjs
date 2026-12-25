// Says what CI needs to run for a pull request, as lines for $GITHUB_OUTPUT. Its first argument is the commit the pull
// request would merge into; without one (a push to main, a run by hand) everything runs.
//
// Only a change that cannot reach a part skips it, and a path this does not know always runs everything:
//   tests   every test and build: skipped when only documents changed.
//   app     building, starting and installing the desktop app: also skipped when only the phone app, the site or
//           tests changed, which are not in it.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const DOCUMENT = /^(docs\/.+|[A-Z_]+\.md|\.github\/(ISSUE_TEMPLATE\/.+|[A-Za-z_]+\.md))$/
const OUTSIDE_THE_APP = /^(apps\/(mobile|site)\/.+|(apps|packages)\/[^/]+\/test\/.+)$/

export function scopeOf(files) {
  // No files means the difference could not be read as expected, so nothing is left out.
  if (!files.length) return { tests: true, app: true }
  const left = files.filter((file) => !DOCUMENT.test(file))
  return { tests: left.length > 0, app: left.some((file) => !OUTSIDE_THE_APP.test(file)) }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const base = process.argv[2]
  const files = base
    ? execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD'], { encoding: 'utf8' })
        .split('\0')
        .filter(Boolean)
    : []
  for (const [name, value] of Object.entries(scopeOf(files))) console.log(`${name}=${value}`)
}
