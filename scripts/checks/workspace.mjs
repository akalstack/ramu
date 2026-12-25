// What the check scripts know about this repository: its files, what changed on this branch, which test files belong to
// a change, and the steps that check format, lint and types.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '../..')
export const CACHE = 'node_modules/.cache/ramu-check'

export const git = (root, ...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] })
const paths = (root, ...args) =>
  git(root, ...args)
    .split('\0')
    .filter(Boolean)

/** Every file of the project, new ones included, that is there. */
export const projectFiles = (root = ROOT) =>
  [...new Set(paths(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'))].filter((file) =>
    existsSync(join(root, file)),
  )

/** Files that differ from where this branch left `ref`: committed, staged, unstaged and new; deleted ones too. */
export function changedFiles(root = ROOT, ref = 'origin/main') {
  const base = git(root, 'merge-base', 'HEAD', ref).trim()
  const files = new Set([
    ...paths(root, 'diff', '--name-only', '--no-renames', '-z', base),
    ...paths(root, 'ls-files', '--others', '--exclude-standard', '-z'),
  ])
  return { base, files: [...files].sort() }
}

/** A change to one of these can turn files nobody touched into failures, so then every file is read. */
const WIDE =
  /^(\.prettierrc\.json|\.prettierignore|\.gitignore|\.editorconfig|\.oxlintrc\.json|eslint\.config\.mjs|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/

/** The files to format-check and lint: those that changed and are still there, or `['.']` for all. */
export const filesToCheck = (files, root = ROOT) =>
  files.some((file) => WIDE.test(file)) ? ['.'] : files.filter((file) => existsSync(join(root, file)))

export const sha = (...parts) => {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(part).update('\0')
  return hash.digest('hex')
}
export const contentOf = (root, file) => {
  try {
    return readFileSync(join(root, file))
  } catch {
    return ''
  }
}

/** Changes with the tools, their settings or the installed packages, so nothing kept under it outlives them. */
export const toolsKey = (root = ROOT) =>
  sha(
    process.version,
    process.platform,
    process.arch,
    ...[
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'node_modules/.modules.yaml',
      'node_modules/.pnpm/lock.yaml',
      'node_modules/.package-map.json',
      '.prettierrc.json',
      '.prettierignore',
      '.gitignore',
      '.oxlintrc.json',
      'eslint.config.mjs',
      'tsconfig.base.json',
    ].map((file) => contentOf(root, file)),
  ).slice(0, 16)

/** The folder this run's tools keep their results in; what earlier settings left is removed. */
export function cacheFolder(root = ROOT) {
  const key = toolsKey(root)
  const folder = join(root, CACHE, key)
  mkdirSync(folder, { recursive: true })
  for (const entry of readdirSync(join(root, CACHE), { withFileTypes: true }))
    if (entry.isDirectory() && entry.name !== key)
      rmSync(join(root, CACHE, entry.name), { recursive: true, force: true })
  return `${CACHE}/${key}`
}

const SCRIPT = /\.[cm]?[jt]sx?$/

/** Prettier over `files` (paths, or `['.']`). It remembers files that passed, by content. */
export const formatStep = (files, { cache, write = false }) => ({
  name: write ? 'format --write' : 'format',
  commands: [
    [
      'node',
      'node_modules/prettier/bin/prettier.cjs',
      write ? '--write' : '--check',
      '--ignore-unknown',
      '--cache',
      '--cache-strategy=content',
      `--cache-location=${cache}/prettier`,
      ...files,
    ],
  ],
})

/**
 * ESLint over `files`, and Oxlint for the one rule that took ESLint most of its time (react/static-components, which
 * runs the React Compiler; `.oxlintrc.json`). No rule reads types, so what passed is remembered file by file.
 */
export function lintSteps(files, { cache }) {
  const all = files.includes('.')
  const scripts = all ? ['.'] : files.filter((file) => SCRIPT.test(file) || isFolder(file))
  const react = all
    ? ['apps/web', 'apps/site', 'apps/mobile']
    : scripts.filter((file) => /^apps(\/(web|site|mobile)(\/|$)|$)/.test(file))
  return [
    ...(scripts.length
      ? [
          {
            name: 'lint',
            commands: [
              [
                'node',
                'node_modules/eslint/bin/eslint.js',
                '--no-warn-ignored',
                '--cache',
                '--cache-strategy=content',
                `--cache-location=${cache}/eslint`,
                ...scripts,
              ],
            ],
          },
        ]
      : []),
    ...(react.length
      ? [
          {
            name: 'lint (components)',
            commands: [['node', 'node_modules/oxlint/bin/oxlint', '--no-error-on-unmatched-pattern', ...react]],
          },
        ]
      : []),
  ]
}
const isFolder = (file) => {
  try {
    return statSync(join(ROOT, file)).isDirectory()
  } catch {
    return false
  }
}

export const RESULTS_STEP = { name: 'rpc results', commands: [['node', 'packages/shared/scripts/rpcResults.ts']] }
/** Types of `packages` (all without), the site's apart since it is checked by Astro's own checker. */
export const typeSteps = (site = true) => [
  {
    name: 'types',
    weight: 2,
    after: ['rpc results'],
    commands: [['node', 'scripts/typecheck.mjs', '--no-site', '--no-results']],
  },
  ...(site
    ? [
        {
          name: 'types (site)',
          after: ['rpc results'],
          commands: [['node', 'scripts/typecheck.mjs', 'apps/site', '--no-results']],
        },
      ]
    : []),
]
export const CATALOG_STEP = { name: 'catalog keys', commands: [['node', 'scripts/check-keyed.mjs']] }
export const KNIP_STEP = {
  name: 'unused code',
  after: ['rpc results'],
  commands: [['node', 'node_modules/knip/bin/knip.js']],
}

/** The test suites: each package's folder, which files are tests, and what runs them. */
export const SUITES = [
  { folder: 'packages/contracts', tests: /^test\/.*\.test\.ts$/, runner: 'vitest' },
  { folder: 'packages/shared', tests: /^test\/.*\.test\.ts$/, runner: 'vitest' },
  { folder: 'packages/client-runtime', tests: /^test\/.*\.test\.ts$/, runner: 'vitest' },
  { folder: 'apps/link', tests: /^test\/.*\.test\.ts$/, runner: 'vitest' },
  { folder: 'apps/desktop', tests: /^test\/.*\.test\.ts$/, runner: 'vitest' },
  { folder: 'apps/web', tests: /^test\/.*\.test\.ts$/, runner: 'vitest' },
  { folder: 'apps/server', tests: /^test\/.*\.test\.ts$/, runner: 'vitest' },
  { folder: 'apps/site', tests: /^test\/[^/]*\.test\.ts$/, runner: 'node' },
  { folder: 'apps/mobile', tests: /^test\/[^/]*\.test\.mjs$/, runner: 'node' },
]
export const suiteOf = (file) =>
  SUITES.find(({ folder, tests }) => file.startsWith(`${folder}/`) && tests.test(file.slice(folder.length + 1)))
/**
 * About how many seconds of one core a test file takes on CI's macOS runner, which is the slowest: a usual file of each
 * package, and the files far above it. Only how evenly CI's parts end depends on these; which files run does not.
 */
const SECONDS = {
  'apps/server': 1.9,
  'apps/web': 1,
  'apps/mobile': 1.3,
  'apps/desktop': 0.6,
  'packages/shared': 0.3,
  'packages/client-runtime': 2,
}
const SLOW = {
  'apps/server/test/threads.test.ts': 105,
  'apps/mobile/test/reactCompilerCoverage.test.mjs': 90,
  'apps/server/test/agent.test.ts': 41,
  'apps/server/test/workSplits.test.ts': 40,
  'apps/server/test/gitSync.test.ts': 35,
  'apps/server/test/workspace.test.ts': 30,
  'apps/server/test/providerWait.test.ts': 26,
}

/**
 * Part `index` of `count` (from 1) of the test files: every file is in exactly one part, the parts take about as long as
 * each other, and a package is cut in as few places as possible, since each run of a package has its own start.
 */
export function shardOf(files, index, count) {
  const suites = Object.keys(SECONDS)
  const place = (file) => (suites.indexOf(suiteOf(file)?.folder) + suites.length + 1) % (suites.length + 1)
  const ordered = [...files].sort((a, b) => place(a) - place(b) || (a < b ? -1 : 1))
  const weights = ordered.map((file) => SLOW[file] ?? SECONDS[suiteOf(file)?.folder] ?? 0.3)
  const each = weights.reduce((sum, weight) => sum + weight, 0) / count
  let before = 0
  return ordered.filter((_, at) => {
    const middle = before + weights[at] / 2
    before += weights[at]
    return Math.min(count, Math.floor(middle / each) + 1) === index
  })
}

/** Tests of the repository's own scripts, which `pnpm test:scripts` lists. */
export const isScriptTest = (file) => /^scripts\/.*\.test\.mjs$/.test(file)

const ALIASES = [
  [/^@ramu\/(shared|client-runtime|contracts)$/, 'packages/$1/src/index'],
  [/^@ramu\/(shared|client-runtime|contracts)\/(.+)$/, 'packages/$1/src/$2'],
]
const NAMED = /['"`]((?:\.{1,2}\/|@\/|@ramu\/)[^'"`\s$]+)['"`]/g
const ENDINGS = ['', '.ts', '.tsx', '.mjs', '.js', '.astro', '/index.ts', '/index.tsx']

/** The project files a file names: imports, mocks and files it reads by a relative path. */
export function namedFiles(file, text, exists) {
  const found = new Set()
  const app = /^apps\/[^/]+/.exec(file)?.[0]
  for (const [, name] of text.matchAll(NAMED)) {
    let target = name.startsWith('.') ? posix.join(dirname(file), name) : null
    if (name.startsWith('@/') && app) target = `${app}/src/${name.slice(2)}`
    for (const [from, to] of ALIASES) if (from.test(name)) target = name.replace(from, to)
    if (!target) continue
    const real = ENDINGS.map((ending) => target + ending).find(exists)
    if (real) found.add(real)
  }
  return found
}

/**
 * The test files that belong to a change: changed tests, and for each other changed file the tests that name it, or
 * failing that the tests that name a file which uses it, up to `depth` steps away. `left` says how many were
 * related but not taken because of `max`.
 */
export function relatedTests(
  changed,
  files = projectFiles(),
  { depth = 3, max = 60, read = (file) => String(contentOf(ROOT, file)) } = {},
) {
  const isTest = (file) => !!suiteOf(file) || isScriptTest(file)
  // Deleted files count as there, so what still names one is found.
  const known = new Set([...files, ...changed])
  const users = new Map()
  for (const file of files) {
    if (!SCRIPT.test(file) && !file.endsWith('.astro')) continue
    for (const target of namedFiles(file, read(file), (name) => known.has(name)))
      users.set(target, [...(users.get(target) ?? []), file])
  }
  const there = new Set(files)
  const own = changed.filter((file) => isTest(file) && there.has(file))
  const near = []
  for (const file of changed) {
    if (isTest(file)) continue
    const seen = new Set([file])
    let level = [file]
    for (let step = 0; step < depth && level.length; step += 1) {
      const next = [...new Set(level.flatMap((one) => users.get(one) ?? []))].filter((one) => !seen.has(one))
      next.forEach((one) => seen.add(one))
      const tests = next.filter(isTest)
      if (tests.length) {
        near.push({ step, tests })
        break
      }
      level = next
    }
  }
  near.sort((a, b) => a.step - b.step || a.tests.length - b.tests.length)
  const all = [...new Set([...own, ...near.flatMap(({ tests }) => tests)])]
  const taken = all.slice(0, Math.max(max, own.length))
  return { tests: taken, left: all.length - taken.length }
}
