// `pnpm check:all`: everything CI needs to pass before a merge or a release, on this computer: format, lint, unused code,
// types, every test, the scripts' own tests, the builds, and the checks that read them. The steps run side by side, and
// all of them run even when one fails. `--part code|build` runs only those steps: CI gives each part its own computer and
// runs the tests in parts of their own (`pnpm test --shard 1/3`). A step belongs to exactly one part.
import { suiteOf } from './checks/workspace.mjs'
import { report, runSteps, slots } from './checks/run-steps.mjs'
import {
  CATALOG_STEP,
  KNIP_STEP,
  RESULTS_STEP,
  cacheFolder,
  formatStep,
  lintSteps,
  projectFiles,
  typeSteps,
} from './checks/workspace.mjs'

const part = process.argv[2] === '--part' ? process.argv[3] : undefined
if (process.argv.length > 2 && !['code', 'tests', 'build'].includes(part)) {
  console.error('Usage: pnpm check:all [--part code|tests|build]')
  process.exit(2)
}
const cache = cacheFolder()
const total = slots()
const tests = projectFiles().filter((file) => suiteOf(file)).length
const parts = {
  // The longest first, so nothing is left waiting for it at the end.
  tests: [
    {
      name: `tests (${tests} files)`,
      weight: Math.max(1, total - 1),
      after: ['rpc results'],
      commands: [['node', 'scripts/test.mjs', '--no-results', '--compact']],
    },
  ],
  build: [
    {
      name: 'build',
      after: ['rpc results'],
      commands: [
        ['pnpm', '--filter', '@ramu/desktop', 'build'],
        ['pnpm', '--filter', '@ramu/server', 'build'],
      ],
    },
    { name: 'bundle order', after: ['build'], commands: [['node', 'scripts/check-bundle-order.mjs']] },
    { name: 'built styles', after: ['build'], commands: [['node', 'scripts/check-built-styles.mjs']] },
    { name: 'script tests', commands: [['pnpm', 'test:scripts']] },
  ],
  code: [...typeSteps(), formatStep(['.'], { cache }), ...lintSteps(['.'], { cache }), KNIP_STEP, CATALOG_STEP],
}
const steps = [RESULTS_STEP, ...(part ? parts[part] : Object.values(parts).flat())]
const title = part ? `Full check (${part})` : 'Full check'
process.exit(report(title, await runSteps(steps, { total, compact: true, timeoutMs: 2 * 60 * 60_000 })) ? 0 : 1)
