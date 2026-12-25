// `pnpm check:changed`: what an agent runs before it hands work over (ramu.json `stack.quickCheck`). It checks this
// branch's changes, committed or not: format and lint of the changed files, types, unused code, duplicate catalog keys
// and the test files that belong to the change, side by side within what the computer has free. CI runs every test.
//
//   pnpm check:changed                 compares with where this branch left origin/main
//   pnpm check:changed <ref>           compares with where it left <ref>
//   pnpm check:changed --compact       prints only what failed, and the summary
//   pnpm check:changed --format        formats the changed files first
//
// A run on exactly what passed last says so and ends.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { report, runSteps } from './checks/run-steps.mjs'
import { testKey } from './checks/test-cache.mjs'
import {
  CACHE,
  CATALOG_STEP,
  KNIP_STEP,
  RESULTS_STEP,
  ROOT,
  cacheFolder,
  changedFiles,
  contentOf,
  filesToCheck,
  formatStep,
  lintSteps,
  projectFiles,
  relatedTests,
  sha,
  typeSteps,
} from './checks/workspace.mjs'

const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    compact: { type: 'boolean', default: false },
    format: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '600' },
  },
})
const ref = positionals[0] ?? 'origin/main'
const CODE = /\.([cm]?[jt]sx?|astro|json|ya?ml)$|(^|\/)package\.json$/

const change = () => {
  const { base, files } = changedFiles(ROOT, ref)
  return { files, key: sha(testKey(), base, ...files.flatMap((file) => [file, contentOf(ROOT, file)])) }
}
let now = change()
if (!now.files.length) {
  console.log(`Nothing has changed since ${ref}.`)
  process.exit(0)
}
const memory = join(ROOT, CACHE, 'changed.json')
try {
  const last = JSON.parse(readFileSync(memory, 'utf8'))
  if (last.key === now.key) {
    console.log(`Nothing has changed since the last pass.\n${last.summary}`)
    process.exit(0)
  }
} catch {
  // No earlier pass.
}

const timeoutMs = Number(values.timeout) * 1000
const options = { compact: values.compact, timeoutMs }
const cache = cacheFolder()
if (values.format) {
  const present = filesToCheck(now.files)
  if (present.length && !report('Format', await runSteps([formatStep(present, { cache, write: true })], options)))
    process.exit(1)
  now = change()
}
const { files } = now
const paths = filesToCheck(files)
const code = files.some((file) => CODE.test(file))
const { tests, left } = relatedTests(files, projectFiles())
const site = files.some((file) => /^(apps\/site\/|packages\/|pnpm-lock|package\.json|tsconfig)/.test(file))
const steps = [
  ...(code ? [RESULTS_STEP, ...typeSteps(site)] : []),
  CATALOG_STEP,
  ...(paths.length ? [formatStep(paths, { cache }), ...lintSteps(paths, { cache })] : []),
  ...(code ? [KNIP_STEP] : []),
  ...(tests.length
    ? [
        {
          name: `tests of this change (${tests.length} ${tests.length === 1 ? 'file' : 'files'})`,
          weight: 2,
          after: code ? ['rpc results'] : [],
          commands: [['node', 'scripts/test.mjs', '--no-results', ...tests]],
        },
      ]
    : []),
]
console.log(`Checking ${files.length} changed ${files.length === 1 ? 'file' : 'files'} since ${ref}.`)
const results = await runSteps(steps, options)
const ok = report('Check of this change', results)
const notes = [
  ...(left ? [`${left} more test files use the changed code; CI runs them.`] : []),
  ...(code && !tests.length ? ['No test names the changed code.'] : []),
]
for (const note of notes) console.log(note)
if (!ok) {
  console.log('`pnpm check:changed --format` fixes formatting. `pnpm test <file>` runs one test file.')
  process.exit(1)
}
// An edit made while it ran was not checked, so that pass is not remembered.
if (change().key === now.key) {
  mkdirSync(join(ROOT, CACHE), { recursive: true })
  const lines = results.map(({ name }) => `  pass    ${name}`)
  writeFileSync(`${memory}.${process.pid}`, JSON.stringify({ key: now.key, summary: [...lines, ...notes].join('\n') }))
  renameSync(`${memory}.${process.pid}`, memory)
}
