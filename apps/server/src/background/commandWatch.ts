import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { toolKind } from '@ramu/shared/chat/agentTools'
import { longRunningCommand } from '@ramu/shared/heavyCommands'
import type { ProcessRoot } from '@ramu/shared/resources'
import type { AgentEvent } from '@ramu/shared/types'
import type { CommandQueue } from './commandQueue'
import type { AskedCommand, HeavyRecognition } from './heavyRecognition'

/** How often commands that run a while are measured. */
export const WATCH_EVERY_MS = 10_000
/** This many busy readings, about half a minute of work, make a command heavy. */
const BUSY_READINGS = 3
/** Percent of one core: more than one and a half cores' work, or on a host with two cores all of one. */
const busyCpu = (cores: number) => Math.min(150, cores * 50)
/** Memory that makes a command heavy, unless it stands still: one that only waits is no reason to hold others. */
const BUSY_BYTES = 1024 ** 3
const WORKING_CPU = 10
/** Below this a command stands still, such as one waiting for the project's own lock. */
const IDLE_CPU = 5
const REST_AFTER_MS = 60_000
/** One that holds much memory keeps its place longer, since the next would come on top of it. */
const REST_LARGE_AFTER_MS = 5 * 60_000
const LARGE_BYTES = 512 * 1024 ** 2
/** Processes looked through below one agent. */
const MOST_PROCESSES = 400

const run = promisify(execFile)

export interface WatchedProcess {
  pid: number
  ppid: number
  rssBytes: number
  /** Processor time it used since it started. */
  cpuMs: number
}

/** `ps`'s time column: `3:07.42` on macOS, `1-02:03:07` on Linux. */
function cpuTime(text: string): number {
  const [clock, days] = text.split('-').reverse()
  const seconds = clock!.split(':').reduce((sum, part) => sum * 60 + Number(part.replace(',', '.')), 0)
  return (seconds + Number(days ?? 0) * 86_400) * 1000
}

export function parseWatched(text: string): WatchedProcess[] {
  return text.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d:.,-]+)\s*$/.exec(line)
    if (!match) return []
    const cpuMs = cpuTime(match[4]!)
    return Number.isFinite(cpuMs)
      ? [{ pid: Number(match[1]), ppid: Number(match[2]), rssBytes: Number(match[3]) * 1024, cpuMs }]
      : []
  })
}

export async function readWatched(): Promise<WatchedProcess[]> {
  const { stdout } = await run('/bin/ps', ['-axo', 'pid=,ppid=,rss=,time='], { timeout: 3000, maxBuffer: 8_000_000 })
  return parseWatched(String(stdout))
}

/** The full command line of each process, which is compared with the agent's calls and never kept. */
export async function readCommandLines(pids: readonly number[]): Promise<Map<number, string>> {
  const { stdout } = await run('/bin/ps', ['-ww', '-o', 'pid=,args=', '-p', pids.join(',')], {
    timeout: 3000,
    maxBuffer: 32_000_000,
  })
  const lines = new Map<number, string>()
  let last: number | null = null
  for (const line of String(stdout).split('\n')) {
    const match = /^\s*(\d+)\s(.*)$/.exec(line)
    const pid = match ? Number(match[1]) : null
    if (pid !== null && pids.includes(pid) && !lines.has(pid)) lines.set((last = pid), match![2]!)
    // A command of several lines may be printed as such.
    else if (last !== null) lines.set(last, `${lines.get(last)}\n${line}`)
  }
  return lines
}

export interface CommandWatchHost {
  queue: CommandQueue
  recognition: HeavyRecognition
  cores: number
  processes(): Promise<WatchedProcess[]>
  commandLines(pids: readonly number[]): Promise<Map<number, string>>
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
  cpuMs: Map<number, number>
  at: number
  readings: number
  busy: number
  heavy: boolean
  quietSince: number | null
  /** The place it was counted in after it turned out to be heavy. */
  place?: string
}

/** Letters and digits only, so quoting makes no difference between a call and the shell that runs it. */
const squeeze = (text: string) => text.replace(/\\\d{3}/g, ' ').replace(/[^A-Za-z0-9]+/g, '')

/** What a call's process is found by: the first line that says enough. */
function markOf(command: string): string {
  const line = command.split('\n').find((text) => squeeze(text).length >= 8)
  return squeeze(line ?? command).slice(0, 300)
}

/**
 * Measures the commands agents run, whatever the provider and whether in a call or in the background, for what their
 * text did not say. One that works hard for a while without a place in the line for heavy commands is counted there
 * from then on, so new starts see the room it takes, and is remembered for its project so that the next run waits its
 * turn; it is itself never held, paused or stopped for it. One that has a place but stands still, as while it waits for
 * a lock of the project's own, lends its place to the next until it works again. That also keeps the two lines from
 * waiting for each other: whoever holds the project's lock always gets to run.
 */
export class CommandWatch {
  private readonly watched = new Map<string, Watched>()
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
      cpuMs: new Map(),
      at: now,
      readings: 0,
      busy: 0,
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
    if (known && known.pid === undefined && command.trim()) known.command = command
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
      const rows = await this.host.processes()
      const byPid = new Map(rows.map((row) => [row.pid, row]))
      const children = new Map<number, WatchedProcess[]>()
      for (const row of rows) {
        const siblings = children.get(row.ppid)
        if (siblings) siblings.push(row)
        else children.set(row.ppid, [row])
      }
      const roots = this.host.roots()
      const rootPids = new Set(roots.map((root) => root.pid))
      /** A process and all below it, without what is counted as something of its own. */
      const below = (pid: number): WatchedProcess[] => {
        const all = byPid.has(pid) ? [byPid.get(pid)!] : []
        for (let index = 0; index < all.length && all.length < MOST_PROCESSES; index += 1)
          for (const child of children.get(all[index]!.pid) ?? []) if (!rootPids.has(child.pid)) all.push(child)
        return all
      }
      await this.locate(due, roots, below)
      const suspended = this.host.suspended()
      for (const [key, entry] of due) {
        // It may have ended while the processes were read.
        if (this.watched.get(key) !== entry) continue
        const tree = entry.pid === undefined ? [] : below(entry.pid)
        if (tree.length) this.measure(entry, tree, suspended)
        else if (entry.ended) this.finish(key, entry)
      }
    } finally {
      this.checking = false
    }
  }

  /** Finds the process of each command that has none yet. */
  private async locate(
    due: [string, Watched][],
    roots: readonly ProcessRoot[],
    below: (pid: number) => WatchedProcess[],
  ): Promise<void> {
    const candidates = new Map<string, WatchedProcess[]>()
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
    const pids = [...new Set([...candidates.values()].flat().map((row) => row.pid))]
    if (!pids.length) return
    const lines = new Map(
      [...(await this.host.commandLines(pids).catch(() => new Map<number, string>()))].map(([pid, line]) => [
        pid,
        squeeze(line),
      ]),
    )
    const taken = new Set([...this.watched.values()].flatMap((entry) => (entry.pid === undefined ? [] : [entry.pid])))
    for (const [, entry] of lost) {
      if (!('sessionId' in entry.call)) continue
      const mark = markOf(entry.command)
      const free = (candidates.get(entry.call.sessionId) ?? []).filter((row) => !taken.has(row.pid))
      const has = (row: WatchedProcess, test: (line: string) => boolean) => test(lines.get(row.pid) ?? '')
      const shell = mark ? free.find((row) => has(row, (line) => line.includes(mark))) : undefined
      // A shell may become its last command, which then has that command's own words.
      const found = shell ?? free.find((row) => has(row, (line) => line.length >= 6 && mark.includes(line)))
      if (!found) continue
      entry.pid = found.pid
      taken.add(found.pid)
    }
  }

  private measure(entry: Watched, tree: WatchedProcess[], suspended: ReadonlySet<number>): void {
    const now = this.now()
    const passed = now - entry.at
    const before = entry.cpuMs
    const first = entry.readings === 0
    entry.cpuMs = new Map(tree.map((row) => [row.pid, row.cpuMs]))
    entry.at = now
    entry.readings += 1
    if (passed <= 0 || tree.some((row) => suspended.has(row.pid))) {
      entry.quietSince = null
      return
    }
    const used = tree.reduce((sum, row) => sum + Math.max(0, row.cpuMs - (before.get(row.pid) ?? 0)), 0)
    // The first reading covers everything since the call began.
    const cpu = (used * 100) / (first ? Math.max(passed, now - entry.since) : passed)
    const bytes = tree.reduce((sum, row) => sum + row.rssBytes, 0)
    const { queue, recognition } = this.host
    const working = cpu >= busyCpu(this.host.cores) || (bytes >= BUSY_BYTES && cpu >= WORKING_CPU)
    entry.busy = working ? entry.busy + 1 : Math.max(0, entry.busy - 1)
    const { call } = entry
    const place = entry.place ?? queue.placeOf({ ...call, command: entry.command })
    // A development server or a watcher is counted as such, and never waits.
    if (entry.busy >= BUSY_READINGS && !entry.heavy && !longRunningCommand(entry.command)) {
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
    if (cpu >= IDLE_CPU) entry.quietSince = null
    else entry.quietSince ??= now
    if (place)
      queue.rest(
        place,
        entry.quietSince !== null &&
          now - entry.quietSince >= (bytes >= LARGE_BYTES ? REST_LARGE_AFTER_MS : REST_AFTER_MS),
      )
  }
}
