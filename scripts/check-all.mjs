// `pnpm check:all`: everything CI needs to pass before a merge or a release, on this computer: format, lint, unused code,
// types, every test, the scripts' own tests, the builds, and the checks that read them. The steps run side by side, and
// all of them run even when one fails.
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

const cache = cacheFolder()
const total = slots()
const tests = projectFiles().filter((file) => suiteOf(file)).length
const steps = [
  RESULTS_STEP,
  // The longest first, so nothing is left waiting for it at the end.
  {
    name: `tests (${tests} files)`,
    weight: Math.max(1, total - 1),
    after: ['rpc results'],
    commands: [['node', 'scripts/test.mjs', '--no-results', '--compact']],
  },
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
  ...typeSteps(),
  formatStep(['.'], { cache }),
  ...lintSteps(['.'], { cache }),
  KNIP_STEP,
  CATALOG_STEP,
  { name: 'script tests', commands: [['pnpm', 'test:scripts']] },
]
process.exit(report('Full check', await runSteps(steps, { total, compact: true, timeoutMs: 2 * 60 * 60_000 })) ? 0 : 1)
