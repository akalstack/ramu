import { runApart as run } from '../runApart'
import { readFile } from 'node:fs/promises'
import type { ProcessRoot } from '@ramu/shared/resources'
import {
  attributeServers,
  buildDaemon,
  buildHelper,
  cpuSeconds,
  commandName,
  leftoverKind,
  ownerFromEnvironment,
  packageScript,
  pageTitle,
  programName,
  parseDockerMemory,
  parseListening,
  parseSs,
  processOwners,
  restartedMessage,
  serverUrl,
  threadContainers,
  type InspectedContainer,
  type ListeningSocket,
  type ThreadLeftover,
  type ThreadServer,
} from '@ramu/shared/servers'
import { heavyCommand } from '@ramu/shared/heavyCommands'
import { personApps } from './personApps'
import { readMemoryProcesses, readProcesses } from './resources'
import { stopProcess } from '../ramuDaemons'

/** A list in progress this long is answered with the last one. */
const LATE_MS = 1500
const FRESH_MS = 1500
const WEB_CACHE_MS = 15_000
const STOP_WAIT_MS = 3000
/** What a build's own process is called when its command line names no tool Ramu knows. */
const BUILD_TOOL = 'Build tool'
/** When a stopped server's port is looked at again: a program that watches another starts it anew within a moment. */
const RETAKEN_LOOKS_MS = [300, 700, 1000]

async function readListening(): Promise<ListeningSocket[]> {
  if (process.platform === 'win32') return []
  try {
    const { stdout } = await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn'], {
      timeout: 3000,
      maxBuffer: 8_000_000,
    })
    return parseListening(stdout)
  } catch (error) {
    // lsof exits 1 when nothing is listening; a missing lsof on Linux falls back to ss.
    const output = (error as { stdout?: string }).stdout
    if (output) return parseListening(output)
    if (process.platform !== 'linux') return []
    const { stdout } = await run('ss', ['-Hltnp'], { timeout: 3000, maxBuffer: 8_000_000 }).catch(() => ({
      stdout: '',
    }))
    return parseSs(stdout)
  }
}

/**
 * The owner a detached process's environment names, and the build daemon its command line is. Only the few listening
 * processes outside every tree are read.
 */
async function readDetached(pids: number[]): Promise<{ owners: Map<number, string>; daemons: Map<number, string> }> {
  const owners = new Map<number, string>()
  const daemons = new Map<number, string>()
  const learn = (pid: number, text: string) => {
    const owner = ownerFromEnvironment(text)
    if (owner) owners.set(pid, owner)
    const daemon = buildDaemon(text)
    if (daemon) daemons.set(pid, daemon)
  }
  if (!pids.length) return { owners, daemons }
  if (process.platform === 'linux') {
    await Promise.all(
      pids.map(async (pid) => {
        const [environment, command] = await Promise.all([
          readFile(`/proc/${pid}/environ`, 'utf8').catch(() => ''),
          readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => ''),
        ])
        learn(pid, `${command.replaceAll('\0', ' ')}\0${environment}`)
      }),
    )
    return { owners, daemons }
  }
  if (process.platform !== 'darwin') return { owners, daemons }
  for (const pid of pids) {
    const { stdout } = await run('/bin/ps', ['-Eww', '-o', 'command=', '-p', String(pid)], { timeout: 2000 }).catch(
      () => ({ stdout: '' }),
    )
    learn(pid, stdout)
  }
  return { owners, daemons }
}

/** What a listening process runs: its arguments, and its environment for the package script that started it. */
export interface ProcessCommand {
  argv: string[]
  environment: string
}

/** The command line and environment of each of these processes; one that cannot be read is left out. */
async function readCommands(pids: number[]): Promise<Map<number, ProcessCommand>> {
  const commands = new Map<number, ProcessCommand>()
  if (!pids.length) return commands
  if (process.platform === 'linux') {
    await Promise.all(
      pids.map(async (pid) => {
        const [argv, environment] = await Promise.all([
          readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => ''),
          readFile(`/proc/${pid}/environ`, 'utf8').catch(() => ''),
        ])
        if (argv) commands.set(pid, { argv: argv.split('\0').filter(Boolean), environment })
      }),
    )
    return commands
  }
  if (process.platform !== 'darwin') return commands
  const list = pids.join(',')
  // `ps` joins the arguments with spaces, so a path with a space in it splits; the name is only read, never run.
  const [plain, withEnvironment] = await Promise.all(
    [['-ww'], ['-Eww']].map((flags) =>
      run('/bin/ps', [...flags, '-o', 'pid=,command=', '-p', list], { timeout: 2000, maxBuffer: 8_000_000 })
        .then(({ stdout }) => stdout)
        .catch((error: { stdout?: string }) => error.stdout ?? ''),
    ),
  )
  const lines = (text: string) =>
    new Map(
      text.split('\n').flatMap((line) => {
        const match = /^\s*(\d+)\s+(.*)$/.exec(line)
        return match ? [[Number(match[1]), match[2]!] as const] : []
      }),
    )
  const environments = lines(withEnvironment!)
  for (const [pid, line] of lines(plain!))
    commands.set(pid, { argv: line.trim().split(/\s+/), environment: environments.get(pid)?.slice(line.length) ?? '' })
  return commands
}

/** A build daemon running anywhere on the host, and who started it. */
export interface RunningDaemon {
  pid: number
  daemon: string
  owner: string | null
}

/**
 * Every build daemon on the host, listening or not (Nx and Turborepo answer on local sockets), with the owner its
 * environment names. One `ps` of the whole table, read only when a thread's daemons are about to be stopped.
 */
async function readDaemons(): Promise<RunningDaemon[]> {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return []
  const darwin = process.platform === 'darwin'
  const { stdout } = await run('/bin/ps', darwin ? ['-axEww', '-o', 'pid=,command='] : ['-axww', '-o', 'pid=,args='], {
    timeout: 5000,
    maxBuffer: 64_000_000,
  }).catch(() => ({ stdout: '' }))
  const found: RunningDaemon[] = []
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line)
    // Each line carries a whole environment here; the few that name an owner are the only ones worth matching.
    if (darwin && match && !ownerFromEnvironment(match[2]!)) continue
    const daemon = match && buildDaemon(match[2]!)
    if (!match || !daemon) continue
    const pid = Number(match[1])
    const environment = darwin ? match[2]! : await readFile(`/proc/${pid}/environ`, 'utf8').catch(() => '')
    found.push({ pid, daemon, owner: ownerFromEnvironment(environment) })
  }
  return found
}

/** A process whose starter has exited (its parent is now init or launchd), with the owner its environment names. */
export interface LeftoverProcess {
  pid: number
  owner: string
  /** Its command line, with the environment after it where the platform prints both together. */
  command?: string
}

/**
 * Every orphaned process a thread's work started: its parent is gone and its environment still names an owner. A
 * service an end-to-end run or screenshot script started from a worktree, a `nohup` job, a watcher a crashed tool left:
 * nothing else stops them once their thread is finished. One `ps` of the whole table, read only then.
 */
async function readLeftovers(): Promise<LeftoverProcess[]> {
  const found: LeftoverProcess[] = []
  if (process.platform === 'linux') {
    const { readdir } = await import('node:fs/promises')
    for (const name of (await readdir('/proc').catch(() => [] as string[])).filter((entry) => /^\d+$/.test(entry))) {
      const stat = await readFile(`/proc/${name}/stat`, 'utf8').catch(() => '')
      if (/\)\s+\S+\s+(\d+)/.exec(stat)?.[1] !== '1') continue
      const owner = ownerFromEnvironment(await readFile(`/proc/${name}/environ`, 'utf8').catch(() => ''))
      if (!owner) continue
      const command = (await readFile(`/proc/${name}/cmdline`, 'utf8').catch(() => '')).replace(/\0/g, ' ').trim()
      found.push({ pid: Number(name), owner, command })
    }
    return found
  }
  if (process.platform !== 'darwin') return found
  const { stdout } = await run('/bin/ps', ['-axEww', '-o', 'pid=,ppid=,command='], {
    timeout: 5000,
    maxBuffer: 64_000_000,
  }).catch(() => ({ stdout: '' }))
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+1\s+(.*)$/.exec(line)
    const owner = match && ownerFromEnvironment(match[2]!)
    if (match && owner) found.push({ pid: Number(match[1]), owner, command: match[2]! })
  }
  return found
}

/**
 * Every running container as `docker inspect` describes it, or none where Docker is not installed or not running.
 * Only read while a thread has a worktree, and bounded in time, since a Docker that is starting can take long to answer.
 */
async function readContainers(): Promise<InspectedContainer[]> {
  const ids = await run('docker', ['ps', '-q', '--no-trunc'], { timeout: 3000 })
    .then(({ stdout }) => stdout.split('\n').filter((id) => /^[0-9a-f]{12,64}$/.test(id)))
    .catch(() => [] as string[])
  if (!ids.length) return []
  const { stdout } = await run('docker', ['inspect', ...ids.slice(0, 100)], {
    timeout: 5000,
    maxBuffer: 32_000_000,
  }).catch(() => ({ stdout: '[]' }))
  try {
    return JSON.parse(stdout) as InspectedContainer[]
  } catch {
    return []
  }
}

/** The memory each of these containers holds, in bytes; a container that cannot be read is left out. */
async function readContainerMemory(ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map()
  const { stdout } = await run('docker', ['stats', '--no-stream', '--format', '{{.ID}} {{.MemUsage}}', ...ids], {
    timeout: 5000,
  }).catch(() => ({ stdout: '' }))
  const short = parseDockerMemory(stdout)
  return new Map(
    ids.flatMap((id) => {
      const bytes = [...short].find(([key]) => id.startsWith(key))?.[1]
      return bytes === undefined ? [] : [[id, bytes] as const]
    }),
  )
}

async function stopContainer(id: string): Promise<void> {
  await run('docker', ['stop', '--time', '10', id], { timeout: 20_000 })
}

/** One process of the host's table: what started it, and the CPU seconds it has used. */
export interface ProcessTime {
  pid: number
  ppid: number
  cpu: number
}

async function readCpuTimes(): Promise<ProcessTime[]> {
  const { stdout } = await run('/bin/ps', ['-axo', 'pid=,ppid=,time='], {
    timeout: 5000,
    maxBuffer: 16_000_000,
  }).catch(() => ({ stdout: '' }))
  return stdout.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)/.exec(line)
    const cpu = match && cpuSeconds(match[3]!)
    return match && cpu !== null ? [{ pid: Number(match[1]), ppid: Number(match[2]), cpu }] : []
  })
}

/** CPU seconds between two looks that mean work, above what a process uses at rest. */
const WORKED_SECONDS = 0.2

/** Each of these processes that is there, with itself and everything it started, by process. */
function treesOf(pids: readonly number[], rows: readonly ProcessTime[]): Map<number, Map<number, number>> {
  const children = new Map<number, ProcessTime[]>()
  for (const row of rows) {
    const siblings = children.get(row.ppid)
    if (siblings) siblings.push(row)
    else children.set(row.ppid, [row])
  }
  const byPid = new Map(rows.map((row) => [row.pid, row]))
  return new Map(
    pids.flatMap((pid) => {
      const root = byPid.get(pid)
      if (!root) return []
      const tree = new Map<number, number>()
      for (const queue = [root]; queue.length;) {
        const row = queue.pop()!
        if (tree.has(row.pid)) continue
        tree.set(row.pid, row.cpu)
        queue.push(...(children.get(row.pid) ?? []))
      }
      return [[pid, tree] as const]
    }),
  )
}

/**
 * Whether anything under a daemon worked between two looks. A Gradle daemon uses no CPU while CMake, ninja and the
 * compilers under it do the build, and a compiler may come and go between two looks: one that did is work too.
 */
function treeWorked(before: ReadonlyMap<number, number>, now: ReadonlyMap<number, number>): boolean {
  let used = 0
  for (const [pid, cpu] of now) {
    const last = before.get(pid)
    if (last === undefined) return true
    used += Math.max(0, cpu - last)
  }
  return used > WORKED_SECONDS || [...before.keys()].some((pid) => !now.has(pid))
}

/** How long a daemon is watched before it is stopped: a build between two tasks still shows here. */
const SAMPLE_MS = 3000

/** Statuses that say "not for a browser": the listener wants a credential or another protocol, so a tab shows nothing. */
const NOT_A_PAGE = new Set([401, 403, 407, 426])

/**
 * Whether a browser would get something there. A dev server may answer 404 at its root, so most statuses count; a
 * listener that asks for a credential or a protocol upgrade (an agent's own service, a debugger port, an API behind a
 * token) is not a page, and its row offers Stop without pretending it opens.
 */
export async function answersHttp(server: Pick<ThreadServer, 'port' | 'host'>): Promise<boolean> {
  try {
    const response = await fetch(`${serverUrl(server).replace('localhost', '127.0.0.1')}/`, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(800),
    })
    return !NOT_A_PAGE.has(response.status)
  } catch {
    return false
  }
}

/** The `<title>` of the page a server answers with, read once from at most its first 64 KB; null for anything else. */
export async function readPageTitle(server: Pick<ThreadServer, 'port' | 'host'>): Promise<string | null> {
  try {
    const response = await fetch(`${serverUrl(server).replace('localhost', '127.0.0.1')}/`, {
      headers: { accept: 'text/html' },
      signal: AbortSignal.timeout(1000),
    })
    if (!response.ok || !/html/i.test(response.headers.get('content-type') ?? '') || !response.body) {
      await response.body?.cancel()
      return null
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let html = ''
    while (html.length < 65_536 && !/<\/title>/i.test(html)) {
      const { done, value } = await reader.read()
      if (done) break
      html += decoder.decode(value, { stream: true })
    }
    await reader.cancel()
    return pageTitle(html)
  } catch {
    return null
  }
}

export interface ServerSources {
  listening: typeof readListening
  processes: typeof readProcesses
  /** The same table with the memory each process really holds, where showing memory is the point. */
  memoryProcesses?: typeof readProcesses
  detached: typeof readDetached
  answersHttp: typeof answersHttp
  /** Absent in tests that do not name servers: a row is then named from its owner and process. */
  commands?: typeof readCommands
  pageTitle?: typeof readPageTitle
  daemons: typeof readDaemons
  cpuTimes: typeof readCpuTimes
  leftovers: typeof readLeftovers
  /** Which processes are the person's own installed apps, whoever opened them; absent in tests about other things. */
  personApps?: typeof personApps
  containers?: typeof readContainers
  containerMemory?: typeof readContainerMemory
  stopContainer?: typeof stopContainer
  sampleMs: number
}

/**
 * `read` for callers who may ask at the same moment. Whoever asks while one runs waits for the next, which all of them
 * share, so what they get was always read after they asked, and any number of them costs two reads.
 */
export function sharedRead<T>(read: () => Promise<T>): () => Promise<T> {
  let running: Promise<unknown> | null = null
  let next: Promise<T> | null = null
  const begin = () => {
    const reading = read()
    const ended = () => {
      running = null
    }
    running = reading.then(ended, ended)
    return reading
  }
  return () => {
    if (next) return next
    if (!running) return begin()
    return (next = running.then(() => {
      next = null
      return begin()
    }))
  }
}

/**
 * The servers threads started, read on demand: `lsof` runs only while someone is looking. Owners that ended are kept
 * for the session, so a server that outlived its terminal still shows under the thread that started it.
 */
export class ServerService {
  private cached: { at: number; value: ThreadServer[] } | null = null
  // Each lists every process on the host with its environment. Finishing twenty threads at once asked for forty such
  // lists together, and starting that many processes held up everything else the service does.
  private readonly scanDaemons = sharedRead(async () => this.withoutPersonApps(await this.sources.daemons()))
  private readonly scanLeftovers = sharedRead(async () => this.withoutPersonApps(await this.sources.leftovers()))
  private reading: Promise<ThreadServer[]> | null = null
  private readonly web = new Map<string, { at: number; web: boolean }>()
  /** Each server's name by process and port: a program's arguments never change, so it is worked out once. */
  private readonly names = new Map<string, string>()
  /** The build tool each server's process belongs to, or null, worked out with its name. */
  private readonly helpers = new Map<string, string | null>()
  /** Page titles, kept once found; a server still starting is asked again later. */
  private readonly titles = new Map<string, { at: number; title: string | null }>()
  private readonly ended = new Map<string, ProcessRoot>()

  constructor(
    private readonly roots: () => ProcessRoot[],
    private readonly sources: ServerSources = {
      listening: readListening,
      processes: readProcesses,
      memoryProcesses: readMemoryProcesses,
      detached: readDetached,
      answersHttp,
      commands: readCommands,
      pageTitle: readPageTitle,
      daemons: readDaemons,
      cpuTimes: readCpuTimes,
      leftovers: readLeftovers,
      personApps,
      containers: readContainers,
      containerMemory: readContainerMemory,
      stopContainer,
      sampleMs: SAMPLE_MS,
    } as ServerSources,
  ) {}

  /**
   * The thread of a session or terminal that named itself in a process's environment, from the host's own records:
   * what this service remembers is lost when it restarts, and a leftover outlives that.
   */
  taskOf?: (owner: string) => string | null

  /**
   * Leaves out the person's own apps. An app an agent's command opened carries the thread's name in its environment,
   * and stopping it with the thread would take down the person's Docker or editor. Every list goes through here, so
   * nothing below can stop what it does not show.
   */
  private async withoutPersonApps<T extends { pid: number }>(entries: T[]): Promise<T[]> {
    if (!entries.length || !this.sources.personApps) return entries
    const roots = new Set([process.pid, ...this.roots().map((root) => root.pid)])
    const theirs = await this.sources.personApps([...new Set(entries.map((entry) => entry.pid))], roots)
    return entries.filter((entry) => !theirs.has(entry.pid))
  }

  private threadOf(owner: string): string | null {
    return this.ended.get(owner)?.taskId ?? this.taskOf?.(owner) ?? null
  }

  /**
   * Everything a thread's work left running after its starter exited, apart from the servers `list` already shows:
   * for Resources, with Stop. A leftover whose thread is gone is still listed, under no thread.
   */
  async leftovers(): Promise<ThreadLeftover[]> {
    this.remember(this.roots())
    const agents = new Set(
      this.roots()
        .filter((root) => root.item.kind === 'agent')
        .map((root) => root.pid),
    )
    const listening = new Set((await this.list()).map((server) => server.pid))
    const found = (await this.scanLeftovers()).filter(
      (entry) => entry.pid !== process.pid && !agents.has(entry.pid) && !listening.has(entry.pid),
    )
    // Each leftover with everything it started: an emulator or a browser is many processes.
    const table = this.sources.memoryProcesses ?? this.sources.processes
    const rows = found.length ? await table().catch(() => []) : []
    const owners = processOwners(
      rows,
      found.map((entry) => ({
        pid: entry.pid,
        taskId: '',
        item: { kind: 'command', id: String(entry.pid), name: '' },
      })),
    )
    const bytes = new Map<number, number>()
    for (const row of rows) {
      const owner = owners.get(row.pid)
      if (owner) bytes.set(owner.pid, (bytes.get(owner.pid) ?? 0) + row.rssBytes)
    }
    const processes: ThreadLeftover[] = found.map((entry) => ({
      pid: entry.pid,
      taskId: this.threadOf(entry.owner),
      ...leftoverKind(entry.command ?? ''),
      ...(bytes.has(entry.pid) ? { rssBytes: bytes.get(entry.pid)! } : {}),
    }))
    return [...processes, ...(await this.containers())]
  }

  /** The worktrees of the host's threads, for telling which containers a thread started. */
  worktrees?: () => { taskId: string; path: string }[]

  /** Containers started from a thread's worktree, with the memory each holds. */
  private async containers(): Promise<ThreadLeftover[]> {
    const worktrees = this.worktrees?.() ?? []
    if (!worktrees.length || !this.sources.containers) return []
    const found = threadContainers(await this.sources.containers().catch(() => []), worktrees)
    if (!found.length) return []
    const memory = (await this.sources.containerMemory?.(found.map((entry) => entry.id)).catch(() => null)) ?? new Map()
    return found.map((entry) => ({
      pid: 0,
      taskId: entry.taskId,
      name: 'Container',
      ...(entry.name ? { detail: entry.name } : {}),
      app: false,
      container: entry.id,
      ...(memory.has(entry.id) ? { rssBytes: memory.get(entry.id)! } : {}),
    }))
  }

  /** Stops a container a thread started; refused for one that is not attributed to a thread right now. */
  async stopContainer(id: string, taskId?: string): Promise<void> {
    const found = (await this.containers()).find(
      (entry) => entry.container === id && (taskId === undefined || entry.taskId === taskId),
    )
    if (!found || !this.sources.stopContainer)
      throw new Error('That container has already stopped, or it is not one a thread started.')
    await this.sources.stopContainer(id)
  }

  /** Stops one leftover the panel listed; never a process that is not one right now. */
  async stopLeftover(pid: number, container?: string): Promise<void> {
    if (container) return this.stopContainer(container)
    if (pid <= 0 || !(await this.leftovers()).some((entry) => entry.pid === pid))
      throw new Error('That process has already stopped, or it is not one a thread left running.')
    await terminate(pid)
    this.cached = null
  }

  /**
   * Closes the desktop apps and browsers a thread's work left open, as when its turn ends or it is stopped: a built
   * app or a browser from a screenshot run holds most of a gigabyte and nothing else closes it. Dev servers and other
   * jobs stay, since the person may be using them; `release` ends those when the thread is done.
   */
  async closeApps(taskId: string): Promise<number> {
    const apps = (await this.leftovers()).filter((entry) => entry.taskId === taskId && entry.app)
    for (const entry of apps) await terminate(entry.pid)
    if (apps.length) this.cached = null
    return apps.length
  }

  /** CPU each daemon had used when it was last looked at, so work done between two looks is seen. */
  private readonly cpuSeen = new Map<number, number>()

  private remember(roots: ProcessRoot[]) {
    for (const root of roots) {
      this.ended.delete(root.item.id)
      this.ended.set(root.item.id, root)
    }
    // Owners are kept for servers that outlive them, the most recent few hundred.
    for (const id of [...this.ended.keys()].slice(0, Math.max(0, this.ended.size - 500))) this.ended.delete(id)
  }

  /** Whether a command of this thread still runs, in its agent's background or in Ramu's own. */
  commandRuns?: (taskId: string) => boolean

  /**
   * Stops the build daemons a thread's work started, listening or not. Unless `force` (the thread is done), only idle
   * ones, and none while a command of the thread runs, which may be the build they work for. A daemon is in the middle
   * of a build when it or anything it started used CPU during a short look now, when it did itself since it was last
   * looked at, or when it is part of such a daemon's own processes, and is left for the next look. `busy` says how many
   * were left.
   */
  async stopDaemons(taskId: string, { force = false } = {}): Promise<{ stopped: number; busy: number }> {
    this.remember(this.roots())
    const owners = new Set(
      [...this.ended.values()].filter((root) => root.taskId === taskId).map((root) => root.item.id),
    )
    const found = (await this.scanDaemons()).filter((entry) => entry.owner && owners.has(entry.owner))
    if (!found.length) return { stopped: 0, busy: 0 }
    let idle = found
    if (!force) {
      if (this.commandRuns?.(taskId)) return { stopped: 0, busy: found.length }
      const pids = found.map((entry) => entry.pid)
      const before = treesOf(pids, await this.sources.cpuTimes())
      await new Promise((resolve) => setTimeout(resolve, this.sources.sampleMs))
      const now = treesOf(pids, await this.sources.cpuTimes())
      // One that is gone, or that could not be read twice, is not stopped on a guess.
      const read = found.filter((entry) => before.has(entry.pid) && now.has(entry.pid))
      const working = new Set<number>()
      for (const { pid } of read) {
        const tree = now.get(pid)!
        const cpu = tree.get(pid)!
        const last = this.cpuSeen.get(pid)
        this.cpuSeen.set(pid, cpu)
        // Gradle's workers are daemons of their own, and a build fails with the one it is waiting for.
        if (treeWorked(before.get(pid)!, tree) || (last !== undefined && cpu - last > 2))
          for (const member of tree.keys()) working.add(member)
      }
      // The command may have started while this watched.
      if (this.commandRuns?.(taskId)) return { stopped: 0, busy: found.length }
      idle = read.filter((entry) => !working.has(entry.pid))
    }
    for (const entry of idle) {
      await terminate(entry.pid)
      this.cpuSeen.delete(entry.pid)
    }
    this.cached = null
    return { stopped: idle.length, busy: found.length - idle.length }
  }

  async list(taskId?: string): Promise<ThreadServer[]> {
    const last = this.cached
    let all: ThreadServer[]
    if (last && Date.now() - last.at < FRESH_MS) all = last.value
    else {
      const reading = (this.reading ??= this.read().finally(() => {
        this.reading = null
      }))
      // Listing ports and processes takes seconds on a busy host. A window drawing its list gets the last one rather
      // than wait; stopping and releasing clear it first, so they always act on a new one.
      all = last
        ? await Promise.race([
            reading.catch(() => last.value),
            new Promise<ThreadServer[]>((resolve) => setTimeout(() => resolve(last.value), LATE_MS).unref()),
          ])
        : await reading
    }
    return taskId ? all.filter((server) => server.taskId === taskId) : all
  }

  /**
   * Stops one server a thread started: SIGTERM, then SIGKILL if it is still there after a moment. Only a process this
   * thread owns and that is listening on that port right now; never Ramu itself or an agent. When another process has
   * the port right after, this throws: a row that came back without a word reads as a Stop that does nothing.
   */
  async stop(taskId: string, pid: number, port: number): Promise<void> {
    this.cached = null
    const server = (await this.list(taskId)).find((entry) => entry.pid === pid && entry.port === port)
    if (!server || pid === process.pid || this.roots().some((root) => root.pid === pid && root.item.kind === 'agent'))
      throw new Error('That server has already stopped, or it is not one this thread started.')
    const onPort = async () =>
      (await this.sources.listening()).filter((socket) => socket.port === port).map((socket) => socket.pid)
    // Several processes may share a port; only one that was not there before took it again.
    const before = new Set(await onPort())
    await terminate(pid)
    this.cached = null
    for (const wait of RETAKEN_LOOKS_MS) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      if ((await onPort()).some((other) => !before.has(other))) throw new Error(restartedMessage(port))
    }
  }

  /**
   * Gives back everything the thread's work left running, as when it is marked done or archived: every server it
   * started, its build daemons whether busy or not, and any process it started whose starter has exited.
   */
  async release(taskId: string): Promise<number> {
    this.cached = null
    // A daemon listens on several ports; each process is stopped once.
    const pids = [...new Set((await this.list(taskId)).map((server) => server.pid))]
    for (const pid of pids) if (pid !== process.pid) await terminate(pid)
    const { stopped } = await this.stopDaemons(taskId, { force: true })
    const owners = new Set(
      [...this.ended.values()].filter((root) => root.taskId === taskId).map((root) => root.item.id),
    )
    const agents = new Set(
      this.roots()
        .filter((root) => root.item.kind === 'agent')
        .map((root) => root.pid),
    )
    const leftovers = (await this.scanLeftovers()).filter(
      (entry) =>
        (owners.has(entry.owner) || this.threadOf(entry.owner) === taskId) &&
        entry.pid !== process.pid &&
        !agents.has(entry.pid) &&
        !pids.includes(entry.pid),
    )
    for (const entry of leftovers) await terminate(entry.pid)
    // The thread is done, so the containers it started from its worktree go with it.
    const containers = (await this.containers().catch(() => [])).filter((entry) => entry.taskId === taskId)
    for (const entry of containers)
      await this.sources
        .stopContainer?.(entry.container!)
        .catch((error: unknown) => console.error('Stopping a container a finished thread started:', error))
    this.cached = null
    return pids.length + stopped + leftovers.length + containers.length
  }

  private async read(): Promise<ThreadServer[]> {
    const roots = this.roots()
    this.remember(roots)
    const [sockets, rows] = await Promise.all([this.sources.listening(), this.sources.processes()])
    const owners = processOwners(rows, roots)
    const detached = [...new Set(sockets.map((socket) => socket.pid).filter((pid) => !owners.has(pid)))]
    const { owners: environment, daemons } = await this.sources.detached(detached)
    const found = await this.withoutPersonApps(
      attributeServers(sockets, owners, roots, environment, this.ended, daemons),
    )
    const now = Date.now()
    const keyOf = (server: { pid: number; port: number }) => `${server.pid}:${server.port}`
    const present = new Set(found.map(keyOf))
    for (const cache of [this.names, this.helpers, this.titles, this.web])
      for (const key of cache.keys()) if (!present.has(key)) cache.delete(key)
    const unnamed = found.filter((server) => !server.daemon && !this.names.has(keyOf(server)))
    const read = unnamed.length && this.sources.commands
    // A build's own processes sit under the command that runs it, so what a server runs under is read with it.
    const parents = new Map(rows.map((row) => [row.pid, row.ppid]))
    const rootPids = new Set(roots.map((root) => root.pid))
    const lines = new Map(unnamed.map((server) => [server.pid, lineage(server.pid, parents, rootPids)]))
    const commands = read
      ? await read([...new Set([...lines.values()].flat())]).catch(() => new Map<number, ProcessCommand>())
      : new Map<number, ProcessCommand>()
    for (const server of unnamed) {
      const command = commands.get(server.pid)
      this.helpers.set(keyOf(server), buildHelper(lines.get(server.pid)!.map((pid) => commands.get(pid)?.argv ?? [])))
      const name =
        (command && (packageScript(command.environment, process.env) ?? programName(command.argv))) ||
        (server.owner.kind === 'command' ? commandName(server.owner.name) : null) ||
        server.process
      this.names.set(keyOf(server), name)
    }
    const value = await Promise.all(
      found.map(async (server): Promise<ThreadServer> => {
        const key = keyOf(server)
        // A build daemon is never a page; it is not asked.
        const daemon = server.daemon ?? this.helpers.get(key)
        if (daemon) return { ...server, daemon, web: false }
        let known = this.web.get(key)
        if (!known || now - known.at > WEB_CACHE_MS) {
          known = { at: now, web: await this.sources.answersHttp(server) }
          this.web.set(key, known)
        }
        // A port only a build's own tools use. A dev server that a build command also starts answers as a page.
        if (!known.web && server.owner.kind === 'command' && heavyCommand(server.owner.name) === 'build')
          return { ...server, web: false, daemon: BUILD_TOOL }
        let title = this.titles.get(key)
        if (
          known.web &&
          this.sources.pageTitle &&
          (!title || (title.title === null && now - title.at > WEB_CACHE_MS))
        ) {
          title = { at: now, title: await this.sources.pageTitle(server) }
          this.titles.set(key, title)
        }
        const name = title?.title ?? this.names.get(key)
        return { ...server, web: known.web, ...(name ? { name } : {}) }
      }),
    )
    this.cached = { at: Date.now(), value }
    return value
  }
}

/** A process and those it runs under, nearest first, up to the agent, terminal or command that owns it. */
function lineage(pid: number, parents: ReadonlyMap<number, number>, roots: ReadonlySet<number>): number[] {
  const line = [pid]
  for (let above = parents.get(pid); above && above > 1 && line.length < 16; above = parents.get(above)) {
    // An agent's own arguments can hold a whole prompt, which names tools it does not run.
    if (roots.has(above) || line.includes(above)) break
    line.push(above)
  }
  return line
}

/** SIGTERM, then SIGKILL if it is still there after a moment. */
const terminate = (pid: number) => stopProcess(pid, STOP_WAIT_MS)
