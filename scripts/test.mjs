// Runs tests. `pnpm test` runs every package's; name files or folders to run those alone (`pnpm test
// apps/web/test/endFollow.test.ts`). Test files that passed before, with every file they read unchanged, are left out
// and said so; `--no-cache` runs them all, and CI always does. `-t "words"` picks tests by name;
// `--shard 2/3` runs the second of three parts that take about as long as each other.
import { existsSync, rmSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { report, runCommand, runSteps, slots } from './checks/run-steps.mjs'
import { knownPasses, readResults, recordFolder, saveResults, testKey } from './checks/test-cache.mjs'
import { RESULTS_STEP, ROOT, SUITES, isScriptTest, projectFiles, shardOf, suiteOf } from './checks/workspace.mjs'
import { testWorkers } from './test-workers.mjs'

const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    'no-cache': { type: 'boolean', default: false },
    compact: { type: 'boolean', default: false },
    'no-results': { type: 'boolean', default: false },
    shard: { type: 'string' },
    testNamePattern: { type: 'string', short: 't' },
  },
})
// Only against a suite that hangs: on a computer several agents share, a whole suite can take half an hour.
const HOURS = 2 * 60 * 60_000
const cached = !values['no-cache'] && !process.env.CI && !values.testNamePattern

const files = projectFiles().filter((file) => suiteOf(file) || isScriptTest(file))
const asked = positionals.map((path) => {
  // From the folder the person is in, as a shell completes it, or from the project's own.
  const here = relative(ROOT, resolve(process.env.INIT_CWD ?? process.cwd(), path)).replaceAll('\\', '/')
  return existsSync(join(ROOT, here)) ? here : path.replace(/^\.\//, '')
})
for (const path of asked)
  if (!existsSync(join(ROOT, path)) || (statSync(join(ROOT, path)).isFile() && !files.includes(path))) {
    console.error(
      `${path} is not a test file. Tests are named <package>/test/….test.ts (.test.mjs for the phone and scripts).`,
    )
    process.exit(2)
  }
const shard =
  values.shard === undefined ? undefined : /^([1-9]\d*)\/([1-9]\d*)$/.exec(values.shard)?.slice(1).map(Number)
if (values.shard !== undefined && !(shard && shard[0] <= shard[1])) {
  console.error('--shard takes a part and how many there are, such as 2/3.')
  process.exit(2)
}
const all = asked.length
  ? files.filter((file) =>
      asked.some((path) => file === path || path === '' || file.startsWith(`${path.replace(/\/$/, '')}/`)),
    )
  : files.filter((file) => !isScriptTest(file))
const wanted = shard ? shardOf(all, ...shard) : all
if (!wanted.length) {
  console.error('No test files there.')
  process.exit(2)
}

if (!values['no-results'] && !(await runCommand(RESULTS_STEP.commands[0], { cwd: ROOT, live: true })).ok)
  process.exit(1)
const key = testKey()
const began = Date.now()
const passed = new Set(cached ? knownPasses(wanted, readResults(key)) : [])
const left = wanted.filter((file) => !passed.has(file))
if (passed.size)
  console.log(`${passed.size} of ${wanted.length} test files passed before and nothing they read has changed.`)
if (!left.length) process.exit(0)

const folder = recordFolder()
const env = { RAMU_TEST_RECORD: cached ? folder : '' }
const total = Number(process.env.RAMU_CHECK_WORKERS) || slots()
const workers = Math.max(1, Math.min(total, process.env.CI ? total : testWorkers()))
const steps = SUITES.flatMap((suite) => {
  const own = left.filter((file) => suiteOf(file) === suite)
  if (!own.length) return []
  const names = own.map((file) => file.slice(suite.folder.length + 1))
  const name = `${suite.folder} (${own.length} ${own.length === 1 ? 'file' : 'files'})`
  // A whole suite may use what the computer has free; a few files need no more workers than there are files.
  const use = Math.min(workers, own.length)
  const pick = values.testNamePattern
  return [
    {
      name,
      weight: use,
      cwd: join(ROOT, suite.folder),
      env: { ...env, RAMU_TEST_WORKERS: String(use) },
      commands: [
        suite.runner === 'vitest'
          ? [
              'node',
              join(ROOT, 'node_modules/vitest/vitest.mjs'),
              'run',
              `--maxWorkers=${use}`,
              ...(cached
                ? ['--reporter=default', `--reporter=${join(ROOT, 'scripts/checks/passed-reporter.mjs')}`]
                : []),
              ...(pick ? ['-t', pick] : []),
              ...names,
            ]
          : [
              'node',
              '--test',
              ...(cached ? [`--import=${join(ROOT, 'scripts/checks/record-reads.mjs')}`] : []),
              '--test-timeout=60000',
              `--test-concurrency=${use}`,
              ...(pick ? [`--test-name-pattern=${pick}`] : []),
              ...names,
            ],
      ],
    },
  ]
})
const scripts = left.filter(isScriptTest)
if (scripts.length) steps.push({ name: 'scripts', cwd: ROOT, commands: [['node', '--test', ...scripts]] })

let ok
if (steps.length === 1 && !values.compact) {
  ok = (await runCommand(steps[0].commands[0], { cwd: steps[0].cwd, env: steps[0].env, live: true })).ok
} else ok = report('Tests', await runSteps(steps, { total, compact: values.compact, timeoutMs: HOURS }))
if (cached) {
  const { everyTime } = saveResults({ key, folder, began })
  if (everyTime.length && process.env.RAMU_TEST_EXPLAIN)
    for (const { test, always } of everyTime) console.log(`runs every time: ${test} (${always})`)
} else rmSync(folder, { recursive: true, force: true })
process.exit(ok ? 0 : 1)
