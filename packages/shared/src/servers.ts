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
  /** The agent, terminal or command that started it. */
  owner: Omit<ResourceItem, 'rssBytes'>
  /** Its owner has ended; the server outlived it and is easy to forget. */
  orphaned: boolean
  /** A build tool's daemon kept up between builds, such as `Gradle daemon`: never opened, and safe to stop at any time. */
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
