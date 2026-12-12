// Set up checks: which commands a repository's Deliver should run before landing, read from the files it already has.
// Detection is deterministic; an agent is asked only when it leaves the choice open, and every command is tried once
// before the person sees it.

import { checkKinds } from './chat/deliveryTimeline'
import { PROJECT_CONFIG_SCHEMA_URL } from './projectConfig'

/** The files detection reads, relative to the repository root. Workflow and script folders are listed separately. */
export const CHECK_SOURCE_FILES = [
  'package.json',
  'go.mod',
  'Cargo.toml',
  'pyproject.toml',
  'Makefile',
  'Gemfile',
  '.gitlab-ci.yml',
  'bitbucket-pipelines.yml',
] as const

/** Folders whose files detection lists: CI workflows, whose text it reads, and the project's own scripts. */
export const CHECK_SOURCE_FOLDERS = ['.github/workflows', 'script', 'scripts', 'bin'] as const

/** What a repository holds, as detection sees it: every listed path, and the text of the ones it reads. */
export interface RepositoryFiles {
  /** Paths at the root and in `CHECK_SOURCE_FOLDERS`. */
  readonly paths: readonly string[]
  /** Text of `CHECK_SOURCE_FILES` and of each workflow, by path. */
  readonly texts: Readonly<Record<string, string>>
}

export type CheckSource = 'ci' | 'makefile' | 'script' | 'node' | 'go' | 'rust' | 'python' | 'ruby' | 'agent'
export type DetectedKind = 'check' | 'lint' | 'typecheck' | 'test' | 'build'

export interface CheckCandidate {
  command: string
  kind: DetectedKind
  source: CheckSource
}

export interface DetectedChecks {
  /** Run before the checks in a clean checkout, and first in `deliver.checks`, when the stack needs it. */
  install: string | null
  /** In the order they run: CI's own first when it has any. */
  checks: CheckCandidate[]
  /** Why the choice is still open, for the agent that settles it; empty when detection is sure. */
  open: string[]
}

const KIND_ORDER: DetectedKind[] = ['check', 'lint', 'typecheck', 'test', 'build']

/** The repository's check commands, preferring what its CI already runs. */
export function detectChecks(files: RepositoryFiles): DetectedChecks {
  const text = (path: string) => files.texts[path] ?? null
  const open: string[] = []
  const node = nodeChecks(files)
  const python = pythonChecks(files)
  const ruby = rubyChecks(text('Gemfile'))
  const installs = [
    node?.install,
    text('go.mod') !== null ? 'go mod download' : null,
    python?.install,
    ruby?.install,
  ].filter((command): command is string => !!command)
  const ci = ciChecks(files)
  const own = [
    ...makeChecks(text('Makefile')),
    ...scriptChecks(files.paths),
    ...(node?.checks ?? []),
    ...goChecks(text('go.mod')),
    ...rustChecks(text('Cargo.toml')),
    ...(python?.checks ?? []),
    ...(ruby?.checks ?? []),
  ]
  // What CI runs is what the team already trusts; the stack's own commands stand in only when CI runs none.
  const checks = dedupe(ci.checks.length ? ci.checks : byKind(own))
  if (python?.open) open.push(python.open)
  if (!checks.length) open.push('No check commands were found in the build files, scripts or CI.')
  return { install: ci.install ?? (installs.length ? installs.join(' && ') : null), checks, open }
}

/** One command per kind, first source wins: the Makefile and scripts the team wrote before a stack's defaults. */
function byKind(candidates: CheckCandidate[]): CheckCandidate[] {
  const first = new Map<DetectedKind, CheckCandidate>()
  for (const candidate of candidates) if (!first.has(candidate.kind)) first.set(candidate.kind, candidate)
  // A `check` that already runs everything leaves only what it does not name.
  const check = first.get('check')
  return KIND_ORDER.flatMap((kind) => {
    const candidate = first.get(kind)
    if (!candidate) return []
    if (check && kind !== 'check' && kind !== 'build' && check.source === candidate.source) return []
    return [candidate]
  })
}

function dedupe(candidates: CheckCandidate[]): CheckCandidate[] {
  const seen = new Set<string>()
  return candidates.filter((candidate) => !seen.has(candidate.command) && !!seen.add(candidate.command))
}

// ---- Node ----

type PackageManager = 'pnpm' | 'yarn' | 'bun' | 'npm'

function packageManager(files: RepositoryFiles, declared: unknown): PackageManager {
  const has = (path: string) => files.paths.includes(path)
  if (has('pnpm-lock.yaml')) return 'pnpm'
  if (has('yarn.lock')) return 'yarn'
  if (has('bun.lock') || has('bun.lockb')) return 'bun'
  if (has('package-lock.json')) return 'npm'
  const name = typeof declared === 'string' ? declared.split('@')[0] : ''
  return name === 'pnpm' || name === 'yarn' || name === 'bun' ? name : 'npm'
}

function installCommand(manager: PackageManager, files: RepositoryFiles): string {
  const has = (path: string) => files.paths.includes(path)
  switch (manager) {
    case 'pnpm':
      return has('pnpm-lock.yaml') ? 'pnpm install --frozen-lockfile' : 'pnpm install'
    case 'yarn':
      if (!has('yarn.lock')) return 'yarn install'
      return has('.yarnrc.yml') ? 'yarn install --immutable' : 'yarn install --frozen-lockfile'
    case 'bun':
      return has('bun.lock') || has('bun.lockb') ? 'bun install --frozen-lockfile' : 'bun install'
    case 'npm':
      return has('package-lock.json') ? 'npm ci' : 'npm install'
  }
}

const NODE_SCRIPTS: [DetectedKind, string[]][] = [
  ['check', ['check', 'verify', 'validate']],
  ['lint', ['lint']],
  ['typecheck', ['typecheck', 'type-check', 'check-types', 'types', 'tsc']],
  ['test', ['test', 'test:unit', 'test:ci']],
  ['build', ['build']],
]
/** What `npm init` writes for `test`, which only fails. */
const PLACEHOLDER_TEST = /no test specified/i

function nodeChecks(files: RepositoryFiles): { install: string; checks: CheckCandidate[] } | null {
  const text = files.texts['package.json']
  if (text === undefined) return null
  let manifest: { scripts?: unknown; packageManager?: unknown }
  try {
    manifest = JSON.parse(text) as typeof manifest
  } catch {
    return null
  }
  const scripts =
    manifest.scripts && typeof manifest.scripts === 'object' ? (manifest.scripts as Record<string, unknown>) : {}
  const manager = packageManager(files, manifest.packageManager)
  const checks: CheckCandidate[] = []
  for (const [kind, names] of NODE_SCRIPTS) {
    const name = names.find((candidate) => {
      const body = scripts[candidate]
      return typeof body === 'string' && body.trim() && !PLACEHOLDER_TEST.test(body)
    })
    if (name) checks.push({ command: `${manager} run ${name}`, kind, source: 'node' })
  }
  return { install: installCommand(manager, files), checks }
}

// ---- Go, Rust ----

function goChecks(mod: string | null): CheckCandidate[] {
  if (mod === null) return []
  return [
    { command: 'go vet ./...', kind: 'lint', source: 'go' },
    { command: 'go test ./...', kind: 'test', source: 'go' },
    { command: 'go build ./...', kind: 'build', source: 'go' },
  ]
}

function rustChecks(manifest: string | null): CheckCandidate[] {
  if (manifest === null) return []
  return [
    { command: 'cargo test', kind: 'test', source: 'rust' },
    { command: 'cargo build', kind: 'build', source: 'rust' },
  ]
}

// ---- Python ----

function pythonChecks(
  files: RepositoryFiles,
): { install: string | null; checks: CheckCandidate[]; open?: string } | null {
  const text = files.texts['pyproject.toml']
  if (text === undefined) return null
  const has = (path: string) => files.paths.includes(path)
  // Configured under `[tool.<name>]`, or named as a dependency: `"pytest>=8"`, or `pytest = "^8"` for Poetry.
  const uses = (tool: string) => new RegExp(`\\[tool\\.${tool}\\b|["']${tool}\\b|^\\s*${tool}\\s*=`, 'm').test(text)
  const runner = has('uv.lock') ? 'uv' : has('poetry.lock') || /\[tool\.poetry\]/.test(text) ? 'poetry' : null
  const run = runner === 'uv' ? 'uv run ' : runner === 'poetry' ? 'poetry run ' : ''
  const install = runner === 'uv' ? 'uv sync' : runner === 'poetry' ? 'poetry install' : null
  const checks: CheckCandidate[] = []
  if (uses('ruff')) checks.push({ command: `${run}ruff check .`, kind: 'lint', source: 'python' })
  if (uses('mypy')) checks.push({ command: `${run}mypy .`, kind: 'typecheck', source: 'python' })
  if (uses('pytest') || has('tests') || has('pytest.ini'))
    checks.push({ command: `${run}pytest`, kind: 'test', source: 'python' })
  return {
    install,
    checks,
    ...(runner
      ? {}
      : { open: 'pyproject.toml names no lock file (uv.lock, poetry.lock), so how to install it is not known.' }),
  }
}

// ---- Ruby ----

function rubyChecks(gemfile: string | null): { install: string; checks: CheckCandidate[] } | null {
  if (gemfile === null) return null
  const gem = (name: string) => new RegExp(`gem\\s+["']${name}["']`).test(gemfile)
  const checks: CheckCandidate[] = []
  if (gem('rubocop')) checks.push({ command: 'bundle exec rubocop', kind: 'lint', source: 'ruby' })
  if (gem('rspec') || gem('rspec-rails')) checks.push({ command: 'bundle exec rspec', kind: 'test', source: 'ruby' })
  else if (gem('rake')) checks.push({ command: 'bundle exec rake test', kind: 'test', source: 'ruby' })
  return { install: 'bundle install', checks }
}

// ---- Makefile and scripts ----

const MAKE_TARGETS: [DetectedKind, string[]][] = [
  ['check', ['check', 'verify', 'ci']],
  ['lint', ['lint']],
  ['typecheck', ['typecheck']],
  ['test', ['test']],
  ['build', ['build']],
]

function makeChecks(makefile: string | null): CheckCandidate[] {
  if (makefile === null) return []
  const targets = new Set([...makefile.matchAll(/^([A-Za-z0-9_.-]+)\s*:(?!=)/gm)].map((match) => match[1]!))
  return MAKE_TARGETS.flatMap(([kind, names]) => {
    const target = names.find((name) => targets.has(name))
    return target ? [{ command: `make ${target}`, kind, source: 'makefile' as const }] : []
  })
}

const SCRIPT_NAMES: [DetectedKind, string[]][] = [
  ['check', ['cibuild', 'check', 'ci']],
  ['lint', ['lint']],
  ['test', ['test']],
  ['build', ['build']],
]

function scriptChecks(paths: readonly string[]): CheckCandidate[] {
  return SCRIPT_NAMES.flatMap(([kind, names]) => {
    for (const folder of ['script', 'scripts', 'bin'])
      for (const name of names)
        for (const file of [`${folder}/${name}`, `${folder}/${name}.sh`])
          if (paths.includes(file)) return [{ command: `./${file}`, kind, source: 'script' as const }]
    return []
  })
}

// ---- CI ----

/** A CI step that sets up, ships or reports rather than checks. */
const NOT_A_CHECK =
  /\b(deploy|publish|release|upload|docker\s+(push|login)|aws|gcloud|kubectl|helm|codecov|coveralls|npx\s+semantic-release)\b|^(cd|echo|export|mkdir|cp|mv|rm|curl|wget|sudo|apt|apt-get|brew|choco)\b/
/** CI-only values the host does not have. */
const CI_ONLY = /\$\{\{|\$CI_|\$BITBUCKET_|\$GITHUB_|\$\{?[A-Z_]*(TOKEN|SECRET|KEY)\b/

function ciChecks(files: RepositoryFiles): { install: string | null; checks: CheckCandidate[] } {
  const workflows = files.paths
    .filter((path) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path))
    .sort()
    .map((path) => files.texts[path] ?? '')
  const commands = [
    ...workflows.flatMap(githubRuns),
    ...listScripts(files.texts['.gitlab-ci.yml'] ?? ''),
    ...listScripts(files.texts['bitbucket-pipelines.yml'] ?? ''),
  ]
  let install: string | null = null
  const checks: CheckCandidate[] = []
  for (const command of commands) {
    if (CI_ONLY.test(command) || NOT_A_CHECK.test(command)) continue
    const kinds = checkKinds(command)
    if (kinds.length === 1 && kinds[0] === 'install') {
      install ??= command
      continue
    }
    // A step that only generates, or reads as nothing known, checks nothing unless it says it does.
    if (kinds.every((kind) => kind === 'generate' || kind === 'other') && !/\b(check|verify)\b/.test(command)) continue
    const { kind } = candidateOf(command, 'ci')
    checks.push({ command, kind, source: 'ci' })
  }
  return { install, checks }
}

/** The shell lines of each `run:` in a GitHub workflow, one-line or block. */
function githubRuns(text: string): string[] {
  const lines = text.split('\n')
  const runs: string[] = []
  for (let index = 0; index < lines.length; index++) {
    const match = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(lines[index]!)
    if (!match) continue
    const value = match[2]!.trim()
    if (value && !/^[|>][-+]?$/.test(value)) {
      runs.push(unquote(value))
      continue
    }
    const indent = match[1]!.length
    for (index++; index < lines.length; index++) {
      const line = lines[index]!
      if (line.trim() && line.length - line.trimStart().length <= indent) {
        index--
        break
      }
      if (line.trim() && !line.trim().startsWith('#')) runs.push(line.trim())
    }
  }
  return runs.filter((run) => !run.endsWith('\\'))
}

/** The items under each `script:` key in GitLab and Bitbucket pipelines. */
function listScripts(text: string): string[] {
  const lines = text.split('\n')
  const scripts: string[] = []
  for (let index = 0; index < lines.length; index++) {
    const match = /^(\s*)(?:-\s+)?script:\s*(.*)$/.exec(lines[index]!)
    if (!match) continue
    const inline = match[2]!.trim()
    if (inline.startsWith('[')) {
      scripts.push(
        ...inline
          .slice(1, inline.lastIndexOf(']'))
          .split(',')
          .map((item) => unquote(item.trim()))
          .filter(Boolean),
      )
      continue
    }
    if (inline) {
      scripts.push(unquote(inline))
      continue
    }
    const indent = match[1]!.length
    for (index++; index < lines.length; index++) {
      const line = lines[index]!
      if (!line.trim()) continue
      if (line.length - line.trimStart().length <= indent && !line.trimStart().startsWith('- ')) {
        index--
        break
      }
      const item = /^\s*-\s+(.*)$/.exec(line)
      if (!item) {
        index--
        break
      }
      scripts.push(unquote(item[1]!.trim()))
    }
  }
  return scripts
}

const unquote = (value: string) => value.replace(/^(['"])(.*)\1$/, '$2')

// ---- The ramu.json change ----

/** A command Set up checks tried in a clean checkout, with the end of its log when it failed. */
export interface TriedCheck {
  command: string
  ok: boolean
  output?: string
}

/** What Set up checks proposes for one repository, as its card shows it. */
export interface ChecksProposal {
  repoId: string
  repo: string
  /** The configuration file it changes: `ramu.json`, or `.ramu/config.json` when the project keeps that one. */
  file: string
  /** The commands for `deliver.checks`, in order; empty when none passed. */
  checks: string[]
  tried: TriedCheck[]
  /** The change to `file`, as lines starting with `+`, `-` or a space. */
  diff: string
  /** Why nothing could be tried in this repository, such as a default branch that cannot be read. */
  error?: string
}

/** The keys Set up checks fills, and only where the file does not set them. */
export interface ChecksChange {
  checks: string[]
  test?: string
  build?: string
  quickCheck?: string
}

/** What to write from the commands that passed: install first, then the checks; test, build and a cheap check named. */
export function checksChange(install: string | null, passed: readonly CheckCandidate[]): ChecksChange {
  const of = (...kinds: DetectedKind[]) => passed.find((candidate) => kinds.includes(candidate.kind))?.command
  const test = of('test')
  const build = of('build')
  const quickCheck = of('typecheck', 'lint')
  return {
    checks: passed.length ? [...(install ? [install] : []), ...passed.map((candidate) => candidate.command)] : [],
    ...(test ? { test } : {}),
    ...(build ? { build } : {}),
    ...(quickCheck ? { quickCheck } : {}),
  }
}

/**
 * The configuration file with the checks added: `deliver.checks`, and `stack.test`, `stack.build` and
 * `stack.quickCheck` where the file has none. Other keys keep their values and order.
 */
export function applyChecksChange(current: string | null, change: ChecksChange): string {
  let config: Record<string, unknown> = {}
  if (current?.trim()) {
    const parsed: unknown = JSON.parse(current)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error('The project configuration is not a JSON object.')
    config = parsed as Record<string, unknown>
  }
  const section = (key: string): Record<string, unknown> => {
    const value = config[key]
    return value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {}
  }
  const stack = section('stack')
  for (const key of ['test', 'build', 'quickCheck'] as const) {
    const value = change[key]
    if (value && stack[key] === undefined) stack[key] = value
  }
  const deliver = section('deliver')
  if (change.checks.length) deliver.checks = change.checks
  // A file Ramu writes names its schema for editors; one the team already pointed elsewhere keeps theirs.
  const next: Record<string, unknown> = { $schema: PROJECT_CONFIG_SCHEMA_URL, ...config }
  if (Object.keys(stack).length) next.stack = stack
  if (Object.keys(deliver).length) next.deliver = deliver
  return `${JSON.stringify(next, null, 2)}\n`
}

/** Lines of `before` and `after` as a short diff: changed lines with up to `context` unchanged lines around them. */
export function lineDiff(before: string, after: string, context = 2): string {
  const a = before ? before.replace(/\n$/, '').split('\n') : []
  const b = after.replace(/\n$/, '').split('\n')
  // Longest common subsequence; configuration files are a few hundred lines at most.
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  const lines: string[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push(` ${a[i]}`)
      i++
      j++
    } else if (i < a.length && (j >= b.length || table[i + 1]![j]! >= table[i]![j + 1]!)) lines.push(`-${a[i++]}`)
    else lines.push(`+${b[j++]}`)
  }
  const keep = lines.map((line, index) =>
    lines
      .slice(Math.max(0, index - context), index + context + 1)
      .some((near) => near.startsWith('+') || near.startsWith('-')),
  )
  return lines.filter((_, index) => keep[index]).join('\n')
}

/** Commands an agent proposed, kept only when they read as one plain command line each. */
export function parseProposedCommands(reply: string): string[] {
  const start = reply.indexOf('[')
  const end = reply.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  try {
    const value: unknown = JSON.parse(reply.slice(start, end + 1))
    if (!Array.isArray(value)) return []
    return [
      ...new Set(
        value
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item) => item && item.length <= 1000 && plainCheck(item)),
      ),
    ].slice(0, 10)
  } catch {
    return []
  }
}

/**
 * Whether an agent's command reads as a plain check Ramu may try before the person sees it: one line, steps joined by
 * `&&` at most, no pipes, redirects or substitutions, and nothing that downloads, deletes, deploys or needs secrets.
 */
function plainCheck(command: string): boolean {
  if (/[\n\r`]|\$\(|[<>]|\|\|?|;/.test(command.replaceAll('&&', ''))) return false
  if (/&/.test(command.replaceAll('&&', ''))) return false
  return command
    .split('&&')
    .map((part) => part.trim())
    .every(
      (part) =>
        part && !NOT_A_CHECK.test(part) && !CI_ONLY.test(part) && !/\b(rm|sudo|ssh|scp|chmod|chown)\b/.test(part),
    )
}

/** A candidate for a command the agent proposed, by what it reads as. */
export function candidateOf(command: string, source: CheckSource): CheckCandidate {
  const kinds = checkKinds(command)
  const kind: DetectedKind = kinds.includes('test')
    ? 'test'
    : kinds.includes('build')
      ? 'build'
      : kinds.includes('typecheck')
        ? 'typecheck'
        : kinds.includes('lint')
          ? 'lint'
          : 'check'
  return { command, kind, source }
}
