import type { ProcessRoot, ProcessRow } from '@ramu/shared/resources'
import { redactSecrets } from '@ramu/shared/secrets'
import type { PausedCommands } from '@ramu/shared/types'

/**
 * Whose work a command is, lowest first: nobody asked for it just now (a routine, a goal's continuation), an agent
 * started its thread for the person, or the person started the turn themselves or has the thread on screen. Only the
 * first two are ever paused.
 */
export type WorkPriority = 'unattended' | 'delegated' | 'person'

/** A heavy command or app launch at work in a thread, with the processes it runs as, parents before children. */
export interface PausableWork {
  /** The command's own process: the shell an agent ran it in, or the background command's terminal. */
  pid: number
  taskId: string
  priority: WorkPriority
  /** Every process of the command, its own first. */
  pids: number[]
  /** The memory its processes hold. */
  rssBytes: number
}

export interface PausedWork {
  pid: number
  taskId: string
  pids: number[]
  since: number
}

/** How much of a command the thread's row carries. */
const NAME_LENGTH = 300

/** Memory has to stay short this long before anything is paused: holding starts and stopping idle agents come first. */
export const PAUSE_AFTER_MS = 2 * 60_000
/** One command is paused at a time, this far apart, so each pause is given time to show whether it was enough. */
export const PAUSE_SPACING_MS = 60_000
/** Memory has to be free again this long before anything resumes, so a pause that helped does not undo itself. */
export const RESUME_AFTER_MS = 2 * 60_000
/** Paused commands resume one at a time, this far apart: resuming them together is what used the memory up. */
export const RESUME_SPACING_MS = 60_000
/**
 * A command resumes after this long whatever the host's state, and is not paused again: a paused build holds its place
 * in the line for heavy commands, and the call that runs it has a time limit of its own.
 */
export const LONGEST_PAUSE_MS = 5 * 60_000

const RANK: Record<WorkPriority, number> = { unattended: 0, delegated: 1, person: 2 }

export interface PauseInput {
  now: number
  /** Whether memory is short enough to put the whole computer at risk. */
  short: boolean
  /** Since when it has been short without a break, or free without a break. */
  since: number
  work: readonly PausableWork[]
  paused: readonly PausedWork[]
  /** Commands that resumed at their longest pause or on the person's word: they are left alone from then on. */
  exempt: ReadonlySet<number>
  lastPausedAt: number
  lastResumedAt: number
}

/**
 * What to do at this check: pause one more command, resume one, or nothing. While memory is short the least important
 * work goes first, and among equals the one that holds the most. Once it is free, the most important resumes first, and
 * the one paused longest among equals.
 */
export function decidePause(input: PauseInput): { pause?: PausableWork; resume: number[] } {
  const { now, paused } = input
  // A pause that reached its limit ends first, whatever the host's state.
  const overdue = paused.filter((entry) => now - entry.since >= LONGEST_PAUSE_MS).map((entry) => entry.pid)
  // A command that ended while paused has nothing left to resume.
  const alive = new Set(input.work.map((work) => work.pid))
  const gone = paused.filter((entry) => !alive.has(entry.pid)).map((entry) => entry.pid)
  const resume = [...new Set([...overdue, ...gone])]
  if (input.short) {
    if (now - input.since < PAUSE_AFTER_MS || now - input.lastPausedAt < PAUSE_SPACING_MS) return { resume }
    const stopped = new Set(paused.map((entry) => entry.pid))
    const [next] = input.work
      .filter((work) => work.priority !== 'person' && !stopped.has(work.pid) && !input.exempt.has(work.pid))
      .sort((a, b) => RANK[a.priority] - RANK[b.priority] || b.rssBytes - a.rssBytes)
    return next ? { pause: next, resume } : { resume }
  }
  if (resume.length || now - input.since < RESUME_AFTER_MS || now - input.lastResumedAt < RESUME_SPACING_MS)
    return { resume }
  const priority = new Map(input.work.map((work) => [work.pid, RANK[work.priority]]))
  const [next] = [...paused].sort(
    (a, b) => (priority.get(b.pid) ?? 0) - (priority.get(a.pid) ?? 0) || a.since - b.since,
  )
  return { resume: next ? [next.pid] : [] }
}

/** Programs an agent runs a command in; anything else under an agent is its own (its tools' servers, its helpers). */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'ksh'])

/**
 * The commands at work in each thread, as the processes to pause: under an agent, each shell it started with everything
 * below it, never the agent or the servers its tools run in; and each of Ramu's background commands. `program` names a
 * process's executable. A shell with nothing below it is a command about to end, and is left out.
 */
export function commandTrees(
  rows: readonly ProcessRow[],
  roots: readonly ProcessRoot[],
  program: (pid: number) => string | undefined,
): Omit<PausableWork, 'priority'>[] {
  const children = new Map<number, ProcessRow[]>()
  for (const row of rows) children.set(row.ppid, [...(children.get(row.ppid) ?? []), row])
  const rootPids = new Set(roots.map((root) => root.pid))
  const tree = (top: ProcessRow): ProcessRow[] => {
    const all = [top]
    // A nested root (a background command inside an agent's tree) is its own entry.
    for (let index = 0; index < all.length; index++)
      for (const child of children.get(all[index]!.pid) ?? []) if (!rootPids.has(child.pid)) all.push(child)
    return all
  }
  const found: Omit<PausableWork, 'priority'>[] = []
  const add = (taskId: string, top: ProcessRow) => {
    const all = tree(top)
    if (all.length < 2) return
    found.push({
      pid: top.pid,
      taskId,
      pids: all.map((row) => row.pid),
      rssBytes: all.reduce((sum, row) => sum + row.rssBytes, 0),
    })
  }
  const byPid = new Map(rows.map((row) => [row.pid, row]))
  for (const root of roots) {
    if (root.item.kind === 'agent') {
      for (const child of children.get(root.pid) ?? [])
        if (!rootPids.has(child.pid) && SHELLS.has((program(child.pid) ?? '').split('/').at(-1)!.replace(/^-/, '')))
          add(root.taskId, child)
    } else if (root.item.kind === 'command') {
      const top = byPid.get(root.pid)
      if (top) add(root.taskId, top)
    }
  }
  return found
}

export interface PauserSources {
  /** Whether memory is short enough to put the whole computer at risk; see `Resources.memoryCritical`. */
  short(): boolean
  /** The commands at work now in threads that hold a place in the line for heavy commands or app launches. */
  work(): Promise<PausableWork[]>
  /** Stops or continues one process; false when it is gone. */
  signal(pid: number, signal: 'SIGSTOP' | 'SIGCONT'): boolean
  /** The commands a thread has at work that may be paused, as its agent wrote them. */
  commands?(taskId: string): string[]
  /** Told when a thread's commands are paused or resumed, so its row and Resources follow. */
  changed(): void
}

/**
 * The last step when a host stays short of memory although new starts wait, heavy commands wait and idle agents were
 * stopped, since running out can freeze the whole computer: the builds, test runs and launched apps of the least
 * important threads are suspended, one at a time, and continue where they were once memory is free. A busy processor
 * never suspends anything: the system shares it, so work only gets slower, while a suspended build keeps its memory.
 * Nothing is ended, and an agent's own process is never touched, so a turn in progress keeps streaming; only the
 * command it waits on stands still. The decisions are `decidePause`'s.
 */
export class PressurePauser {
  private paused: PausedWork[] = []
  private readonly exempt = new Set<number>()
  private short: boolean | null = null
  private since = 0
  private lastPausedAt = -Infinity
  private lastResumedAt = -Infinity

  constructor(
    private readonly sources: PauserSources,
    private readonly now: () => number = Date.now,
  ) {}

  /** Called after each resource check. */
  async check(): Promise<void> {
    const now = this.now()
    const short = this.sources.short()
    if (short !== this.short) {
      this.short = short
      this.since = now
    }
    // The process table is read only while there is something to decide.
    if (!short && !this.paused.length) return
    const work = await this.sources.work()
    const decision = decidePause({
      now,
      short,
      since: this.since,
      work,
      paused: this.paused,
      exempt: this.exempt,
      lastPausedAt: this.lastPausedAt,
      lastResumedAt: this.lastResumedAt,
    })
    const before = this.paused.length
    for (const pid of decision.resume) {
      const entry = this.paused.find((candidate) => candidate.pid === pid)
      // One that reached its longest pause is left alone from now on.
      if (entry && now - entry.since >= LONGEST_PAUSE_MS) this.exempt.add(pid)
      this.resume(pid)
    }
    if (decision.resume.length) this.lastResumedAt = now
    if (decision.pause) {
      // Parents first, so a build cannot start another process while its children are being stopped.
      const stopped = decision.pause.pids.filter((pid) => this.sources.signal(pid, 'SIGSTOP'))
      if (stopped.length) {
        this.paused.push({
          pid: decision.pause.pid,
          taskId: decision.pause.taskId,
          pids: stopped,
          since: now,
        })
        this.lastPausedAt = now
      }
    }
    if (this.paused.length !== before || decision.pause) this.sources.changed()
    // Processes that exited are forgotten, so the list of those left alone stays small.
    const alive = new Set(work.map((entry) => entry.pid))
    for (const pid of this.exempt) if (!alive.has(pid)) this.exempt.delete(pid)
  }

  private resume(pid: number): void {
    const entry = this.paused.find((candidate) => candidate.pid === pid)
    if (!entry) return
    this.paused = this.paused.filter((candidate) => candidate !== entry)
    // Children first, so each is running again before its parent asks for it.
    for (const child of [...entry.pids].reverse()) this.sources.signal(child, 'SIGCONT')
  }

  /** **Resume now**: the person lets a thread's paused commands continue, and they are not paused again. */
  resumeNow(taskId: string): boolean {
    const mine = this.paused.filter((entry) => entry.taskId === taskId)
    for (const entry of mine) {
      this.exempt.add(entry.pid)
      this.resume(entry.pid)
    }
    if (mine.length) this.sources.changed()
    return mine.length > 0
  }

  /** The thread's paused commands, for its row: which, and since when; null when none is. */
  holdOf(taskId: string): PausedCommands | null {
    const mine = this.paused.filter((entry) => entry.taskId === taskId)
    if (!mine.length) return null
    // Which of several is paused cannot be told from its processes, so they are named only when all of them are.
    const names = this.sources.commands?.(taskId) ?? []
    return {
      commands: mine.length,
      why: 'memory',
      since: Math.min(...mine.map((entry) => entry.since)),
      ...(names.length === mine.length
        ? { names: names.map((name) => redactSecrets(name).trim().slice(0, NAME_LENGTH)) }
        : {}),
    }
  }

  /** Every paused command, for Resources. */
  all(): readonly PausedWork[] {
    return this.paused
  }

  /** The service stops: whatever it paused continues, since nothing would resume it afterwards. */
  stop(): void {
    for (const entry of [...this.paused]) this.resume(entry.pid)
  }
}
