/**
 * What makes a command heavy: it installs dependencies, runs a whole test suite, builds a project or typechecks all of
 * one. These are the commands that, started by several threads at once, keep a host's processor and disk saturated for minutes, so the
 * host runs only a few at a time and the rest wait their turn. Anything else (a single test file, one package's
 * typecheck, git, a dev server or a watcher) never waits.
 *
 * `app` is a command that launches a desktop app or a browser to check something in it: an Electron app, a browser
 * test run, a smoke test or a screenshot script. Each is hundreds of megabytes and a busy processor for as long as it
 * runs, so they have a line of their own with a smaller limit.
 */
export type HeavyKind = 'install' | 'test' | 'build' | 'project' | 'app'

const PACKAGE_MANAGERS = new Set(['pnpm', 'npm', 'yarn', 'bun'])
/** Words that only run what follows them. */
const WRAPPERS = new Set(['env', 'time', 'nice', 'nohup', 'caffeinate', 'command', 'exec', 'sudo', 'corepack', 'arch'])
/** Wrapper options that take a value as the next word: `env -u NAME`, `nice -n 10`, `timeout -s KILL`. */
const WRAPPER_VALUE_FLAGS = new Set(['-u', '--unset', '-C', '--chdir', '-S', '-n', '-s', '--signal', '-k', '-a'])
/** Package-manager options that take a value as the next word. */
const VALUE_FLAGS = new Set(['--filter', '-F', '--dir', '-C', '--prefix', '--workspace', '-w', '--cwd'])
const INSTALL_VERBS = new Set(['install', 'i', 'ci', 'add'])
const TEST_SCRIPT = /^(test|tests|check|ci|verify|e2e)(:.+)?$/
/** Package scripts that drive the app or a browser: `test:desktop-smoke`, `e2e`, `screenshots`, `perf:check`. */
const APP_SCRIPT = /(^|[:-])(smoke|e2e|screenshots?|shots|perf)([:-]|$)/
/** A script that launches an app or a browser cannot be told from its command, so its name or `RAMU_HEAVY=app` says so. */
const APP_SCRIPT_FILE = /(launch|shots?|screenshots?|smoke|e2e|perf|playwright|puppeteer|electron)[^/\s]*\.[cm]?[jt]s$/i
const MARKED_APP = /(^|\s)RAMU_HEAVY=app(\s|$)/
const APP_BINARIES = new Set(['electron', 'chromium', 'chrome', 'google-chrome', 'chromium-browser', 'msedge'])
const BUILD_SCRIPT = /^(build|dist|package|compile)(:.+)?$/
const TYPECHECK_SCRIPT = /^(typecheck|type-check|check-types)$/
/** Options that run a package script in one named folder or workspace. */
const ONE_PACKAGE_FLAGS = /^(-C|--dir|--prefix|--cwd|--workspace)(=|$)/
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
  // `FOO=1 timeout 600 pnpm test` and `env -u FOO nice -n 10 pnpm test` run pnpm test.
  while (start < all.length) {
    const word = all[start]!
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) start += 1
    else if (WRAPPERS.has(word) || word === 'timeout' || word === 'gtimeout') {
      start += 1
      while (all[start]?.startsWith('-')) start += WRAPPER_VALUE_FLAGS.has(all[start]!) ? 2 : 1
      // timeout's duration comes before the command it runs.
      if (word === 'timeout' || word === 'gtimeout') start += 1
    } else break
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

/** Runners whose plain arguments filter which test files run. */
const FILTERING = new Set(['vitest', 'jest'])

/** A command's words without where its output goes: `> log`, `2>&1`. */
function withoutRedirects(all: string[]): string[] {
  const kept: string[] = []
  for (let index = 0; index < all.length; index += 1) {
    const redirect = /^(\d*|&)(>>?|<)(.*)$/.exec(all[index]!)
    if (!redirect) kept.push(all[index]!)
    // `> log` names its file in the next word.
    else if (!redirect[3]) index += 1
  }
  return kept
}

/**
 * Whether Vitest or Jest is given files to run (`vitest run test/queue`), or a `test` script a name to hand on
 * (`pnpm test queue`). A word after an option may be that option's value, so it does not count.
 */
function filtered(all: string[]): boolean {
  const runner = all.findIndex((word) => FILTERING.has(word.split('/').at(-1)!))
  const script = PACKAGE_MANAGERS.has(all[0] ?? '') ? all.indexOf('test', 1) : -1
  const from = runner >= 0 ? runner : script
  if (from < 0) return false
  return all.slice(from + 1).some((word, index) => {
    const before = all[from + index]!
    if (word.startsWith('-') || (before.startsWith('-') && before !== '--')) return false
    // Not a subcommand, a redirection, or the whole test folder.
    return !/^(run|related)$|[&$]|^(\.\/)?(src|tests?|__tests__)?\/?$|^\.$/.test(word)
  })
}

/**
 * Whether a package script runs for one package only: one filter that names it, or one folder. Several filters, a
 * pattern (`{apps/**}`, `[origin/main]`, `web...`), `-r` or nothing at all may be the whole project.
 */
function onePackage(manager: string, args: string[]): boolean {
  if (args.includes('-r') || args.includes('--recursive')) return false
  const filters = args.flatMap((arg, index) => {
    const flag = /^(?:--filter|-F)(?:=(.*))?$/.exec(arg)
    return flag ? [flag[1] ?? args[index + 1] ?? ''] : []
  })
  if (filters.length) return filters.length === 1 && !/[*[!]|\.\.\./.test(filters[0]!)
  // `-w` names a workspace to npm; to pnpm it means the root.
  return args.some((arg) => ONE_PACKAGE_FLAGS.test(arg) || (manager === 'npm' && arg === '-w'))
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
      // Checking every crate or package compiles all of them short of code; one `-p` crate or one folder is quick.
      if (name === 'cargo' && (sub === 'check' || sub === 'clippy'))
        return args.some((arg) => /^(-p|--package)(=|$)/.test(arg)) ? null : 'build'
      if (name === 'go' && sub === 'vet') return args.includes('./...') ? 'build' : null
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
      // Without `--local` the build runs on Expo's servers; this host only uploads and waits.
      return sub === 'build' && args.includes('--local') ? 'build' : null
    case 'turbo':
    case 'nx': {
      const target = args.find((arg) => /^(test|build|check)(:|$)/.test(arg))
      if (target) return target.startsWith('build') ? 'build' : 'test'
      const narrowed = args.some((arg) => /^(--filter|-F|--projects?)(=|$)/.test(arg))
      return !narrowed && args.some((arg) => TYPECHECK_SCRIPT.test(arg)) ? 'build' : null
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
    case 'mypy':
    case 'pyright':
    case 'basedpyright':
      // Given files, it checks those; otherwise the whole project.
      return args.some((arg) => /\.pyi?$|^(--version|-V|--help|-h)$/.test(arg)) ? null : 'build'
    case 'tsc':
    case 'vue-tsc':
      // `tsc --noEmit` checks one tsconfig, one package's typecheck; `-b` follows every reference, as a build does.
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
    // Every package's compiler at once holds gigabytes, as a build does; one package's is a quick check.
    else if (TYPECHECK_SCRIPT.test(run.verb)) kind = onePackage(name, args) ? null : 'build'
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
  return kind === 'test' && (NARROWED.test(segment) || filtered(withoutRedirects(all))) && !GLOB.test(segment)
    ? null
    : kind
}

/** Shells whose heredoc is the script they run, so its lines count like the rest of the command. */
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash'])
const HEREDOC = /^<<-?[ \t]*\\?(['"]?)([A-Za-z_][\w-]*)\1/

/**
 * A shell line's parts, split at `&&`, `||`, `;`, `|` and new lines. Quoted text stays whole, so the pattern of
 * `grep -E "vitest|electron"` is never read as two commands, and comments and the text a heredoc writes are left out.
 */
function splitLine(line: string): string[] {
  const parts: string[] = []
  let part = ''
  /** What is open, innermost last: a quote, or `(` for a `$(…)` inside double quotes. */
  const open: string[] = []
  let heredocs: { end: string; script: boolean }[] = []
  const flush = () => {
    parts.push(part)
    part = ''
  }
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!
    const next = line[index + 1]
    const inside = open.at(-1)
    if (inside === "'") {
      if (char === "'") open.pop()
    } else if (char === '\\') {
      part += char + (next ?? '')
      index += 1
      continue
    } else if (inside === '"') {
      if (char === '"') open.pop()
      else if (char === '$' && next === '(') {
        open.push('(')
        flush()
        index += 1
        continue
      }
    } else if (char === '"' || char === "'") open.push(char)
    else if (char === '(' && inside === '(') open.push(char)
    else if (char === ')' && inside === '(') open.pop()
    else if (char === '#' && (index === 0 || /[\s;&|(]/.test(line[index - 1]!))) {
      const end = line.indexOf('\n', index)
      index = (end < 0 ? line.length : end) - 1
      continue
    } else if (char === '<' && next === '<' && line[index + 2] !== '<' && line[index - 1] !== '<') {
      const heredoc = HEREDOC.exec(line.slice(index))
      if (heredoc) {
        heredocs.push({ end: heredoc[2]!, script: SHELLS.has(words(part)[0] ?? '') })
        part += heredoc[0]
        index += heredoc[0].length - 1
        continue
      }
    } else if (char === '\n') {
      flush()
      for (const { end, script } of heredocs) {
        const body: string[] = []
        while (index < line.length - 1) {
          const stop = line.indexOf('\n', index + 1)
          const text = line.slice(index + 1, stop < 0 ? line.length : stop)
          index = stop < 0 ? line.length - 1 : stop
          if (text.trim() === end) break
          body.push(text)
        }
        if (script) parts.push(...splitLine(body.join('\n')))
      }
      heredocs = []
      continue
    } else if (char === ';' || char === '|' || (char === '&' && next === '&')) {
      flush()
      if (char !== ';' && next === char) index += 1
      continue
    }
    part += char
  }
  flush()
  return parts
}

/** The command's parts, with a line handed to a shell (`bash -c "pnpm test"`) split like the rest. */
function segmentsOf(command: string): string[] {
  const inner = [...command.matchAll(SHELL_LINE)].map((match) => match[1] ?? match[2] ?? '')
  return [command, ...inner].flatMap(splitLine)
}

/**
 * The part of a command line that makes it heavy, without its wrappers and redirections: `pnpm test` of
 * `set -e; cd app && env -u CI pnpm test > log 2>&1`. It names a command that came with no description.
 */
export function heavyPart(command: string): string | null {
  const segment = segmentsOf(command).find((part) => segmentKind(part) !== null)
  if (segment === undefined) return null
  return withoutRedirects(words(segment)).join(' ') || null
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

/** Work a command hands to someone else's machines: CI, an Expo build, a deploy or an upload to a store. */
export type RemoteKind = 'ci' | 'eas' | 'deploy' | 'upload'

const FASTLANE_UPLOAD = /^(pilot|deliver|supply|upload_\w+|testflight|appstore|firebase_app_distribution)$/
/** Words that do no work of their own between the parts of a line that waits on a remote. */
const FILLERS = new Set(['cd', 'sleep', 'echo', 'export', 'true', ':', 'date', 'printf'])

function remoteSegment(segment: string): RemoteKind | null {
  const all = words(segment)
  const packaged = all[0] === 'npx' || all[0] === 'bunx' || all[0] === 'pnpx' ? all.slice(1) : all
  const run = PACKAGE_MANAGERS.has(packaged[0] ?? '') ? packageVerb(packaged.slice(1)) : null
  const [name, ...args] =
    run && (run.verb === 'exec' || run.verb === 'dlx' || run.verb === 'x') ? run.rest : run ? [] : packaged
  if (!name) return null
  const plain = args.filter((arg) => !arg.startsWith('-'))
  const [sub, next] = plain
  switch (name.split('/').at(-1)) {
    case 'eas':
      if (sub === 'build') return args.includes('--local') ? null : 'eas'
      return sub === 'submit' ? 'upload' : sub === 'update' || sub === 'deploy' ? 'deploy' : null
    case 'gh':
      if (sub === 'workflow' && next === 'run') return 'ci'
      if (sub === 'run' && (next === 'watch' || next === 'rerun')) return 'ci'
      return sub === 'pr' && next === 'checks' && args.includes('--watch') ? 'ci' : null
    case 'vercel':
      return sub === undefined || sub === 'deploy' || sub === 'redeploy' || sub === 'promote' ? 'deploy' : null
    case 'wrangler':
      return sub === 'deploy' || sub === 'publish' || (sub === 'pages' && next === 'deploy') ? 'deploy' : null
    case 'netlify':
      return sub === 'deploy' ? 'deploy' : null
    case 'fastlane':
      return plain.some((word) => FASTLANE_UPLOAD.test(word)) ? 'upload' : null
    case 'xcrun':
      return sub === 'altool' || sub === 'notarytool' ? 'upload' : null
    case 'altool':
    case 'notarytool':
      return 'upload'
    default:
      return null
  }
}

/**
 * The remote work a command line starts or waits on, or null: an Expo build without `--local`, a GitHub workflow or a
 * watch on its run, a deploy, an upload to a store or to notarization. This host does almost nothing while it runs, so
 * the command never waits in the line for heavy commands.
 */
export function remoteWork(command: string): RemoteKind | null {
  for (const segment of segmentsOf(command)) {
    const kind = remoteSegment(segment)
    if (kind) return kind
  }
  return null
}

/**
 * Whether a command line only waits on remote work: every part of it either does (`gh run watch`, `eas build`) or is a
 * filler such as `cd` or `sleep`, and none is heavy here. An agent whose turn stands on such a call holds no agent
 * slot on the host: the work is on someone else's machines.
 */
export function remoteWait(command: string, project: readonly string[] = []): RemoteKind | null {
  if (heavyCommand(command, project)) return null
  let found: RemoteKind | null = null
  for (const segment of command.split(/&&|\|\||[;|\n]/)) {
    const [name] = words(segment)
    if (!name) continue
    const kind = remoteSegment(segment)
    if (kind) found ??= kind
    else if (!FILLERS.has(name)) return null
  }
  return found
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
