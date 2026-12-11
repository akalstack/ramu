/**
 * What makes a command heavy: it installs dependencies, runs a whole test suite or builds a project. These are the
 * commands that, started by several threads at once, keep a host's processor and disk saturated for minutes, so the
 * host runs only a few at a time and the rest wait their turn. Anything else (a single test file, a typecheck, git,
 * a dev server or a watcher) never waits.
 *
 * `app` is a command that launches a desktop app or a browser to check something in it: an Electron app, a browser
 * test run, a smoke test or a screenshot script. Each is hundreds of megabytes and a busy processor for as long as it
 * runs, so they have a line of their own with a smaller limit.
 */
export type HeavyKind = 'install' | 'test' | 'build' | 'project' | 'app'

const PACKAGE_MANAGERS = new Set(['pnpm', 'npm', 'yarn', 'bun'])
/** Words that only run what follows them. */
const WRAPPERS = new Set(['env', 'time', 'nice', 'nohup', 'caffeinate', 'command', 'exec', 'sudo', 'corepack', 'arch'])
/** Package-manager options that take a value as the next word. */
const VALUE_FLAGS = new Set(['--filter', '-F', '--dir', '-C', '--prefix', '--workspace', '-w', '--cwd'])
const INSTALL_VERBS = new Set(['install', 'i', 'ci', 'add'])
const TEST_SCRIPT = /^(test|tests|check|ci|verify|e2e)(:.+)?$/
/** Package scripts that drive the app or a browser: `test:desktop-smoke`, `e2e`, `screenshots`. */
const APP_SCRIPT = /(^|[:-])(smoke|e2e|screenshots?|shots)([:-]|$)/
/** A script that launches an app or a browser cannot be told from its command, so its name or `RAMU_HEAVY=app` says so. */
const APP_SCRIPT_FILE = /(launch|shots?|screenshots?|smoke|e2e|playwright|puppeteer|electron)[^/\s]*\.[cm]?[jt]s$/i
const MARKED_APP = /(^|\s)RAMU_HEAVY=app(\s|$)/
const APP_BINARIES = new Set(['electron', 'chromium', 'chrome', 'google-chrome', 'chromium-browser', 'msedge'])
const BUILD_SCRIPT = /^(build|dist|package|compile)(:.+)?$/
/** Runs that keep going until stopped hold no turn: they never end, so they would keep their room forever. */
const WATCHING = /(^|\s)(--watch|--watchAll|watch|dev|serve|start)(\s|$)|--watch=/
/** A run narrowed to some files or names is a quick check, not the suite. */
const NARROWED =
  /(\.(test|spec)\.[cm]?[jt]sx?\b|_test\.(go|py)\b|\btest_\w+\.py\b|::|(^|\s)(-t|-k|-run|--grep|--testNamePattern|--test-name-pattern)(\s|=|$))/
/** A path with a wildcard names many files: `node --test test/*.test.mjs` is the suite, not one file. */
const GLOB = /\S*[*?]\S*\.(test|spec)\.|\S*\.(test|spec)\.\S*[*{]/
/** `bash -c "…"` and `sh -lc '…'` run the line they are given. */
const SHELL_LINE = /(?:^|[\s;&|(])(?:ba|z|da)?sh\s+-[a-z]*c\s+(?:"([^"]*)"|'([^']*)')/g

function words(segment: string): string[] {
  const all = segment
    .trim()
    .split(/\s+/)
    // A subshell or a group runs what is inside it: `(cd app && pnpm test)`.
    .map((word) => word.replace(/^[({]+|[)}]+$/g, '').replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
  let start = 0
  // `FOO=1 timeout 600 pnpm test` runs pnpm test.
  while (start < all.length) {
    const word = all[start]!
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word) || WRAPPERS.has(word)) start += 1
    else if (word === 'timeout' || word === 'gtimeout') start += 2
    else break
  }
  return all.slice(start)
}

/** The script or subcommand a package manager runs, past its options: `pnpm --filter web run build` gives `build`. */
function packageVerb(args: string[]): { verb: string; rest: string[] } | null {
  let index = 0
  while (index < args.length && args[index]!.startsWith('-')) index += VALUE_FLAGS.has(args[index]!) ? 2 : 1
  let verb = args[index]
  if (verb === 'run' || verb === 'run-script') {
    index += 1
    while (index < args.length && args[index]!.startsWith('-')) index += 1
    verb = args[index]
  }
  return verb === undefined ? null : { verb, rest: args.slice(index + 1) }
}

function runnerKind(name: string, args: string[]): HeavyKind | null {
  const sub = args.find((arg) => !arg.startsWith('-'))
  if (APP_BINARIES.has(name.split('/').at(-1)!.toLowerCase())) return 'app'
  switch (name) {
    case 'vitest':
    case 'jest':
    case 'pytest':
    case 'mocha':
    case 'ava':
    case 'rspec':
    case 'phpunit':
    case 'tox':
    case 'nox':
    case 'ctest':
      return 'test'
    case 'playwright':
      return sub === 'test' || sub === 'open' || sub === 'codegen' ? 'app' : null
    case 'cypress':
      return sub === 'run' || sub === 'open' ? 'app' : null
    case 'node':
    case 'tsx':
      // Node's own runner, or a script named for launching an app; any other script is judged by the project's own
      // heavy commands.
      if (sub && APP_SCRIPT_FILE.test(sub)) return 'app'
      return name === 'node' && args.includes('--test') ? 'test' : null
    case 'go':
    case 'cargo':
    case 'swift':
    case 'dotnet':
    case 'flutter':
    case 'bazel':
    case 'deno':
    case 'zig':
      return sub === 'test' || sub === 'nextest' ? 'test' : sub === 'build' || sub === 'publish' ? 'build' : null
    case 'cmake':
      return args.includes('--build') ? 'build' : null
    case 'composer':
      return sub === 'install' || sub === 'update' ? 'install' : null
    case 'rake':
      return sub === 'test' || sub === 'spec' ? 'test' : null
    case 'expo':
      return sub === 'export' || sub === 'prebuild' || (sub?.startsWith('run:') ?? false) ? 'build' : null
    case 'pip':
    case 'pip3':
    case 'pod':
    case 'bundle':
    case 'poetry':
      return sub === 'install' ? 'install' : null
    case 'uv':
      return sub === 'sync' || (sub === 'pip' && args.includes('install')) ? 'install' : null
    case 'xcodebuild':
      return args.includes('test') ? 'test' : 'build'
    case 'gradle':
    case './gradlew':
    case 'gradlew':
      return sub === 'test' || sub === 'check' || (sub && /^(connected|test)\w*Test$/.test(sub))
        ? 'test'
        : sub && /^(build|assemble|bundle|install)/.test(sub)
          ? 'build'
          : null
    case 'mvn':
    case './mvnw':
      return sub === 'test' || sub === 'verify' ? 'test' : sub === 'package' || sub === 'install' ? 'build' : null
    case 'docker':
      return sub === 'build' || (sub === 'compose' && args.includes('build')) ? 'build' : null
    case 'eas':
      return sub === 'build' ? 'build' : null
    case 'turbo':
    case 'nx': {
      const target = args.find((arg) => /^(test|build|check)(:|$)/.test(arg))
      return target ? (target.startsWith('build') ? 'build' : 'test') : null
    }
    case 'next':
    case 'vite':
    case 'astro':
    case 'electron-vite':
    case 'rspack':
    case 'tsup':
    case 'docusaurus':
    case 'remix':
    case 'nuxt':
      return sub === 'build' ? 'build' : null
    case 'electron-builder':
    case 'electron-forge':
    case 'webpack':
    case 'rollup':
      return 'build'
    case 'tsc':
      return args.includes('-b') || args.includes('--build') ? 'build' : null
    default:
      return null
  }
}

function segmentKind(segment: string): HeavyKind | null {
  if (MARKED_APP.test(segment)) return 'app'
  if (WATCHING.test(segment)) return null
  const all = words(segment)
  const [name, ...args] = all
  if (!name) return null
  let kind: HeavyKind | null
  if (PACKAGE_MANAGERS.has(name)) {
    const run = packageVerb(args)
    // `yarn` on its own installs.
    if (!run) return name === 'yarn' ? 'install' : null
    if (INSTALL_VERBS.has(run.verb) || (name === 'yarn' && run.verb === 'add')) kind = 'install'
    else if (APP_SCRIPT.test(run.verb)) kind = 'app'
    else if (name === 'bun' && run.verb !== 'run' && APP_SCRIPT_FILE.test(run.verb)) kind = 'app'
    else if (TEST_SCRIPT.test(run.verb)) kind = 'test'
    else if (BUILD_SCRIPT.test(run.verb)) kind = 'build'
    else if (run.verb === 'exec' || run.verb === 'dlx' || run.verb === 'x')
      kind = runnerKind(run.rest[0] ?? '', run.rest.slice(1))
    else kind = runnerKind(run.verb, run.rest)
  } else if (name === 'npx' || name === 'bunx' || name === 'pnpx' || name === 'uvx') {
    const at = args.findIndex((arg) => !arg.startsWith('-'))
    kind = at < 0 ? null : runnerKind(args[at]!, args.slice(at + 1))
  } else if (name === 'bundle' && args[0] === 'exec') kind = runnerKind(args[1] ?? '', args.slice(2))
  else if (name === 'python' || name === 'python3')
    kind = args[0] === '-m' ? runnerKind(args[1] ?? '', args.slice(2)) : null
  else if (name === 'make') kind = args.every((arg) => /^(all|build|test|check|-j\d*)$/.test(arg)) ? 'build' : null
  else kind = runnerKind(name, args)
  return kind === 'test' && NARROWED.test(segment) && !GLOB.test(segment) ? null : kind
}

/** The command's parts, with a line handed to a shell (`bash -c "pnpm test"`) split like the rest. */
function segmentsOf(command: string): string[] {
  const inner = [...command.matchAll(SHELL_LINE)].map((match) => match[1] ?? match[2] ?? '')
  return [command, ...inner].flatMap((line) => line.split(/&&|\|\||[;|\n]/))
}

const normalize = (command: string) => command.trim().replace(/\s+/g, ' ')

/**
 * Whether a command line is heavy, and what kind: any of its `&&`, `||`, `;` or `|` parts installing, testing the
 * whole suite or building. `project` lists the project's own commands marked heavy (`ramu.json` actions with
 * `heavy: true`, the stack's build and test); a line running one of them counts too.
 */
export function heavyCommand(command: string, project: readonly string[] = []): HeavyKind | null {
  const segments = segmentsOf(command)
  const kinds = segments.map(segmentKind).filter((kind): kind is HeavyKind => kind !== null)
  // An app launch names the line it waits in, which has the fewest places, whatever else the line also runs.
  if (kinds.length)
    return kinds.includes('app')
      ? 'app'
      : kinds.includes('install')
        ? 'install'
        : kinds.includes('build')
          ? 'build'
          : 'test'
  const line = normalize(command)
  const own = segments.map(normalize)
  return project.some((entry) => {
    const wanted = normalize(entry)
    return !!wanted && (line === wanted || own.includes(wanted))
  })
    ? 'project'
    : null
}

/**
 * A command that keeps running until stopped and keeps a processor busy while it does: a dev server, a bundler or a
 * watcher. It holds no turn in the heavy-command line, but it holds room on the host until it is stopped.
 */
export function longRunningCommand(command: string): boolean {
  return segmentsOf(command).some((segment) => WATCHING.test(segment))
}

/**
 * Whether a provider's heavy commands wait for room. Claude's are held by its Bash hook, and OpenCode and the ACP
 * agents ask before each command, which is where Ramu holds them. Codex asks before each command except on Auto
 * access, where it decides itself when to ask; Cursor's SDK never asks. Those run a build at once, so the resources
 * panel says so rather than showing a limit that does not hold.
 */
export function commandsHeld(provider: string, access: string): boolean {
  if (provider === 'cursor') return false
  return provider !== 'codex' || access !== 'auto'
}

/** Whether the command launches a desktop app or a browser, which waits in the line for those. */
export const appLaunch = (command: string): boolean => heavyCommand(command) === 'app'

/**
 * How many app and browser launches run at once on a host: one, or two from 32 GB of memory. Each built Electron app
 * with its browser holds most of a gigabyte, so two threads checking the app at once is what a 16 GB host cannot take.
 */
export const appLaunchLimit = (totalBytes: number): number => (totalBytes >= 32 * 1024 ** 3 ? 2 : 1)

/** How many heavy commands run at once on a host by default: a quarter of its cores, at least one. */
export const automaticHeavyLimit = (cores: number): number => Math.max(1, Math.floor(cores / 4))
