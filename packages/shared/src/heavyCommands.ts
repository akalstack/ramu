import { pathFrom, SHELLS, SUBSTITUTED, programName, shellCommands, type ShellCommand } from '@ramu/shared/shellLine'

/**
 * What a command's text says about how heavy it is: it installs dependencies, runs a whole test suite, builds a project,
 * typechecks all of one, or does other work known to be long (`work`: encoding video, restoring a database, running a
 * model). The text is only a head start for the first run; what a command was measured to use decides from then on.
 * These are the commands that, started by several threads at once, keep a host's processor and disk saturated for
 * minutes, so the host runs only a few at a time and the rest wait their turn. Anything else (a single test file, one
 * package's typecheck, git, a dev server or a watcher) never waits.
 *
 * `app` is a command that launches a desktop app or a browser to check something in it: an Electron app, a browser
 * test run, a smoke test or a screenshot script. Each is hundreds of megabytes and a busy processor for as long as it
 * runs, so they have a line of their own with a smaller limit.
 */
export type HeavyKind = 'install' | 'test' | 'build' | 'work' | 'project' | 'app'

/**
 * What one command is by its text: heavy; `light`, which never waits; `quick`, taken for a short check until it is
 * measured to be more; or unknown (null), such as a project's own script.
 */
type Verdict = HeavyKind | 'light' | 'quick' | null

/** The commands inside a script a command calls, or null when it calls none that can be read. It never runs anything. */
export type ScriptReader = (command: ShellCommand) => ShellCommand[] | null

const PACKAGE_MANAGERS = new Set(['pnpm', 'npm', 'yarn', 'bun'])
/** Words that only run what follows them. */
const WRAPPERS = new Set([
  ...['env', 'time', 'gtime', 'nice', 'nohup', 'caffeinate', 'command', 'exec', 'sudo', 'corepack', 'arch', 'setsid'],
  ...['stdbuf', 'unbuffer', 'xcrun'],
])
/** Wrappers whose first plain word is theirs: `timeout 600 …`, `flock build.lock …`. */
const WRAPPERS_WITH_WORD = new Set(['timeout', 'gtimeout', 'flock', 'lockf'])
/** Tools that run what follows in the project's own setup: `uv run pytest`, `bundle exec rspec`, `npx vitest run`. */
const RUNNERS = new Map<string, readonly string[]>([
  ['npx', []],
  ['bunx', []],
  ['pnpx', []],
  ['uvx', []],
  ['pnpm', ['exec', 'dlx', 'x']],
  ['npm', ['exec', 'x']],
  ['yarn', ['exec', 'dlx']],
  ['bun', ['x']],
  ['bundle', ['exec']],
  ['rbenv', ['exec']],
  ['uv', ['run']],
  ['poetry', ['run']],
  ['pipenv', ['run']],
  ['pdm', ['run']],
  ['hatch', ['run']],
  ['conda', ['run']],
  ['mise', ['exec', 'x']],
])
const RUNNER_VALUE_FLAGS = new Set(['-p', '--package', '-n', '--name', '--with', '--python'])
/** Wrapper options that take a value as the next word: `env -u NAME`, `nice -n 10`, `timeout -s KILL`. */
const WRAPPER_VALUE_FLAGS = new Set([
  ...['-u', '--unset', '-C', '--chdir', '-S', '-n', '-s', '--signal', '-k', '-a', '-w', '--sdk', '-sdk'],
])
/** Package-manager options that take a value as the next word. */
const VALUE_FLAGS = new Set(['--filter', '-F', '--dir', '-C', '--prefix', '--workspace', '-w', '--cwd'])
const INSTALL_VERBS = new Set(['install', 'i', 'ci', 'add'])
const TEST_SCRIPT = /^(test|tests|check|ci|verify|e2e)(:.+)?$/
/** Package scripts that drive the app or a browser: `test:desktop-smoke`, `e2e`, `screenshots`, `perf:check`. */
const APP_SCRIPT = /(^|[:-])(smoke|e2e|screenshots?|shots|perf)([:-]|$)/
/** A script that launches an app or a browser cannot be told from its command, so its name or `RAMU_HEAVY=app` says so. */
const APP_SCRIPT_FILE = /(launch|shots?|screenshots?|smoke|e2e|perf|playwright|puppeteer|electron)[^/\s]*\.[cm]?[jt]s$/i
const MARKED_APP = 'RAMU_HEAVY=app'
const APP_BINARIES = new Set(['electron', 'chromium', 'chrome', 'google-chrome', 'chromium-browser', 'msedge'])
const BUILD_SCRIPT = /^(build|dist|package|compile)(:.+)?$/
const TYPECHECK_SCRIPT = /^(typecheck|type-check|check-types)$/
/** Options that run a package script in one named folder or workspace. */
const ONE_PACKAGE_FLAGS = /^(-C|--dir|--prefix|--cwd|--workspace)(=|$)/
/** Runs that keep going until stopped hold no turn: they never end, so they would keep their room forever. */
const WATCHING = new Set(['--watch', '--watchAll', 'watch', 'dev', 'serve', 'start'])
/** Asked only to say something: the tool prints it and ends. */
const ONLY_SAYS =
  /^(--version|--help|--dry-run|--list|--show-bin-path|--show-codecov-path|-showBuildSettings|-showsdks|-list|-version|DRY_RUN=[^0].*)$/
/** Targets of make, just and task named for building or testing everything. */
const BUILD_TARGET =
  /^(all|build|test|tests|check|ci|verify|e2e|dist|package|compile|release)([-_:](all|full|release|debug|unit|integration|e2e|ci|app|apps))*$/
/**
 * Everyday programs whose name and arguments say nothing about how much they do: one run over a whole disk must not make
 * every later one wait. They are measured like any other while they run, but never remembered.
 */
const EVERYDAY = new Set([
  ...['cat', 'sed', 'grep', 'egrep', 'rg', 'awk', 'head', 'tail', 'find', 'fd', 'ls', 'wc', 'sort', 'uniq', 'cut'],
  ...[
    'tr',
    'tee',
    'xargs',
    'jq',
    'diff',
    'cmp',
    'file',
    'stat',
    'du',
    'df',
    'tree',
    'less',
    'which',
    'type',
    'read',
    'test',
  ],
  ...['[', '[[', 'cd', 'echo', 'printf', 'export', 'set', 'unset', 'local', 'shift', 'trap', 'exit', 'return', 'true'],
  ...['false', ':', 'sleep', 'wait', 'date', 'env', 'pwd', 'for', 'case', 'function', 'done', 'fi', 'esac', 'break'],
  ...['continue', 'cp', 'mv', 'rm', 'mkdir', 'rmdir', 'ln', 'touch', 'chmod', 'mktemp', 'kill', 'pkill', 'pgrep', 'ps'],
  ...['lsof', 'top', 'open', 'osascript', 'defaults', 'sysctl', 'uptime', 'git', 'gh', 'glab', 'curl', 'wget', 'ssh'],
  ...['scp', 'nc', 'ping', 'dig', 'az', 'aws', 'gcloud', 'kubectl', 'seq', 'basename'],
  ...['dirname', 'realpath', 'source', '.', 'tput', 'clear', 'man', 'log', 'ulimit', 'if', 'pmset', 'sw_vers', 'uname'],
])
/** A run narrowed to some files or names is a quick check, not the suite. */
const NARROWED =
  /(\.(test|spec)\.[cm]?[jt]sx?\b|_(test|spec)\.(go|py|rb|exs)\b|\w+Test\.php\b|\btest_\w+\.py\b|::|(^|\s)(-t|-k|-run|--grep|--testNamePattern|--test-name-pattern)(\s|=|$))/
/** A path with a wildcard names many files: `node --test test/*.test.mjs` is the suite, not one file. */
const GLOB = /\S*[*?]\S*\.(test|spec)\.|\S*\.(test|spec)\.\S*[*{]/

/**
 * A command's words without its wrappers: `timeout 600 env CI=1 pnpm test` runs `pnpm test`. Runners such as `npx` go
 * as well, except where the command is shown to a person.
 */
function unwrapped(words: readonly string[], runners = true): string[] {
  let start = 0
  while (start < words.length) {
    const word = words[start]!
    const name = programName(word)
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) start += 1
    else if (WRAPPERS.has(name) || WRAPPERS_WITH_WORD.has(name)) {
      start += 1
      while (words[start]?.startsWith('-')) start += WRAPPER_VALUE_FLAGS.has(words[start]!) ? 2 : 1
      if (WRAPPERS_WITH_WORD.has(name)) start += 1
    } else if (runners && RUNNERS.has(name)) {
      const verbs = RUNNERS.get(name)!
      if (verbs.length && !verbs.includes(words[start + 1] ?? '')) break
      start += verbs.length ? 2 : 1
      while (words[start]?.startsWith('-')) start += RUNNER_VALUE_FLAGS.has(words[start]!) ? 2 : 1
      // `npx vitest@5 run` names a version.
      const [program, ...rest] = words.slice(start)
      return program === undefined ? [] : unwrapped([program.replace(/(?<=.)@[\w.^~-]+$/, ''), ...rest])
    } else break
  }
  return words.slice(start)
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
    // `vitest run $(git diff --name-only)` names the files a command lists.
    if (word === SUBSTITUTED) return true
    if (word.startsWith('-') || (before.startsWith('-') && before !== '--')) return false
    // Not a subcommand, a variable that may be empty, or the whole test folder.
    return !/^(run|related)$|[$]|^(\.\/)?(src|tests?|__tests__)?\/?$|^\.$/.test(word)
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

/**
 * Whether make, just or task is asked for a target that builds or tests everything. `ONLY=x` and other settings do not
 * narrow it: what they pick is still compiled with everything it needs.
 */
function targetKind(name: string, args: string[]): Verdict {
  const targets = args.filter((arg, index) => {
    const before = args[index - 1] ?? ''
    return (
      !arg.startsWith('-') &&
      !/^\w+:?=/.test(arg) &&
      !/^(-[Cfdj]|--(directory|file|justfile|working-directory))$/.test(before)
    )
  })
  if (name === 'make' && args.some((arg) => arg === '-n' || arg === '--just-print')) return 'light'
  // `make` on its own builds; `just` and `task` list what there is.
  if (!targets.length) return name === 'make' ? 'build' : null
  return targets.some((target) => BUILD_TARGET.test(target)) ? 'build' : null
}

function runnerKind(program: string, args: string[]): Verdict {
  const name = programName(program)
  // `cargo +nightly test` names a toolchain.
  const sub = args.find((arg) => !/^[-+]/.test(arg))
  if (APP_BINARIES.has(name.toLowerCase())) return 'app'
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
    case 'xctest':
      return 'test'
    case 'unittest':
      // `python -m unittest` finds every test; given a name, it runs that one.
      return sub === undefined || sub === 'discover' ? 'test' : 'light'
    case 'make':
    case 'gmake':
      return targetKind('make', args)
    case 'just':
    case 'task':
      return targetKind(name, args)
    case 'ninja':
    case 'autoninja':
    case 'siso':
      // `-t` runs one of ninja's own small tools and `-n` only says what it would do.
      return args.includes('-t') || args.includes('-n') || sub === 'clean' ? 'light' : 'build'
    case 'meson':
    case 'bazelisk':
    case 'buck2':
    case 'sbt':
    case 'mix':
    case 'scons':
      if (name === 'scons') return args.includes('-c') ? 'light' : 'build'
      return sub === 'test' ? 'test' : sub === 'compile' || sub === 'build' ? 'build' : null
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
        return args.some((arg) => /^(-p|--package)(=|$)/.test(arg)) ? 'quick' : 'build'
      if (name === 'go' && sub === 'vet') return args.includes('./...') ? 'build' : 'quick'
      if (name === 'dotnet' && sub === 'restore') return 'install'
      return sub === 'test' || sub === 'nextest' ? 'test' : sub === 'build' || sub === 'publish' ? 'build' : null
    case 'cmake':
      return args.includes('--build') ? 'build' : null
    case 'composer':
      return sub === 'install' || sub === 'update' ? 'install' : null
    case 'rake':
    case 'rails':
    case 'artisan':
      return sub === 'test' || sub === 'spec' ? 'test' : sub === 'assets:precompile' ? 'build' : null
    case 'pest':
    case 'minitest':
      return 'test'
    case 'php':
      // `php artisan test` and `php vendor/bin/phpunit` run the tool that is named.
      return sub ? runnerKind(sub, args.slice(args.indexOf(sub) + 1)) : null
    case 'expo':
      return sub === 'export' || sub === 'prebuild' || (sub?.startsWith('run:') ?? false) ? 'build' : null
    case 'pip':
    case 'pip3':
    case 'pod':
    case 'bundle':
    case 'poetry':
    case 'brew':
    case 'apt':
    case 'apt-get':
    case 'dnf':
    case 'gem':
    case 'conda':
    case 'choco':
    case 'winget':
      return sub === 'install' ? 'install' : null
    case 'uv':
      return sub === 'sync' || (sub === 'pip' && args.includes('install')) ? 'install' : null
    case 'xcodebuild':
      return args.includes('test') ? 'test' : 'build'
    case 'gradle':
    case 'gradlew': {
      // Several tasks may be asked for, each of one module: `clean :app:assembleDebug`.
      const tasks = args.filter((arg) => !arg.startsWith('-')).map((arg) => arg.split(':').at(-1)!)
      if (tasks.some((task) => /^(test|check)$|^(connected|test)\w*Test$/.test(task))) return 'test'
      return tasks.some((task) => /^(build|assemble|bundle|install)/.test(task)) ? 'build' : null
    }
    case 'mvn':
    case 'mvnw':
    case 'mvnd':
    case 'ant':
    case 'lein':
      return args.some((arg) => /^(test|verify|integration-test)$/.test(arg))
        ? 'test'
        : args.some((arg) => /^(compile|package|install|deploy|jar|uberjar)$/.test(arg))
          ? 'build'
          : null
    case 'docker':
    case 'podman':
    case 'nerdctl':
    case 'docker-compose':
      return args.includes('build') || args.includes('--build') || (sub === 'buildx' && args.includes('bake'))
        ? 'build'
        : null
    case 'pg_restore':
    case 'mongorestore':
    case 'mysqlimport':
    case 'HandBrakeCLI':
    case 'whisper':
    case 'whisper-cli':
    case 'llama-cli':
    case 'llama-bench':
    case 'hyperfine':
    case 'wrk':
    case 'spark-submit':
      return 'work'
    case 'ffmpeg':
      // Copying the streams or making single pictures is quick; encoding is not.
      return args.some(
        (arg, index) =>
          /\.(png|jpe?g|webp)$/i.test(args.at(-1)!) ||
          arg === 'copy' ||
          arg === '-vframes' ||
          arg.startsWith('-frames') ||
          (arg === '-f' && args[index + 1] === 'null'),
      )
        ? 'quick'
        : args.includes('-i')
          ? 'work'
          : null
    case 'ollama':
      return sub === 'run' || sub === 'create' ? 'work' : null
    case 'dbt':
      return sub === 'run' || sub === 'build' ? 'work' : null
    case 'k6':
      return sub === 'run' ? 'work' : null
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
      return args.some((arg) => /\.pyi?$|^(--version|-V|--help|-h)$/.test(arg)) ? 'quick' : 'build'
    case 'tsc':
    case 'vue-tsc':
      // `tsc --noEmit` checks one tsconfig, one package's typecheck; `-b` follows every reference, as a build does.
      return args.includes('-b') || args.includes('--build') ? 'build' : 'quick'
    default:
      return null
  }
}

const watching = (words: readonly string[]) => words.some((word) => WATCHING.has(word) || word.startsWith('--watch='))

function verdict(command: ShellCommand): Verdict {
  if (command.assignments.includes(MARKED_APP) || command.words.includes(MARKED_APP)) return 'app'
  if (watching(command.words)) return 'light'
  const all = unwrapped(command.words)
  const [first, ...args] = all
  if (!first) return 'light'
  const name = programName(first)
  if (args.some((arg) => ONLY_SAYS.test(arg))) return 'light'
  let kind: Verdict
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
    else if (TYPECHECK_SCRIPT.test(run.verb)) kind = onePackage(name, args) ? 'quick' : 'build'
    else if (run.verb === 'exec' || run.verb === 'dlx' || run.verb === 'x')
      kind = runnerKind(run.rest[0] ?? '', run.rest.slice(1))
    else kind = runnerKind(run.verb, run.rest)
  } else if (/^python[\d.]*$/.test(name)) {
    const module = args.indexOf('-m')
    const script = args.findIndex((arg) => !arg.startsWith('-'))
    kind =
      module >= 0 && (script < 0 || module < script) ? runnerKind(args[module + 1] ?? '', args.slice(module + 2)) : null
  } else kind = runnerKind(name, args)
  return kind === 'test' && narrowed(all) ? 'light' : kind
}

/** Whether a test run is given some files or names, so it is a quick check and not the suite. */
function narrowed(words: string[]): boolean {
  const text = words.join(' ')
  return (NARROWED.test(text) || filtered(words)) && !GLOB.test(text)
}

/** Words that stand for the same command however it was reached: no wrappers, no shell before a script, no `./`. */
function plain(words: readonly string[]): string[] {
  const all = unwrapped(words)
  const script = SHELLS.has(programName(all[0] ?? ''))
    ? all.findIndex((word, index) => index > 0 && !word.startsWith('-'))
    : 0
  return all.slice(Math.max(0, script)).map((word) => word.replace(/^\.\//, ''))
}

/** A project's own heavy command, ready to compare: its words, or a pattern when it has a `*`. */
type OwnCommand = (words: string[]) => number

const ownCommands = new Map<string, OwnCommand[]>()

/** The commands of one entry, each telling how many words of a command it covers, or 0 for another command. */
function ownCommand(entry: string): OwnCommand[] {
  const kept = ownCommands.get(entry)
  if (kept) return kept
  const made = shellCommands(entry)
    .map(({ words }) => plain(words))
    .filter((words) => words.length && words[0] !== 'cd')
    .map((words): OwnCommand => {
      const patterns = words.map((word) =>
        word.includes('*')
          ? new RegExp(
              `^${word
                .split('*')
                .map((text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
                .join('.*')}$`,
            )
          : word,
      )
      return (given) =>
        patterns.every((pattern, index) => {
          const word = given[index]
          return word !== undefined && (typeof pattern === 'string' ? pattern === word : pattern.test(word))
        })
          ? patterns.length
          : 0
    })
  // Entries are few and change with the project's file; a host that sees many keeps only the newest.
  if (ownCommands.size > 500) ownCommands.clear()
  ownCommands.set(entry, made)
  return made
}

/**
 * Whether the line runs one of the project's own heavy commands: it starts the same way, so redirections, wrappers and
 * more arguments make no difference, except test files or names that narrow it. An entry of several commands counts
 * when all of them run, in order.
 */
function runsOwn(commands: readonly ShellCommand[], project: readonly string[]): boolean {
  if (!project.length) return false
  const given = commands.map((command) => plain(command.words))
  return project.some((entry) => {
    const wanted = ownCommand(entry)
    if (!wanted.length) return false
    let next = 0
    for (const words of given) {
      const covered = wanted[next]!(words)
      if (!covered || words.slice(covered).some((word) => ONLY_SAYS.test(word))) continue
      // Test files or names after it make it a quick check, unless the entry itself names them.
      if (narrowed(words) && !narrowed(words.slice(0, covered))) continue
      next += 1
      if (next === wanted.length) return true
    }
    return false
  })
}

/** The programs a line runs, by name and past whatever runs them. */
export const programsOf = (line: string): string[] =>
  shellCommands(line).map(({ words }) => programName(unwrapped(words)[0] ?? ''))

/** Whether a line runs one of these commands of the project's own. */
export const projectCommand = (line: string, project: readonly string[]): boolean =>
  runsOwn(shellCommands(line), project)

/**
 * The part of a command line that makes it heavy, without its wrappers and redirections: `pnpm test` of
 * `set -e; cd app && env -u CI pnpm test > log 2>&1`. It names a command that came with no description.
 */
export function heavyPart(command: string): string | null {
  const heavy = shellCommands(command).find((part) => isHeavy(verdict(part)))
  return heavy ? unwrapped(heavy.words, false).join(' ') || null : null
}

const isHeavy = (kind: Verdict): kind is HeavyKind => kind !== null && kind !== 'light' && kind !== 'quick'

/** Asked of a script that can also build, these are the quick things it does: `make format`, `scripts/tool.sh --clean`. */
const QUICK_JOB = /^-*(format|fmt|clean|help|status|stop|logs?)$/

/** How deep a script may call another one before the search ends: a make target that runs the project's build script. */
const DEEPEST_SCRIPT = 2

/** What a script runs, for a command that says nothing of it itself. A script that also watches never ends by itself. */
function insideKind(command: ShellCommand, scripts: ScriptReader, depth: number): Verdict {
  if (command.words.some((word) => QUICK_JOB.test(word))) return null
  const inside = scripts(command)
  if (!inside?.length || inside.some((part) => watching(part.words))) return null
  const kinds = inside.map((part) => {
    const kind = verdict(part)
    if (kind !== null) return kind
    // A script's own helper in front of a build tool: `limited ninja -C out app`.
    const helped =
      part.words.length > 1 && !EVERYDAY.has(programName(part.words[0]!))
        ? verdict({ ...part, words: part.words.slice(1) })
        : null
    if (isHeavy(helped)) return helped
    return depth < DEEPEST_SCRIPT ? insideKind(part, scripts, depth + 1) : null
  })
  return strongest(kinds.filter(isHeavy))
}

/** An app launch names the line it waits in, which has the fewest places, whatever else the line also runs. */
function strongest(kinds: readonly HeavyKind[]): HeavyKind | null {
  return (['app', 'install', 'build', 'test', 'work', 'project'] as const).find((kind) => kinds.includes(kind)) ?? null
}

export interface HeavyContext {
  /**
   * The project's own heavy commands: `heavyCommands` and the actions with `heavy: true` of its `ramu.json`, and the
   * stack's build and test. `*` stands for any text within a word.
   */
  project?: readonly string[]
  /** The folder the line runs in, which `scripts` reads from. */
  cwd?: string
  /** Reads the script, make target or package script a command calls. */
  scripts?: ScriptReader
}

/**
 * Whether a command line is heavy, and what kind: any command it runs, also inside a loop, a condition or a group,
 * installs, tests the whole suite, builds, is one of the project's own heavy commands, or calls a script that does.
 */
export function heavyCommand(line: string, context: HeavyContext = {}): HeavyKind | null {
  const commands = shellCommands(line, context.cwd)
  const kinds = commands.map(verdict)
  const named = strongest(kinds.filter(isHeavy))
  if (named) return named
  if (runsOwn(commands, context.project ?? [])) return 'project'
  const { scripts } = context
  if (!scripts) return null
  return strongest(
    commands.map((command, index) => (kinds[index] === null ? insideKind(command, scripts, 1) : null)).filter(isHeavy),
  )
}

/** Programs that run the file they are given; on their own, or with code on the line, they say nothing lasting. */
const INTERPRETERS =
  /^(python[\d.]*|node|tsx|ts-node|deno|bun|ruby|perl|php|osascript|swift|Rscript|java|julia|lua|pwsh|powershell)$/i
/** Database clients: a query on the line is a new one each time, while a file of them is the same job again. */
const DATABASE_CLIENTS = /^(psql|mysql|mariadb|sqlite3|duckdb|mongosh)$/i
const LONGEST_FORM = 160
/** Arguments that name a run rather than a job: numbers, dates, ids, addresses, settings and free text. */
const CHANGES = /[\s$*=@]|:\/\/|^\W*\d[\d.,:_-]*\w?$|\d{4}|(?=[0-9a-f]*\d)[0-9a-f]{7,}|^.{41,}$/i

/** What stays the same each time a command is run, for remembering what it was measured to use. */
export interface CommandForm {
  form: string
  /** Its text alone already says it is heavy. */
  named: boolean
}

/**
 * A form for each command of a line that is worth remembering, such as `python3 tools/import.py nightly`: the program,
 * the script it runs as seen from the project's folder, and its subcommands. Of files it is given only the kind stays
 * (`convert *.png`), and options, values and code written on the line are left out, so the next run has the same form.
 */
export function commandForms(line: string, root?: string): CommandForm[] {
  const forms = new Map<string, CommandForm>()
  const base = root && pathFrom(undefined, root)
  for (const command of shellCommands(line, root)) {
    const kind = verdict(command)
    if (kind === 'light' || kind === 'app') continue
    const [first, ...rest] = plain(command.words)
    if (!first || !/^[\w./~@+:\\-]*[A-Za-z][\w./~@+:\\-]*$/.test(first)) continue
    const name = programName(first)
    if (EVERYDAY.has(name)) continue
    if (DATABASE_CLIENTS.test(name) && !command.input && !rest.some((word) => /^(-f|--file)/.test(word))) continue
    // The same script of two checkouts, or reached from two folders, is one script.
    const seenFromRoot = (word: string): string => {
      const path = pathFrom(command.cwd, word)
      return base && path?.startsWith(`${base}/`) ? path.slice(base.length + 1) : word
    }
    const isFile = (word: string) => /[\\/]|\.[A-Za-z]\w{0,9}$/.test(word)
    const interpreted = INTERPRETERS.test(name)
    const kept = [first.includes('/') ? seenFromRoot(first) : first]
    let script = !interpreted
    const kinds = new Set<string>()
    for (const [index, word] of rest.entries()) {
      if (word.startsWith('-') || !word) continue
      if (!script && isFile(word)) {
        kept.push(seenFromRoot(word))
        script = true
        continue
      }
      if (isFile(word)) {
        const ending = /\.([A-Za-z]\w{0,9})$/.exec(word)?.[1]
        if (ending) kinds.add(`*.${ending.toLowerCase()}`)
        // The word after an option may be its value.
      } else if (script && kept.length < 3 && !CHANGES.test(word) && !rest[index - 1]?.startsWith('-')) kept.push(word)
    }
    const read = /\.([A-Za-z]\w{0,9})$/.exec(command.input ?? '')?.[1]
    if (read) kinds.add(`*.${read.toLowerCase()}`)
    // `php artisan import` and `swift package …` name what they run without a file; code on the line does not.
    if (!script) {
      const word = rest[0]
      if (!word || word.startsWith('-') || CHANGES.test(word)) continue
      kept.push(word)
    }
    const form = [...kept, ...[...kinds].sort().slice(0, 2)].join(' ').slice(0, LONGEST_FORM)
    forms.set(form, { form, named: isHeavy(kind) })
  }
  return [...forms.values()]
}

/**
 * A command that keeps running until stopped and keeps a processor busy while it does: a dev server, a bundler or a
 * watcher. It holds no turn in the heavy-command line, but it holds room on the host until it is stopped.
 */
export function longRunningCommand(command: string): boolean {
  return shellCommands(command).some(({ words }) => watching(words))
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

function remoteCommand(command: ShellCommand): RemoteKind | null {
  const all = unwrapped(command.words)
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
  for (const part of shellCommands(command)) {
    const kind = remoteCommand(part)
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
  if (heavyCommand(command, { project })) return null
  let found: RemoteKind | null = null
  for (const part of shellCommands(command)) {
    const name = part.words[0]!
    const kind = remoteCommand(part)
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
