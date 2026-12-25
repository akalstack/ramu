// Checks types: `node scripts/typecheck.mjs` for the whole project, or with folders for those packages alone. The
// native TypeScript 7 compiler checks everything but the site, whose .astro files need Astro's own checker (TypeScript
// 6, which ESLint also reads code with). What did not change since the last run is not checked again.
import { mkdirSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { runCommand } from './checks/run-steps.mjs'
import { ROOT } from './checks/workspace.mjs'

const PROJECTS = [
  'packages/contracts',
  'packages/shared',
  'packages/client-runtime',
  'apps/desktop',
  'apps/link',
  'apps/web',
  'apps/server',
  'apps/mobile',
]
const SITE = 'apps/site'

const flags = process.argv.slice(2).filter((arg) => arg.startsWith('--'))
const named = process.argv
  .slice(2)
  .filter((arg) => !arg.startsWith('--'))
  .map((arg) => relative(ROOT, resolve(arg)).replaceAll('\\', '/'))
const folders = named.length ? named : [...PROJECTS, ...(flags.includes('--no-site') ? [] : [SITE])]
const unknown = folders.filter((folder) => !PROJECTS.includes(folder) && folder !== SITE)
if (unknown.length) {
  console.error(`No types to check in ${unknown.join(', ')}. Packages: ${[...PROJECTS, SITE].join(', ')}`)
  process.exit(2)
}
// Made from the types and imported by them, and not committed.
const ready =
  flags.includes('--no-results') ||
  (await runCommand(['node', 'packages/shared/scripts/rpcResults.ts'], { cwd: ROOT, live: true })).ok
const failed = ready ? [] : ['rpc results']
const cache = join(ROOT, 'node_modules/.cache/tsc7')
mkdirSync(cache, { recursive: true })
for (const folder of ready ? folders : []) {
  const command =
    folder === SITE
      ? ['node', join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'check']
      : [
          'node',
          join(ROOT, 'node_modules/typescript7/bin/tsc'),
          '--project',
          'tsconfig.json',
          '--noEmit',
          '--incremental',
          '--tsBuildInfoFile',
          join(cache, `${basename(folder)}.tsbuildinfo`),
        ]
  if (!(await runCommand(command, { cwd: join(ROOT, folder), live: true })).ok) failed.push(folder)
}
if (failed.length) {
  console.error(`Types failed: ${failed.join(', ')}`)
  process.exit(1)
}
