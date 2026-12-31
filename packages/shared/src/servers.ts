// Servers a thread's work is listening on. Pure parsing and ownership, so the service stays a thin reader and tests need
// no `lsof`.
import type { ProcessRoot, ProcessRow, ResourceItem } from './resources'

/** The environment variable every agent and terminal Ramu starts carries, naming the item that started it. */
export const OWNER_ENV = 'RAMU_OWNER'

export interface ListeningSocket {
  pid: number
  port: number
  /** The address to reach it on: an IPv6-only listener is not on 127.0.0.1. */
  host: '127.0.0.1' | '::1'
  /** The executable's short name, such as `node` or `adb`. */
  process: string
}

export interface ThreadServer {
  taskId: string
  port: number
  pid: number
  host: ListeningSocket['host']
  process: string
  /** Whether it answered HTTP, so it can be opened as a page. */
  web: boolean
  /**
   * What it is, for its row: its page's title, the package script that started it ("web · dev"), or its program
   * ("node shot.mjs"). Absent from hosts before names were sent; `serverName` falls back then.
   */
  name?: string
  /** The agent, terminal or command that started it. */
  owner: Omit<ResourceItem, 'rssBytes'>
  /** Its owner has ended; the server outlived it and is easy to forget. */
  orphaned: boolean
  /**
   * A build tool's own process, such as `Gradle daemon` or `Kotlin daemon`: part of the build that started it, so it is
   * never opened nor listed as a server.
   */
  daemon?: string
}

/**
 * Build tools that leave a daemon listening between builds, by what their command line names. Matched on the command
 * and environment `ps -Eww` prints, so each pattern is a class or binary no environment variable carries.
 */
const BUILD_DAEMONS: readonly [RegExp, string][] = [
  [/org\.gradle\.launcher\.daemon\.bootstrap\.GradleDaemon/, 'Gradle daemon'],
  [/worker\.org\.gradle\.process\.internal\.worker\.GradleWorkerMain/, 'Gradle worker'],
  [/org\.jetbrains\.kotlin\.daemon\.KotlinCompileDaemon/, 'Kotlin daemon'],
  [/org\.mvndaemon\.mvnd\.daemon\.DaemonMain/, 'Maven daemon'],
  [/(^|[\s.])bloop\.(BloopServer|Bloop|Server)(\s|$)/, 'Bloop server'],
  [/A-server\.jar|--server_jvm_out/, 'Bazel server'],
  [/(^|\/)buck2d(\s|$)/, 'Buck2 daemon'],
  [/(^|\/)sccache(\s|$)/, 'sccache'],
  // Node tools that stay up between runs to answer the next one faster.
  [/nx\/src\/daemon\/server\/start\.js/, 'Nx daemon'],
  [/(^|\/)turbo(\s.*)?\sdaemon(\s|$)/, 'Turborepo daemon'],
  [/(^|\/)(eslint_d|prettierd|prettier_d_slim)(\s|\/|$)/, 'Lint daemon'],
  [/(^|\/)gopls(\s.*)?\s(serve|-listen)/, 'gopls daemon'],
]

/** The build daemon a process is, from its command line, or null for anything else. */
export function buildDaemon(command: string): string | null {
  return BUILD_DAEMONS.find(([pattern]) => pattern.test(command))?.[1] ?? null
}

/**
 * The build tool a listening process belongs to, or null: its own command line names one, or that of a process it runs
 * under, such as a compiler a Gradle daemon started. `commands` are the arguments of the processes between it and the
 * agent or command that owns it, nearest first. A shell's line quotes other commands, so it says nothing about itself.
 */
export function buildHelper(commands: readonly (readonly string[])[]): string | null {
  for (const argv of commands) {
    if (!argv.length || SHELLS.has(basename(argv[0]!).replace(/^-/, ''))) continue
    const tool = buildDaemon(argv.join(' '))
    if (tool) return tool
  }
  return null
}

/**
 * Listening TCP sockets from `lsof -nP -iTCP -sTCP:LISTEN -F pcn`: a `p` line starts a process, `c` names it, and each `n`
 * is one address. The same port on IPv4 and IPv6 is one server.
 */
export function parseListening(text: string): ListeningSocket[] {
  const sockets = new Map<string, ListeningSocket>()
  let pid = 0
  let process = ''
  for (const line of text.split('\n')) {
    const field = line[0]
    const value = line.slice(1).trim()
    if (field === 'p') {
      pid = Number(value)
      process = ''
    } else if (field === 'c') process = value
    else if (field === 'n' && pid > 0) {
      const match = /^(\*|\[[^\]]*\]|[^:]+):(\d+)$/.exec(value)
      if (!match) continue
      const port = Number(match[2])
      if (!port) continue
      const address = match[1]!
      const ipv6 = address.startsWith('[')
      // A listener bound only to another interface is not reachable as localhost.
      if (!['*', '0.0.0.0', '127.0.0.1', 'localhost'].includes(address) && !address.startsWith('[::')) continue
      const key = `${pid}:${port}`
      const known = sockets.get(key)
      // Prefer IPv4 when both are open; it is what most dev servers expect.
      if (!known || (known.host === '::1' && !ipv6))
        sockets.set(key, { pid, port, process, host: ipv6 && address !== '[::]' ? '::1' : '127.0.0.1' })
    }
  }
  return [...sockets.values()]
}

/**
 * A process a thread's work started that outlived whatever started it: an app or browser a screenshot script left
 * open, a `nohup` job. `taskId` is null once its thread's session is gone. `app` marks a desktop app or a browser,
 * which Ramu closes when the thread's turn ends; anything else stays until the thread is done, or the person stops it.
 */
export interface ThreadLeftover {
  /** 0 for a container, which has no process on the host; `container` names it then. */
  pid: number
  taskId: string | null
  /** What it is, never its command line. */
  name: string
  app: boolean
  /** The memory it holds with everything it started, as measured; absent when it could not be read. */
  rssBytes?: number
  /** A Docker container started from the thread's worktree: its id. */
  container?: string
  /** What the container itself is called (its compose service or its name), shown after `name`; never translated. */
  detail?: string
}

/** A container as `docker inspect` describes it: only the parts that say where it was started from. */
export interface InspectedContainer {
  Id: string
  Name?: string
  Config?: { Labels?: Record<string, string> | null } | null
  Mounts?: { Type?: string; Source?: string }[] | null
}

const inside = (path: string, root: string) => {
  const base = root.endsWith('/') ? root : `${root}/`
  return path === root || path.startsWith(base)
}

/**
 * The containers a thread started, from `docker inspect`: a compose project whose folder is inside the thread's own
 * worktree, or a container with a folder of that worktree mounted into it. Only worktrees count, never a project's own
 * checkout, which the person may run containers from themselves; a container matching none stays unattributed and is
 * never touched.
 */
export function threadContainers(
  containers: readonly InspectedContainer[],
  worktrees: readonly { taskId: string; path: string }[],
): { id: string; name: string; taskId: string }[] {
  const found: { id: string; name: string; taskId: string }[] = []
  for (const container of containers) {
    const folder = container.Config?.Labels?.['com.docker.compose.project.working_dir']
    const mounts = (container.Mounts ?? []).filter((mount) => mount.Type === 'bind' && mount.Source)
    const owner = worktrees.find(
      (tree) => (folder && inside(folder, tree.path)) || mounts.some((mount) => inside(mount.Source!, tree.path)),
    )
    if (!owner) continue
    const service = container.Config?.Labels?.['com.docker.compose.service']
    const name = (service ?? container.Name ?? '').replace(/^\//, '').slice(0, 60)
    found.push({ id: container.Id.slice(0, 64), name, taskId: owner.taskId })
  }
  return found
}

/** `docker stats --no-stream --format '{{.ID}} {{.MemUsage}}'`: each container's memory in bytes. */
export function parseDockerMemory(text: string): Map<string, number> {
  const units: Record<string, number> = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, kB: 1e3, MB: 1e6, GB: 1e9 }
  const memory = new Map<string, number>()
  for (const line of text.split('\n')) {
    const match = /^(\w+)\s+([\d.]+)\s*(B|KiB|MiB|GiB|kB|MB|GB)\b/.exec(line.trim())
    if (match) memory.set(match[1]!, Number(match[2]) * units[match[3]!]!)
  }
  return memory
}

/** Leftovers that are not apps but are worth naming: each holds gigabytes, or watches every file of a worktree. */
const LEFTOVER_NAMED: readonly [RegExp, string][] = [
  [/qemu-system-|\/emulator\/emulator(?=[\s\0]|$)|(^|\/)emulator\s+-avd/, 'Android emulator'],
  [/(^|\/)watchman(?=[\s\0]|$)/, 'Watchman'],
]

const LEFTOVER_APPS: readonly [RegExp, string][] = [
  [/\/out\/main\/daemon\.js(?=[\s\0]|$)/, 'Ramu app service'],
  [/Electron\.app\/|\/electron(?=[\s\0]|$)|\/electron\/dist\//i, 'Electron app'],
  [
    /Chromium|Google Chrome|chrome-headless-shell|headless_shell|\/chrome(?=[\s\0]|$)|msedge|firefox|WebKit/i,
    'Browser',
  ],
  [/playwright|puppeteer/i, 'Browser test'],
]

/**
 * What a leftover process is, from its command line as `ps` prints it (the environment may follow): a desktop app or
 * a browser by what it runs, anything else by its program's name.
 */
export function leftoverKind(command: string): Pick<ThreadLeftover, 'name' | 'app'> {
  // The environment follows the command; a variable naming a browser's path must not make a shell a browser.
  const line = command.split(/\s[A-Za-z_][A-Za-z0-9_]*=/)[0] ?? command
  for (const [pattern, name] of LEFTOVER_NAMED) if (pattern.test(line)) return { name, app: false }
  for (const [pattern, name] of LEFTOVER_APPS) if (pattern.test(line)) return { name, app: true }
  const program = (line.trim().split(/[\s\0]/)[0] ?? '').split('/').at(-1) ?? ''
  return { name: /^[\w.+-]{1,40}$/.test(program) ? program : 'process', app: false }
}

/** `RAMU_OWNER` from one process's environment as `ps -Eww` prints it after the command, or from `/proc/<pid>/environ`. */
export function ownerFromEnvironment(text: string): string | null {
  return new RegExp(`(?:^|[\\s\\0])${OWNER_ENV}=([\\w:-]+)`).exec(text)?.[1] ?? null
}

/**
 * Which root owns each process: roots claim their descendants, nested roots first, so a command an agent started keeps
 * its own owner. Shared with Resources so a process is never counted under two owners.
 */
export function processOwners(rows: ProcessRow[], roots: ProcessRoot[]): Map<number, ProcessRoot> {
  const children = new Map<number, ProcessRow[]>()
  const byPid = new Map(rows.map((row) => [row.pid, row]))
  for (const row of rows) children.set(row.ppid, [...(children.get(row.ppid) ?? []), row])
  const depth = (pid: number) => {
    let level = 0
    for (let row = byPid.get(pid); row && level < 64; row = byPid.get(row.ppid)) level++
    return level
  }
  const owners = new Map<number, ProcessRoot>()
  for (const root of [...roots].sort((a, b) => depth(b.pid) - depth(a.pid))) {
    const stack = byPid.has(root.pid) ? [byPid.get(root.pid)!] : []
    while (stack.length) {
      const row = stack.pop()!
      if (owners.has(row.pid)) continue
      owners.set(row.pid, root)
      stack.push(...(children.get(row.pid) ?? []))
    }
  }
  return owners
}

/**
 * Gives each listening socket to the thread whose work started it. A process still under its owner is found through the
 * process tree; one that detached (`nohup`, `&`, a daemon) is found by the owner its environment names. An agent's own
 * process is left out: its internal ports are not servers the person started.
 */
export function attributeServers(
  sockets: ListeningSocket[],
  owners: ReadonlyMap<number, ProcessRoot>,
  roots: ProcessRoot[],
  environmentOwners: ReadonlyMap<number, string>,
  ended: ReadonlyMap<string, ProcessRoot> = new Map(),
  daemons: ReadonlyMap<number, string> = new Map(),
): Omit<ThreadServer, 'web'>[] {
  const rootPids = new Set(roots.map((root) => root.pid))
  const byItem = new Map([...ended, ...roots.map((root) => [root.item.id, root] as const)])
  const servers: Omit<ThreadServer, 'web'>[] = []
  for (const socket of sockets) {
    if (rootPids.has(socket.pid) && owners.get(socket.pid)?.item.kind === 'agent') continue
    const tree = owners.get(socket.pid)
    const named = environmentOwners.get(socket.pid)
    const owner = tree ?? (named ? byItem.get(named) : undefined)
    if (!owner) continue
    servers.push({
      port: socket.port,
      pid: socket.pid,
      host: socket.host,
      process: socket.process,
      taskId: owner.taskId,
      owner: owner.item,
      orphaned: !tree && !roots.some((root) => root.item.id === owner.item.id),
      ...(daemons.has(socket.pid) ? { daemon: daemons.get(socket.pid) } : {}),
    })
  }
  return servers.sort((a, b) => a.port - b.port)
}

/** The address a person types for it; IPv6-only servers need brackets. */
export const serverUrl = (server: Pick<ThreadServer, 'port' | 'host'>) =>
  server.host === '::1' ? `http://[::1]:${server.port}` : `http://localhost:${server.port}`

const RESTARTED = 'Ramu stopped it, but another program started it again on port {0}. Quit that program to stop it.'

/** What a host answers when a server it stopped is back at once, started by something else. */
export const restartedMessage = (port: number) => RESTARTED.replace('{0}', String(port))

/** That answer as a text to translate, or null for any other. */
export function parseRestarted(message: string): { text: string; values: { 0: string } } | null {
  const port = /started it again on port (\d+)\. Quit that program/.exec(message)?.[1]
  return port ? { text: RESTARTED, values: { 0: port } } : null
}

/** Linux without `lsof`: `ss -Hltnp` lines such as `LISTEN 0 511 *:5173 *:* users:(("node",pid=12,fd=21))`. */
export function parseSs(text: string): ListeningSocket[] {
  const lines: string[] = []
  for (const line of text.split('\n')) {
    const local = line.trim().split(/\s+/)[3]
    for (const user of line.matchAll(/\("([^"]+)",pid=(\d+)/g))
      if (local) lines.push(`p${user[2]}`, `c${user[1]}`, `n${local.replace(/%[^:\]]+/, '')}`)
  }
  return parseListening(lines.join('\n'))
}

/** Seconds of CPU from `ps -o time=`: `[[dd-]hh:]mm:ss[.ss]` as macOS and Linux print it. */
export function cpuSeconds(text: string): number | null {
  const match = /^\s*(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:[.,]\d+)?)\s*$/.exec(text)
  if (!match) return null
  const [, days, hours, minutes, seconds] = match
  return (
    Number(days ?? 0) * 86_400 + Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds!.replace(',', '.'))
  )
}

/** Words that only set up the command after them: a shell builtin, a wrapper, or a package runner. */
const WRAPPERS = new Set([
  'env',
  'nohup',
  'exec',
  'command',
  'time',
  'nice',
  'caffeinate',
  'sudo',
  'npx',
  'bunx',
  'pnpx',
])
/** A wrapper's options that take the next word as their value. */
const WRAPPER_VALUES: Record<string, string[]> = {
  env: ['-u', '-C', '-P'],
  nice: ['-n'],
  sudo: ['-u', '-g'],
  npx: ['-p'],
}
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish'])
/** Commands that never serve: a chain's step before the one that does. */
const SETUP = new Set([
  'cd',
  'export',
  'source',
  '.',
  'set',
  'unset',
  'sleep',
  'echo',
  'true',
  'mkdir',
  'rm',
  'cp',
  'mv',
])
const INTERPRETERS = new Set(['node', 'bun', 'deno', 'python', 'ruby', 'php', 'tsx', 'ts-node', 'perl'])
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun'])
/** Interpreter options that take the next word as their value, so it is not taken for the script. */
const VALUE_OPTIONS = new Set(['-r', '--require', '--import', '--loader', '-e', '--eval', '-c', '-W', '-X'])
/** A package's bin file named for what it is rather than for the package, such as `dist/cli.js`. */
const GENERIC_BINS = new Set(['cli', 'index', 'bin', 'main', 'start', 'run'])

const basename = (path: string) => path.split('/').at(-1) ?? path
const plainWord = (word: string | undefined): word is string =>
  !!word && /^[a-z][\w:.-]*$/i.test(word) && !word.includes('/')

/**
 * Shell words split into the commands a line chains with `&&`, `||` and `;`, each the first command of its pipe. Quotes
 * group words; nothing is expanded, since this only reads what a command line names.
 */
function shellCommands(line: string): string[][] {
  const commands: string[][] = [[]]
  let word = ''
  let quote = ''
  let piped = false
  let started = false
  // The word after `>` or `<` is where output goes, not an argument.
  let redirected = false
  const end = () => {
    if (started && !piped && !redirected) commands.at(-1)!.push(word)
    if (started) redirected = false
    word = ''
    started = false
  }
  for (let index = 0; index < line.length; index++) {
    const char = line[index]!
    if (quote) {
      if (char === quote) quote = ''
      else word += char
    } else if (char === '"' || char === "'") {
      quote = char
      started = true
    } else if (/\s/.test(char)) end()
    else if (char === '>' || char === '<') {
      // `2>&1`: the descriptor before it and the one after are not words.
      if (/^\d*$/.test(word)) started = false
      end()
      while (line[index + 1] === '>' || line[index + 1] === '&') index++
      const descriptor = /^[\d-]+/.exec(line.slice(index + 1))?.[0]
      if (descriptor && line[index] === '&') index += descriptor.length
      else redirected = true
    } else if (char === ';' || char === '&' || char === '|') {
      end()
      const pair = line[index + 1] === char
      if (pair) index++
      // A single `|` pipes into a command that only reads the output; `&&`, `||`, `;` and `&` start another.
      if (char === '|' && !pair) piped = true
      else {
        piped = false
        commands.push([])
      }
    } else {
      word += char
      started = true
    }
  }
  end()
  return commands.filter((words) => words.length)
}

/**
 * What a program's command line runs, as a person would say it: the program and its main argument, past wrappers such
 * as `env`, `VAR=…`, `timeout`, `nohup`, `sh -c` and `npx`. "node shot.mjs", "vite", "next dev",
 * "python -m http.server". Null when nothing is left to name.
 */
export function programName(argv: readonly string[]): string | null {
  const words = [...argv]
  for (let guard = 0; words.length && guard < 16; guard++) {
    const program = basename(words[0]!)
    if (/^[A-Za-z_]\w*=/.test(words[0]!)) words.shift()
    else if (WRAPPERS.has(program)) {
      words.shift()
      while (words[0]?.startsWith('-') || /^[A-Za-z_]\w*=/.test(words[0] ?? '')) {
        const option = words.shift()!
        if (WRAPPER_VALUES[program]?.includes(option)) words.shift()
      }
    } else if (program === 'timeout') {
      words.shift()
      while (words[0]?.startsWith('-')) words.shift()
      words.shift()
    } else if (SHELLS.has(program) && words.slice(1).some((word) => /^-\w*c\w*$/.test(word))) {
      const at = words.findIndex((word, index) => index > 0 && /^-\w*c\w*$/.test(word))
      return commandName(words[at + 1] ?? '')
    } else if (PACKAGE_MANAGERS.has(program) && ['exec', 'dlx', 'x'].includes(words[1] ?? '')) {
      words.splice(0, 2)
      while (words[0]?.startsWith('-')) words.shift()
    } else break
  }
  if (!words.length) return null
  // python3.12 is python, node22 is node.
  const program = basename(words[0]!).replace(/^(python|node|ruby|php|perl)[\d.]+$/, '$1')
  if (!/^[\w.+-]{1,40}$/.test(program)) return null
  if (INTERPRETERS.has(program)) {
    let index = 1
    if (['deno', 'bun'].includes(program) && words[index] === 'run') index++
    while (index < words.length && words[index]!.startsWith('-')) {
      const option = words[index]!
      if (program === 'python' && option === '-m' && words[index + 1]) return `python -m ${words[index + 1]}`
      index += VALUE_OPTIONS.has(option) ? 2 : 1
    }
    const script = words[index]
    if (!script) return program
    const bin = packageBin(script)
    if (bin) return plainWord(words[index + 1]) ? `${bin} ${words[index + 1]}` : bin
    // A package manager's own entry point runs a script by name.
    const name = basename(script)
    return /^\w[\w.-]*$/.test(name) ? `${program} ${name}` : program
  }
  const bin = packageBin(words[0]!) ?? program
  if (PACKAGE_MANAGERS.has(bin) && words[1] === 'run' && plainWord(words[2])) return `${bin} run ${words[2]}`
  return plainWord(words[1]) ? `${bin} ${words[1]}` : bin
}

/** The command a package's bin file is, such as `vite` for `node_modules/vite/bin/vite.js`; null for any other file. */
function packageBin(path: string): string | null {
  const at = path.lastIndexOf('node_modules/')
  if (at < 0) return null
  const parts = path.slice(at + 'node_modules/'.length).split('/')
  if (parts[0] === '.bin') return parts[1] || null
  const pkg = parts[0]?.startsWith('@') ? parts[1] : parts[0]
  const file = (parts.at(-1) ?? '').replace(/\.[cm]?[jt]s$/, '')
  if (pkg === 'npm' || pkg === 'pnpm' || pkg === 'yarn') return null
  return file && !GENERIC_BINS.has(file) && /^[\w.-]+$/.test(file) ? file : (pkg ?? null)
}

/** What a shell line runs, past the setup before it: `cd app && PORT=3000 npx vite` is "vite". */
export function commandName(line: string): string | null {
  const commands = shellCommands(line)
  const serving = commands.filter((words) => !SETUP.has(basename(words[0]!))).at(-1)
  return serving ? programName(serving) : null
}

/**
 * The package script that started a process, such as "web · dev", from the `npm_package_name` and
 * `npm_lifecycle_event` npm, pnpm and yarn set for it; its environment as `ps -E` or `/proc/<pid>/environ` give it.
 * `own` is Ramu's own environment: a Ramu started from a package script passes that script's variables to everything.
 */
export function packageScript(environment: string, own: Record<string, string | undefined> = {}): string | null {
  const read = (key: string) => new RegExp(`(?:^|[\\s\\0])${key}=([^\\s\\0]+)`).exec(environment)?.[1]
  const name = read('npm_package_name')
  const script = read('npm_lifecycle_event')
  if (!name || !script) return null
  if (
    name === own.npm_package_name &&
    script === own.npm_lifecycle_event &&
    read('npm_package_json') === own.npm_package_json
  )
    return null
  return `${name.replace(/^@[^/]+\//, '')} · ${script}`
}

/** A page's `<title>`, as a short line; null when it has none. */
export function pageTitle(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  if (!match) return null
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
  const text = match[1]!
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (whole, code: string) =>
      code.startsWith('#x')
        ? String.fromCodePoint(parseInt(code.slice(2), 16))
        : code.startsWith('#') && code !== '#39'
          ? String.fromCodePoint(Number(code.slice(1)))
          : (entities[code.toLowerCase()] ?? whole),
    )
    .replace(/\s+/g, ' ')
    .trim()
  return text ? text.slice(0, 80) : null
}

/**
 * The row's name: what the host named it (its page title, its package script or its program), else what its owner's
 * command line runs, else the process. A host from before names were sent still gets a readable row.
 */
export function serverName(server: Pick<ThreadServer, 'name' | 'owner' | 'process'>): string {
  return (
    server.name || (server.owner.kind === 'command' ? commandName(server.owner.name) : null) || server.process || ''
  )
}
