// `pnpm check`: format, lint and types of the whole project, or of the files and folders given (types always read whole
// packages). No tests and no build: `pnpm check:changed` adds the tests of a change, `pnpm check:all` runs everything.
import { existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { report, runSteps } from './checks/run-steps.mjs'
import { RESULTS_STEP, ROOT, cacheFolder, formatStep, lintSteps, typeSteps } from './checks/workspace.mjs'

const files = process.argv
  .slice(2)
  .filter((arg) => arg !== '--')
  .map((path) => relative(ROOT, resolve(process.env.INIT_CWD ?? process.cwd(), path)).replaceAll('\\', '/') || '.')
const missing = files.filter((file) => !existsSync(join(ROOT, file)))
if (missing.length) {
  console.error(`Not found: ${missing.join(', ')}`)
  process.exit(2)
}
const paths = files.length ? files : ['.']
const cache = cacheFolder()
const site = paths.some((path) => path === '.' || /^(apps$|apps\/site|packages)/.test(path))
const steps = [RESULTS_STEP, ...typeSteps(site), formatStep(paths, { cache }), ...lintSteps(paths, { cache })]
process.exit(report('Check', await runSteps(steps, { compact: true })) ? 0 : 1)
