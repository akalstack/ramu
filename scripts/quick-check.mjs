// The check a thread runs before it hands over (ramu.json `stack.quickCheck`): what CI's `pnpm check` rejects that a
// typecheck does not, without the tests. Prettier and ESLint judge each file on its own, so they read only the files
// that differ from origin/main; knip needs the whole project to know what is unused.
import { execFileSync, execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** A change to one of these can turn files nobody touched into failures, so then every file is read. */
const WIDE = /^(\.prettierrc\.json|\.prettierignore|eslint\.config\.mjs|package\.json|pnpm-lock\.yaml)$/

/** The files to format-check and lint in `root`: committed, staged, unstaged and new ones; `['.']` for all. */
export function filesToCheck(root, base = 'origin/main') {
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\0')
      .filter(Boolean)
  const changed = [
    ...git('diff', '--name-only', '-z', '--diff-filter=d', '--merge-base', base),
    ...git('ls-files', '--others', '--exclude-standard', '-z'),
  ]
  if (changed.some((file) => WIDE.test(file))) return ['.']
  return [...new Set(changed)].filter((file) => existsSync(join(root, file)))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(import.meta.dirname, '..')
  const failed = []
  const step = (name, run) => {
    try {
      run()
    } catch {
      failed.push(name)
    }
  }
  const node = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
  const files = filesToCheck(root)
  const scripts = files.filter((file) => file === '.' || /\.[cm]?[jt]sx?$/.test(file))

  // Imported but not committed, and knip reads it before any typecheck writes it.
  step('rpc-results', () => node('packages/shared/scripts/rpcResults.ts'))
  step('catalog keys', () => node('scripts/check-keyed.mjs'))
  if (files.length)
    step('format', () => node('node_modules/prettier/bin/prettier.cjs', '--check', '--ignore-unknown', ...files))
  if (scripts.length) step('lint', () => node('node_modules/eslint/bin/eslint.js', '--no-warn-ignored', ...scripts))
  step('knip', () => node('node_modules/knip/bin/knip.js'))
  step('typecheck', () =>
    execSync(
      'pnpm --filter "{apps/**}[origin/main]" --filter "{packages/**}[origin/main]" --workspace-concurrency=1 typecheck',
      { cwd: root, stdio: 'inherit' },
    ),
  )

  if (failed.length) {
    console.error(`Quick check failed: ${failed.join(', ')}. \`pnpm format\` fixes formatting.`)
    process.exit(1)
  }
}
