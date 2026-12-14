// How a repository's lander verifies a batch of threads before main moves: where the full suite runs, and when a
// clean update from main needs only the quick check.
import { runnerOf, shellArg, type PackageManager } from './flakyTests'

/**
 * Where the lander runs a batch's full suite: `local` on this host, `ci` on the repository's own CI (the batch is
 * pushed to a temporary branch and its checks are waited for), `auto` CI first: with CI that runs on main, only the quick
 * check and the related tests run here and CI runs the full suite after landing; without it, CI when this host is
 * loaded, else here.
 */
export const FULL_SUITE_PLACES = ['local', 'ci', 'auto'] as const
export type FullSuitePlace = (typeof FULL_SUITE_PLACES)[number]

/** English copy keys for each place, translated where they are shown. */
export const FULL_SUITE_LABEL: Record<FullSuitePlace, { title: string; help: string }> = {
  local: { title: 'On this host', help: 'The project’s checks run here before main moves.' },
  ci: { title: 'On CI', help: 'Ramu pushes the batch to a temporary branch and waits for its CI checks.' },
  auto: {
    title: 'Automatic',
    help: 'When CI runs on main: the quick check and the tests for what changed run here, the batch lands, and CI runs the full suite on main. Otherwise on CI while this host is busy, here when it is not.',
  },
}

/**
 * Where this batch's full suite runs: `local` here, `ci` on the repository's CI before main moves, or `after`: here only
 * the quick check and the tests for what changed, then main moves and the repository's CI runs the full suite on it.
 * CI needs both a CI the repository has and a landing that pushes, since the batch reaches CI only through the Git
 * host; without them it runs here whatever was chosen. `after` needs CI that runs on pushes to main, which Ramu follows
 * to hand a failure back, and a quick check to run first.
 */
export function fullSuiteRunsOn(
  place: FullSuitePlace,
  facts: { ci: boolean; pushes: boolean; loaded: boolean; ciOnMain?: boolean; quickCheck?: boolean },
): 'local' | 'ci' | 'after' {
  if (!facts.ci || !facts.pushes) return 'local'
  if (place === 'ci') return 'ci'
  if (place !== 'auto') return 'local'
  if (facts.ciOnMain && facts.quickCheck) return 'after'
  return facts.loaded ? 'ci' : 'local'
}

/** A CI configuration file as committed: its path in the repository and its text. */
export interface CiFile {
  path: string
  text: string
}

/** The lines of the YAML block under `key:` at `indent`, until the next key at that indent or shallower. */
function yamlBlock(lines: readonly string[], start: number, indent: number): string[] {
  const block: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if ((/^ */.exec(line)?.[0].length ?? 0) <= indent) break
    block.push(line)
  }
  return block
}

/** The names a YAML list holds, inline (`[main, dev]`) or as `- main` lines. */
function yamlList(value: string, block: readonly string[]): string[] {
  const inline = /^\[(.*)\]$/.exec(value.trim())
  if (inline)
    return inline[1]!
      .split(',')
      .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean)
  if (value.trim()) return [value.trim().replace(/^['"]|['"]$/g, '')]
  return block.flatMap((line) => {
    const item = /^\s*-\s*(.+?)\s*$/.exec(line)
    return item ? [item[1]!.replace(/^['"]|['"]$/g, '')] : []
  })
}

/** Whether a branch filter (`main`, `release/*`, `**`) takes `branch`. */
const branchMatches = (pattern: string, branch: string) =>
  new RegExp(
    `^${pattern
      .split('**')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
      .join('.*')}$`,
  ).test(branch)

/** Whether a GitHub Actions workflow runs on a push to `branch`. */
export function workflowRunsOnPush(text: string, branch: string): boolean {
  const lines = text.split('\n')
  const at = lines.findIndex((line) => /^(?:on|"on"|'on'|true):/.test(line))
  if (at < 0) return false
  const value = lines[at]!.replace(/^[^:]+:/, '')
    .replace(/#.*$/, '')
    .trim()
  if (value) return yamlList(value, []).includes('push')
  const block = yamlBlock(lines, at, 0)
  const childIndent = /^ */.exec(block[0] ?? '')?.[0].length ?? 2
  const pushAt = block.findIndex((line) => new RegExp(`^ {${childIndent}}push:`).test(line))
  if (pushAt < 0) return false
  const filters = yamlBlock(block, pushAt, childIndent)
  const filterIndent = /^ */.exec(filters[0] ?? '')?.[0].length ?? childIndent + 2
  const read = (key: string) => {
    const index = filters.findIndex((line) => new RegExp(`^ {${filterIndent}}${key}:`).test(line))
    if (index < 0) return null
    return yamlList(filters[index]!.replace(/^[^:]+:/, '').replace(/#.*$/, ''), yamlBlock(filters, index, filterIndent))
  }
  const branches = read('branches')
  const ignored = read('branches-ignore')
  if (branches) return branches.some((pattern) => !pattern.startsWith('!') && branchMatches(pattern, branch))
  if (ignored) return !ignored.some((pattern) => branchMatches(pattern, branch))
  // Only tags, with no branch filter, means pushes to branches do not run it.
  return !read('tags')
}

/**
 * Whether the repository's CI runs on a push to `branch`, read from its committed configuration: a GitHub workflow
 * with a push trigger that takes the branch, a GitLab pipeline, an Azure pipeline with a trigger, or a Bitbucket
 * pipeline for the branch or by default.
 */
export function ciRunsOnPush(files: readonly CiFile[], branch: string): boolean {
  return files.some((file) => {
    if (file.path.startsWith('.github/workflows/')) return workflowRunsOnPush(file.text, branch)
    if (file.path === '.gitlab-ci.yml') return true
    if (file.path === 'azure-pipelines.yml') return !/^trigger:\s*none\b/m.test(file.text)
    if (file.path === 'bitbucket-pipelines.yml')
      return (
        /^\s+default:/m.test(file.text) ||
        new RegExp(`^\\s+['"]?${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]?:`, 'm').test(file.text)
      )
    return false
  })
}

/**
 * The commands that run the tests related to what a batch changed, one per workspace package that holds a changed file
 * and tests with vitest or jest, each in that package's folder. `node --test` has no such filter, so CI runs those.
 */
export function relatedTestRuns(input: {
  changed: readonly string[]
  /** Workspace packages by folder (`''` for the root) and their `test` script. */
  packages: readonly { dir: string; test: string | null }[]
  base: string
  packageManager: PackageManager
}): { dir: string; command: string }[] {
  const owners = new Set<string>()
  const sorted = [...input.packages].sort((a, b) => b.dir.length - a.dir.length)
  for (const file of input.changed) {
    const owner = sorted.find((pkg) => pkg.dir === '' || file === pkg.dir || file.startsWith(`${pkg.dir}/`))
    if (owner) owners.add(owner.dir)
  }
  const exec = { pnpm: 'pnpm exec', npm: 'npx --no-install', yarn: 'yarn', bun: 'bunx' }[input.packageManager]
  const base = shellArg(input.base)
  return sorted
    .filter((pkg) => owners.has(pkg.dir))
    .flatMap((pkg) => {
      const runner = runnerOf(pkg.test)
      if (runner === 'vitest')
        return [{ dir: pkg.dir, command: `${exec} vitest run --changed ${base} --passWithNoTests` }]
      if (runner === 'jest') return [{ dir: pkg.dir, command: `${exec} jest --changedSince=${base} --passWithNoTests` }]
      return []
    })
    .sort((a, b) => a.dir.localeCompare(b.dir))
}

/**
 * After a branch was updated from main: `quick` when the update merged without a conflict and none of the incoming
 * commits touched a file the branch changes, since nothing the branch was verified against moved; `full` otherwise.
 */
export function checksAfterUpdate(update: {
  conflicts: number
  incoming: readonly string[]
  own: readonly string[]
}): 'quick' | 'full' {
  if (update.conflicts > 0) return 'full'
  const own = new Set(update.own)
  return update.incoming.some((file) => own.has(file)) ? 'full' : 'quick'
}

/**
 * Finds the first of `count` merged branches whose prefix fails, knowing all `count` together fail and none pass
 * trivially: `passes(k)` runs the suite on the first `k` branches merged. Returns the failing branch's index and how
 * many before it passed together (0 when none was run), in about log2(count) runs.
 */
export async function bisectBatch(
  count: number,
  passes: (prefix: number) => Promise<boolean>,
): Promise<{ culprit: number; passing: number }> {
  let good = 0
  let bad = count
  while (bad - good > 1) {
    const middle = Math.floor((good + bad) / 2)
    if (await passes(middle)) good = middle
    else bad = middle
  }
  return { culprit: bad - 1, passing: good }
}

/**
 * The full-suite choice as a project's delivery settings show it, the same on every device: each place once, the one
 * that applies when nobody chose marked with where that comes from (the repository's `ramu.json`, else this host's
 * default), and the line under it for the place that applies now. Picking the marked place follows it again, so a
 * later change to `ramu.json` still counts.
 */
export function fullSuiteChoices(
  status: { fullSuite: { chosen: FullSuitePlace | null; repository: FullSuitePlace | null; place: FullSuitePlace } },
  t: (key: string, values?: Record<string, string | number>) => string,
  /** The person's own value, or the one being picked: what the "Just me" settings show. */
  shown: FullSuitePlace = status.fullSuite.chosen ?? status.fullSuite.place,
): {
  choices: { place: FullSuitePlace; value: FullSuitePlace | null; label: string; tag?: string; selected: boolean }[]
  help: string
} {
  const { repository } = status.fullSuite
  const fallback = repository ?? 'local'
  return {
    choices: FULL_SUITE_PLACES.map((place) => ({
      place,
      value: place === fallback ? null : place,
      label: t(FULL_SUITE_LABEL[place].title),
      ...(place === fallback ? { tag: repository ? t('From ramu.json') : t('Default') } : {}),
      selected: place === shown,
    })),
    help:
      repository && repository !== shown
        ? `${t(FULL_SUITE_LABEL[shown].help)} ${t('The project’s ramu.json sets {0}, which applies.', { 0: t(FULL_SUITE_LABEL[repository].title) })}`
        : t(FULL_SUITE_LABEL[shown].help),
  }
}
