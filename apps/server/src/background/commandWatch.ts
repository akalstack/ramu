import { toolKind } from '@ramu/shared/chat/agentTools'
import { longRunningCommand, programsOf } from '@ramu/shared/heavyCommands'
import type { ProcessRoot } from '@ramu/shared/resources'
import type { AgentEvent } from '@ramu/shared/types'
import type { CommandQueue } from './commandQueue'
import type { AskedCommand, HeavyRecognition } from './heavyRecognition'
import type { ProcessReader, ProcessUse } from './processUse'

/** How often commands that run a while are measured. */
export const WATCH_EVERY_MS = 10_000
/** Work for this long makes a command heavy; time it spends on less counts back down. */
const HEAVY_AFTER_MS = 25_000
/** Below this a command stands still, such as one waiting for a lock, the network or a person. */
const IDLE_CPU = 5
const IDLE_DISK = 1024 ** 2
const REST_AFTER_MS = 60_000
/** One that holds much memory keeps its place longer, since the next would come on top of it. */
const REST_LARGE_AFTER_MS = 5 * 60_000
/** Processes looked through below one agent. */
const MOST_PROCESSES = 400

/** What a command uses over a while: percent of one core, bytes held, and bytes to and from disk each second. */
export interface Use {
  cpu: number
  bytes: number
  disk: number
}

/** How much this host has. */
export interface HostSize {
  cores: number
  totalBytes: number
}

const DISK_WORK = 40 * 1024 ** 2

/**
 * Whether this is hard work for a host of this size: 15% of its processor and at least most of one core, or a sixteenth
 * of its memory by a command that does something with it, or a disk kept busy. On a 10-core computer with 16 GB that is
 * one and a half cores or 1 GB. Holding memory or a connection while nothing happens is not work, however long it takes.
 */
export function worksHard(use: Use, host: HostSize): boolean {
  return (
    use.cpu >= Math.max(80, host.cores * 15) ||
    use.disk >= DISK_WORK ||
    (use.bytes >= host.totalBytes / 16 && (use.cpu >= 10 || use.disk >= 5 * IDLE_DISK))
  )
}

/**
 * Programs that hand their work to a server that runs apart from them, which is where its use shows: a container engine
 * and its virtual machine, a database, a model server or a build daemon.
 */
const SERVERS: readonly { client: RegExp; server: RegExp }[] = [
  {
    client: /^(docker|docker-compose|podman|nerdctl|container|kind|minikube)$/i,
    server: /docker|containerd|podman|orbstack|colima|lima|vmmem|qemu|krunkit|vfkit|VirtualMachine/i,
  },
  { client: /^(psql|pg_\w+|createdb|dropdb)$/i, server: /^postgres/i },
  { client: /^(mysql|mysqlimport|mysqldump|mariadb|mariadb-\w+)$/i, server: /^(mysqld|mariadbd)/i },
  { client: /^mongo\w*$/i, server: /^mongod/i },
  { client: /^ollama$/i, server: /ollama|llama-server/i },
  { client: /^lms$/i, server: /LM Studio|llama/i },
  { client: /^(gradlew?|mvnd)$/i, server: /^(java|mvnd)$/i },
  { client: /^(bazel|bazelisk)$/i, server: /^(bazel.*|java)$/i },
]

export interface CommandWatchHost {
  queue: CommandQueue
  recognition: HeavyRecognition
  size: HostSize
  processes: ProcessReader
  /** Agents and Ramu's background commands with the process each runs as. */
  roots(): ProcessRoot[]
  /** Ramu's own background commands that still run. */
  terminals(): { id: string; taskId: string; command: string }[]
  /** The checkout a thread's or session's commands run in; null once it is gone. */
  folderOf(taskId: string, sessionId?: string): string | null
  /** The thread a session belongs to. */
  taskOf(sessionId: string): string | null
  /** Processes Ramu itself suspended, which only look idle. */
  suspended(): ReadonlySet<number>
}

/** The command of a tool call as its event carries it: in the input's JSON, as the input itself, or in the summary. */
function commandOfCall(event: { summary: string; input?: string }): string {
  if (!event.input) return event.summary
  try {
    const { command } = JSON.parse(event.input) as { command?: unknown }
    if (typeof command === 'string') return command
    if (Array.isArray(command)) return command.map(String).join(' ')
    return event.summary
  } catch {
    return event.input
  }
}

interface Watched {
  taskId: string
  command: string
  description?: string
  /** The agent's call, or the background command, it runs as. */
  call: { sessionId: string; toolUseId: string } | { terminalId: string }
  since: number
  /** The call answered: what still runs of it is in the background. Null while it has not. */
  ended: { failed: boolean } | null
  /** The process it runs as, once found. */
  pid?: number
  /** Each of its processes as last read. */
  seen: Map<number, ProcessUse>
  at: number
  readings: number
  /** How long it has worked hard, less how long it has not. */
  workedMs: number
  /** The servers it hands work to, by their place in `SERVERS`. */
  servers: number[]
  heavy: boolean
  quietSince: number | null
  /** The place it was counted in after it turned out to be heavy. */
  place?: string
}

interface Spent {
  cpuMs: number
  disk: number
}

/**
 * What a group of processes used between two readings. A child that ended leaves its whole time with its parent where
 * the system says so, of which what was already counted is taken off. `begun` counts processes that were not there before
 * from their start.
 */
function spentBetween(
  before: ReadonlyMap<number, ProcessUse>,
  now: ReadonlyMap<number, ProcessUse>,
  begun: boolean,
): Spent {
  let own = 0
  let disk = 0
  let ended = 0
  for (const [pid, row] of now) {
    const last = before.get(pid)
    if (!last && !begun) continue
    own += Math.max(0, row.cpuMs - (last?.cpuMs ?? 0))
    disk += Math.max(0, (row.diskBytes ?? 0) - (last?.diskBytes ?? 0))
    ended += Math.max(0, row.endedMs - (last?.endedMs ?? 0))
  }
  for (const [pid, last] of before) if (!now.has(pid)) ended -= last.cpuMs + last.endedMs
  return { cpuMs: own + Math.max(0, ended), disk }
}

const serversOf = (programs: readonly string[]): number[] =>
  SERVERS.flatMap(({ client }, index) => (programs.some((name) => client.test(name)) ? [index] : []))

/** Letters and digits only, so quoting makes no difference between a call and the shell that runs it. */
const squeeze = (text: string) => text.replace(/\\\d{3}/g, ' ').replace(/[^A-Za-z0-9]+/g, '')

/** What a call's process is found by: the first line that says enough. */
function markOf(command: string): string {
  const line = command.split('\n').find((text) => squeeze(text).length >= 8)
  return squeeze(line ?? command).slice(0, 300)
}

/**
 * Measures what the commands agents run really use, whatever the provider or language and whether in a call or in the
 * background, which decides whether they are heavy. One that works hard for a while without a place in the line for
 * heavy commands is counted there from then on, so new starts see the room it takes, and is remembered for its project
 * so that the next run waits its turn; it is itself never held, paused or stopped for it. One that has a place but
 * stands still, as while it waits for a lock of the project's own, lends its place to the next until it works again.
 * That also keeps the two lines from waiting for each other: whoever holds the project's lock always gets to run.
 */
export class CommandWatch {
  private readonly watched = new Map<string, Watched>()
  /** The servers of `SERVERS` as last read. */
  private servers = new Map<number, Map<number, ProcessUse>>()
  private timer?: NodeJS.Timeout
  private checking = false

  constructor(
    private readonly host: CommandWatchHost,
    private readonly now: () => number = Date.now,
  ) {}

  start(): void {
    this.timer = setInterval(
      () => void this.check().catch((error: unknown) => console.error('Measuring commands:', error)),
      WATCH_EVERY_MS,
    )
    this.timer.unref?.()
  }

  stop(): void {
    clearInterval(this.timer)
  }

  private add(key: string, entry: Pick<Watched, 'taskId' | 'command' | 'description' | 'call'>): void {
    const now = this.now()
    this.watched.set(key, {
      ...entry,
      since: now,
      ended: null,
      seen: new Map(),
      at: now,
      readings: 0,
      workedMs: 0,
      servers: serversOf(programsOf(entry.command)),
      heavy: false,
      quietSince: null,
    })
  }

  /** Follows the calls of every provider by the events they all have in common. */
  heard(sessionId: string, event: AgentEvent): void {
    if (event.kind === 'tool-use' && toolKind(event) === 'execute') {
      const taskId = this.host.taskOf(sessionId)
      const { toolUseId, title } = event
      if (taskId)
        this.started({
          sessionId,
          toolUseId,
          taskId,
          command: commandOfCall(event),
          ...(title ? { description: title.slice(0, 120) } : {}),
        })
    } else if (event.kind === 'tool-result' && !event.running) this.ended(sessionId, event.toolUseId, event.isError)
    else if (event.kind === 'state' && ['idle', 'failed', 'stopped'].includes(event.state)) this.turnEnded(sessionId)
  }

  /** An agent's call started a command. */
  private started(call: {
    sessionId: string
    toolUseId: string
    taskId: string
    command: string
    description?: string
  }): void {
    const { sessionId, toolUseId, taskId, command, description } = call
    const key = `${sessionId} ${toolUseId}`
    const known = this.watched.get(key)
    // Some providers name the call first and send its command a moment later.
    if (known && known.pid === undefined && command.trim()) {
      known.command = command
      known.servers = serversOf(programsOf(command))
    }
    if (known || !command.trim()) return
    this.add(key, { taskId, command, call: { sessionId, toolUseId }, ...(description ? { description } : {}) })
  }

  /** The call answered. Its command may go on in the background, which the next reading tells. */
  private ended(sessionId: string, toolUseId: string, failed: boolean): void {
    const key = `${sessionId} ${toolUseId}`
    const entry = this.watched.get(key)
    if (!entry || entry.ended) return
    entry.ended = { failed }
    // Too short to have been measured, or to matter.
    if (entry.pid === undefined && this.now() - entry.since < WATCH_EVERY_MS) this.finish(key, entry)
  }

  /** The turn is over: calls that never answered were interrupted, and say nothing about their commands. */
  private turnEnded(sessionId: string): void {
    for (const entry of this.watched.values())
      if ('sessionId' in entry.call && entry.call.sessionId === sessionId) entry.ended ??= { failed: true }
  }

  /** Processes of commands that only got their place by measuring, which are not Ramu's to pause. */
  found(): Set<number> {
    return new Set([...this.watched.values()].flatMap(({ place, pid }) => (place && pid !== undefined ? [pid] : [])))
  }

  private asked(entry: Watched): AskedCommand | null {
    const root = this.host.folderOf(entry.taskId, 'sessionId' in entry.call ? entry.call.sessionId : undefined)
    return root ? { command: entry.command, taskId: entry.taskId, root } : null
  }

  private finish(key: string, entry: Watched): void {
    this.watched.delete(key)
    if (entry.place) this.host.queue.release(entry.place)
    const known = entry.readings > 0 || this.now() - entry.since < WATCH_EVERY_MS
    if (entry.heavy || entry.ended?.failed || !known) return
    const asked = this.asked(entry)
    if (asked) this.host.recognition.measured(asked, false)
  }

  async check(): Promise<void> {
    if (this.checking) return
    this.checking = true
    try {
      const terminals = new Map(this.host.terminals().map((terminal) => [`terminal ${terminal.id}`, terminal]))
      for (const [key, { id, taskId, command }] of terminals)
        if (!this.watched.has(key)) this.add(key, { taskId, command, call: { terminalId: id } })
      for (const [key, entry] of this.watched)
        if ('terminalId' in entry.call && !terminals.has(key)) this.finish(key, entry)
      const due = [...this.watched].filter(
        ([, entry]) => entry.pid !== undefined || entry.ended || this.now() - entry.since >= WATCH_EVERY_MS / 2,
      )
      if (!due.length) return
      const rows = await this.host.processes.all()
      const byPid = new Map(rows.map((row) => [row.pid, row]))
      const children = new Map<number, ProcessUse[]>()
      for (const row of rows) {
        const siblings = children.get(row.ppid)
        if (siblings) siblings.push(row)
        else children.set(row.ppid, [row])
      }
      const roots = this.host.roots()
      const rootPids = new Set(roots.map((root) => root.pid))
      /** A process and all below it, without what is counted as something of its own. */
      const below = (pid: number): ProcessUse[] => {
        const all = byPid.has(pid) ? [byPid.get(pid)!] : []
        for (let index = 0; index < all.length && all.length < MOST_PROCESSES; index += 1)
          for (const child of children.get(all[index]!.pid) ?? [])
            // Windows may give a process the id its child's parent once had.
            if (!rootPids.has(child.pid) && !all.includes(child)) all.push(child)
        return all
      }
      await this.locate(due, roots, below)
      const trees = new Map(due.map(([key, entry]) => [key, entry.pid === undefined ? [] : below(entry.pid)]))
      // A script may be what calls the client.
      for (const [key, entry] of due)
        entry.servers = [...new Set([...entry.servers, ...serversOf((trees.get(key) ?? []).map((row) => row.name))])]
      const ours = new Set(roots.flatMap((root) => below(root.pid)).map((row) => row.pid))
      const servers = new Map(
        [...new Set(due.flatMap(([, entry]) => entry.servers))].map((index) => {
          const own = rows.filter((row) => !ours.has(row.pid) && SERVERS[index]!.server.test(row.name))
          return [index, [...new Set(own.flatMap((row) => below(row.pid)))].slice(0, MOST_PROCESSES)]
        }),
      )
      const wanted = new Map([...trees.values(), ...servers.values()].flat().map((row) => [row.pid, row]))
      const detail = new Map((await this.host.processes.detail([...wanted.values()])).map((row) => [row.pid, row]))
      const full = (tree: readonly ProcessUse[]) => tree.map((row) => detail.get(row.pid) ?? row)
      const handed = this.serverUse(servers, full, due)
      const suspended = this.host.suspended()
      for (const [key, entry] of due) {
        // It may have ended while the processes were read.
        if (this.watched.get(key) !== entry) continue
        const tree = full(trees.get(key) ?? [])
        if (tree.length) this.measure(entry, tree, handed, suspended)
        else if (entry.ended) this.finish(key, entry)
      }
    } finally {
      this.checking = false
    }
  }

  /**
   * What each server used since the last reading, shared among the commands that hand it work. Its memory is its own,
   * whoever asks it.
   */
  private serverUse(
    servers: ReadonlyMap<number, readonly ProcessUse[]>,
    full: (tree: readonly ProcessUse[]) => ProcessUse[],
    due: readonly [string, Watched][],
  ): Map<number, Spent> {
    const spent = new Map<number, Spent>()
    const seen = new Map<number, Map<number, ProcessUse>>()
    for (const [index, tree] of servers) {
      const now = new Map(full(tree).map((row) => [row.pid, row]))
      const before = this.servers.get(index)
      seen.set(index, now)
      if (!before) continue
      const all = spentBetween(before, now, false)
      const users = due.filter(([, entry]) => entry.pid !== undefined && entry.servers.includes(index)).length
      spent.set(index, { cpuMs: all.cpuMs / Math.max(1, users), disk: all.disk / Math.max(1, users) })
    }
    this.servers = seen
    return spent
  }

  /** Finds the process of each command that has none yet. */
  private async locate(
    due: [string, Watched][],
    roots: readonly ProcessRoot[],
    below: (pid: number) => ProcessUse[],
  ): Promise<void> {
    const candidates = new Map<string, ProcessUse[]>()
    const lost = due.filter(([, entry]) => entry.pid === undefined)
    for (const [, entry] of lost) {
      const { call } = entry
      if ('terminalId' in call) {
        const root = roots.find((each) => each.item.id === call.terminalId)
        if (root) entry.pid = root.pid
      } else if (!candidates.has(call.sessionId))
        candidates.set(
          call.sessionId,
          roots
            .filter((root) => root.item.kind === 'agent' && root.item.id === call.sessionId)
            .flatMap((root) => below(root.pid).slice(1)),
        )
    }
    const rows = [...new Set([...candidates.values()].flat())]
    if (!rows.length) return
    const lines = new Map(
      [...(await this.host.processes.lines(rows).catch(() => new Map<number, string>()))].map(([pid, line]) => [
        pid,
        squeeze(line),
      ]),
    )
    const taken = new Set([...this.watched.values()].flatMap((entry) => (entry.pid === undefined ? [] : [entry.pid])))
    for (const [, entry] of lost) {
      if (!('sessionId' in entry.call)) continue
      const mark = markOf(entry.command)
      const free = (candidates.get(entry.call.sessionId) ?? []).filter((row) => !taken.has(row.pid))
      const has = (row: ProcessUse, test: (line: string) => boolean) => test(lines.get(row.pid) ?? '')
      const shell = mark ? free.find((row) => has(row, (line) => line.includes(mark))) : undefined
      // A shell may become its last command, which then has that command's own words.
      const found = shell ?? free.find((row) => has(row, (line) => line.length >= 6 && mark.includes(line)))
      if (!found) continue
      entry.pid = found.pid
      taken.add(found.pid)
    }
  }

  private measure(
    entry: Watched,
    tree: ProcessUse[],
    handed: ReadonlyMap<number, Spent>,
    suspended: ReadonlySet<number>,
  ): void {
    const now = this.now()
    // The first reading covers everything since the call began, which may have waited for its turn first.
    const passed = now - entry.at
    const before = entry.seen
    entry.seen = new Map(tree.map((row) => [row.pid, row]))
    entry.at = now
    entry.readings += 1
    if (passed <= 0 || tree.some((row) => suspended.has(row.pid))) {
      entry.quietSince = null
      return
    }
    const all = spentBetween(before, entry.seen, true)
    // Work it handed on before its first reading was not its own yet.
    if (before.size)
      for (const index of entry.servers) {
        all.cpuMs += handed.get(index)?.cpuMs ?? 0
        all.disk += handed.get(index)?.disk ?? 0
      }
    const use: Use = {
      cpu: (all.cpuMs * 100) / passed,
      disk: (all.disk * 1000) / passed,
      bytes: tree.reduce((sum, row) => sum + row.rssBytes, 0),
    }
    const { queue, recognition, size } = this.host
    const counted = Math.min(passed, 2 * WATCH_EVERY_MS)
    entry.workedMs = Math.max(0, entry.workedMs + (worksHard(use, size) ? counted : -counted))
    const { call } = entry
    const place = entry.place ?? queue.placeOf({ ...call, command: entry.command })
    // A development server or a watcher is counted as such, and never waits.
    if (entry.workedMs >= HEAVY_AFTER_MS && !entry.heavy && !longRunningCommand(entry.command)) {
      entry.heavy = true
      if (!place)
        entry.place = queue.countRunning({
          taskId: entry.taskId,
          sessionId: 'sessionId' in call ? call.sessionId : '',
          command: entry.command,
          ...('toolUseId' in call ? { toolUseId: call.toolUseId } : {}),
          ...(entry.description ? { description: entry.description } : {}),
        })
      const asked = this.asked(entry)
      if (asked) recognition.measured(asked, true)
    }
    if (use.cpu >= IDLE_CPU || use.disk >= IDLE_DISK) entry.quietSince = null
    else entry.quietSince ??= now
    if (place)
      queue.rest(
        place,
        entry.quietSince !== null &&
          now - entry.quietSince >= (use.bytes >= size.totalBytes / 32 ? REST_LARGE_AFTER_MS : REST_AFTER_MS),
      )
  }
}
