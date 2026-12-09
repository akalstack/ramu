import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Task } from '@ramu/shared/types'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import { stageNeedsYou } from '@ramu/shared/pullRequests'
import {
  cleanupWeek,
  diskLow,
  doneByItself,
  dueForArchive,
  dueForDelete,
  heldStillDue,
  keptPasses,
  lowDiskOrder,
  undoableThreads,
  type CleanupPass,
  type CleanupThread,
  type CleanupWeek,
  type HeldThread,
} from '@ramu/shared/threadCleanup'

/** What cleanup reads and changes on the host; the thread methods' own steps, so cleanup acts as a person would. */
export interface ThreadCleanupHost {
  /** Every thread as the lists show it. */
  threads(): Promise<Task[]>
  /** A chat app conversation's thread, which lives as long as the conversation: cleanup leaves it alone. */
  lasting(taskId: string): boolean
  /** The threads archived now. */
  archived(): Set<string>
  /** When each thread was last opened and archived. */
  marks(): Map<string, { openedAt: number | null; archivedAt: number | null }>
  /** When each thread's last result came. */
  results(): Map<string, number>
  /** The thread has background commands still running or in an unknown state. */
  commandsLive(taskId: string): boolean
  /** Work in the thread's own worktrees that removing them would lose, or null when there is none. */
  unsaved(taskId: string): Promise<HeldThread['reason'] | null>
  markDone(taskId: string): void
  archive(taskId: string, archived: boolean): void
  /** Deletes the thread and the worktrees only it uses; what that removed. */
  remove(taskId: string, discardChanges: boolean): Promise<{ worktrees: number; bytes: number }>
  push(taskId: string): Promise<void>
  /** Free and total bytes on the host's data disk, or null when it cannot be read. */
  disk(): Promise<{ free: number; total: number } | null>
  /** Days an archived thread is kept; 0 keeps it. */
  archivedDays(): number
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** Threads changed, so every device reads its lists again. */
  changed(): void
}

interface CleanupState {
  /** Threads the person chose to keep, or brought back with **Undo**. */
  kept: string[]
  /** Threads cleanup marked done once; a person who reopens one is not overruled. */
  autoDone: string[]
  held: HeldThread[]
  passes: CleanupPass[]
}

const STATE_KEY = 'thread-cleanup'
const EMPTY: CleanupState = { kept: [], autoDone: [], held: [], passes: [] }
/** Threads one low-disk pass takes at most, so one pass never holds the host for long. */
const LOW_DISK_BATCH = 50
const MAX_MARKS = 5000

/** Bytes under a folder, without following links; stops counting after `limit` entries. */
export async function folderBytes(path: string, limit = 200_000): Promise<number> {
  let bytes = 0
  let seen = 0
  const stack = [path]
  while (stack.length && seen < limit) {
    const dir = stack.pop()!
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (++seen > limit) break
      const full = join(dir, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.isFile()) bytes += (await lstat(full).catch(() => null))?.size ?? 0
    }
  }
  return bytes
}

/**
 * Tidies finished threads with no model call: marks threads done by themselves, archives done ones nobody opened for a
 * week and old routine runs, deletes long-archived ones, and sooner when the disk is low. A thread that is running,
 * pinned, waiting on the person or holding work not committed and pushed is never touched; one past its time for the
 * last reason is held for the person's **Keep**, **Push** or **Discard**.
 */
export class ThreadCleanup {
  private running: Promise<void> | null = null
  private checking: Promise<HeldThread[]> | null = null

  constructor(private readonly host: ThreadCleanupHost) {}

  private state(): CleanupState {
    return { ...EMPTY, ...this.host.getState<Partial<CleanupState>>(STATE_KEY, {}) }
  }

  private save(state: CleanupState) {
    this.host.setState(STATE_KEY, {
      ...state,
      kept: state.kept.slice(-MAX_MARKS),
      autoDone: state.autoDone.slice(-MAX_MARKS),
    })
  }

  /** The threads cleanup may mark done, archive or delete. */
  private async tidyable(): Promise<Task[]> {
    return (await this.host.threads()).filter((task) => !this.host.lasting(task.id))
  }

  /** One pass; a pass already under way is joined rather than run twice. */
  run(now = Date.now()): Promise<void> {
    this.running ??= this.pass(now).finally(() => (this.running = null))
    return this.running
  }

  private async pass(now: number) {
    const state = this.state()
    const tasks = await this.tidyable()
    const marks = this.host.marks()
    const results = this.host.results()
    const kept = new Set(state.kept)
    const autoDone = new Set(state.autoDone)
    const threads = tasks.map((task) => this.cleanupThread(task, marks, results, kept, autoDone))
    const byId = new Map(threads.map((thread) => [thread.id, thread]))
    const pass: CleanupPass = { at: now, archived: [], deleted: 0, worktrees: 0, bytes: 0 }
    let changed = false

    for (const { id } of doneByItself(threads, now)) {
      this.host.markDone(id)
      autoDone.add(id)
      byId.get(id)!.doneAt = now
      changed = true
    }

    const held = new Map<string, HeldThread>()
    const deleted = new Set<string>()
    const hold = (thread: CleanupThread, reason: HeldThread['reason'], due: HeldThread['due']) => {
      const task = tasks.find((entry) => entry.id === thread.id)!
      held.set(thread.id, { taskId: thread.id, title: task.title, projectId: task.projectId, reason, due, at: now })
    }
    // A thread that changed meanwhile (a command started, Git refused) is left for the next pass.
    const archive = async (thread: CleanupThread) => {
      try {
        const unsaved = await this.host.unsaved(thread.id)
        if (unsaved) return hold(thread, unsaved, 'archive')
        this.host.archive(thread.id, true)
        thread.archived = true
        thread.archivedAt = now
        pass.archived.push(thread.id)
        changed = true
      } catch {
        // Tried again on the next pass.
      }
    }
    const remove = async (thread: CleanupThread) => {
      deleted.add(thread.id)
      try {
        const unsaved = await this.host.unsaved(thread.id)
        if (unsaved) return hold(thread, unsaved, 'delete')
        const removed = await this.host.remove(thread.id, false)
        pass.deleted++
        pass.worktrees += removed.worktrees
        pass.bytes += removed.bytes
        changed = true
      } catch {
        // Tried again on the next pass.
      }
    }

    for (const { id } of dueForArchive(threads, now)) await archive(byId.get(id)!)
    for (const id of dueForDelete(threads, this.host.archivedDays(), now)) await remove(byId.get(id)!)

    if (diskLow(await this.host.disk())) {
      pass.lowDisk = true
      let taken = 0
      for (const id of lowDiskOrder(threads)) {
        if (taken >= LOW_DISK_BATCH || !diskLow(await this.host.disk())) break
        if (held.has(id) || deleted.has(id)) continue
        const thread = byId.get(id)!
        taken++
        if (!thread.archived) await archive(thread)
        if (thread.archived) await remove(thread)
      }
      if (taken) console.warn(`Cleanup: the host's disk is below 10% free, so ${taken} finished threads went early.`)
    }

    // Read again: a Keep, Push or Undo may have landed while this pass waited on Git.
    const current = this.state()
    const live = new Set(tasks.map((task) => task.id))
    this.save({
      kept: current.kept.filter((id) => live.has(id)),
      autoDone: [...new Set([...current.autoDone, ...autoDone])].filter((id) => live.has(id)),
      held: [...held.values()].filter((entry) => !current.kept.includes(entry.taskId)),
      passes: keptPasses(current.passes, changed ? pass : null, now),
    })
    if (changed) this.host.changed()
  }

  private cleanupThread(
    task: Task,
    marks: ReturnType<ThreadCleanupHost['marks']>,
    results: Map<string, number>,
    kept: Set<string>,
    autoDone: Set<string>,
  ): CleanupThread {
    const state = task.executionState
    const goal = task.goalState
    const pullRequest = task.pullRequest
    const busy =
      state === 'starting' ||
      state === 'running' ||
      state === 'needs-input' ||
      !!task.inputSummary?.count ||
      !!task.waitingUntil ||
      (task.helperSummary?.active ?? 0) > 0 ||
      goalContinues(goal) ||
      goal?.status === 'blocked' ||
      goal?.status === 'turn-limit' ||
      goal?.status === 'paused' ||
      (pullRequest?.state === 'open' && stageNeedsYou(pullRequest.stage)) ||
      this.host.commandsLive(task.id)
    const resultAt = results.get(task.id) ?? null
    return {
      id: task.id,
      projectId: task.projectId,
      archived: task.status === 'archived',
      createdAt: task.createdAt,
      lastActiveAt: task.lastActiveAt,
      pinned: task.pinnedAt !== null,
      doneAt: task.doneAt ?? null,
      openedAt: marks.get(task.id)?.openedAt ?? null,
      archivedAt: marks.get(task.id)?.archivedAt ?? null,
      routineId: task.routineId ?? null,
      parentId: task.startedFrom?.host ? null : (task.startedFrom?.taskId ?? null),
      pullRequests: pullRequest ? [pullRequest.state] : [],
      outcome: busy ? 'busy' : state === 'failed' ? 'failed' : resultAt !== null ? 'completed' : 'none',
      resultAt,
      // A thread's last activity is the last message written in it.
      messageAt: task.lastActiveAt,
      kept: kept.has(task.id),
      autoDone: autoDone.has(task.id),
    }
  }

  /**
   * Threads past their time that cleanup left alone because their work is not committed and pushed, checked again on
   * each read: one archived, reopened, marked done, deleted or kept since, or whose work was committed and pushed since,
   * is dropped there and then rather than at the next hourly pass. A check already under way is joined.
   */
  held(now = Date.now()): Promise<HeldThread[]> {
    this.checking ??= this.recheck(now).finally(() => (this.checking = null))
    return this.checking
  }

  private async recheck(now: number): Promise<HeldThread[]> {
    const stored = this.state().held
    if (!stored.length) return stored
    const tasks = await this.tidyable()
    const marks = this.host.marks()
    const results = this.host.results()
    const { kept, autoDone } = this.state()
    const threads = tasks.map((task) => this.cleanupThread(task, marks, results, new Set(kept), new Set(autoDone)))
    const due = heldStillDue(stored, threads, this.host.archivedDays(), diskLow(await this.host.disk()), now)
    const checked = new Map<HeldThread, HeldThread | null>(stored.map((entry) => [entry, null]))
    for (const entry of due) {
      // Git refusing to answer is no evidence the work was saved, so the entry stays as it was.
      const reason = await this.host.unsaved(entry.taskId).catch(() => entry.reason)
      checked.set(entry, reason ? { ...entry, reason } : null)
    }
    // A pass, Keep, Push or Discard may have landed while this waited on Git: only the entries read above are updated.
    const latest = this.state()
    const same = (a: HeldThread, b: HeldThread) => a.taskId === b.taskId && a.at === b.at
    const held = latest.held.flatMap((entry) => {
      const read = stored.find((candidate) => same(candidate, entry))
      if (!read) return [entry]
      const result = checked.get(read)
      return result ? [result] : []
    })
    const changed =
      held.length !== latest.held.length || held.some((entry, index) => entry.reason !== latest.held[index]?.reason)
    if (changed) {
      this.save({ ...latest, held })
      this.host.changed()
    }
    return held
  }

  private settle(taskId: string, kept: boolean) {
    const state = this.state()
    this.save({
      ...state,
      held: state.held.filter((entry) => entry.taskId !== taskId),
      kept: kept ? [...new Set([...state.kept, taskId])] : state.kept,
    })
    this.host.changed()
  }

  /** Push and Discard act only on a thread cleanup holds, never on one a person is working in. */
  private heldOnly(taskId: string) {
    if (!this.state().held.some((entry) => entry.taskId === taskId))
      throw new Error('Cleanup is not holding this thread. Open it to push or delete its work.')
  }

  /** **Keep**: cleanup never touches this thread again. */
  keep(taskId: string): void {
    this.settle(taskId, true)
  }

  /** **Push**: its branches go to their remote; a thread with nothing left unsaved is cleaned on the next pass. */
  async push(taskId: string): Promise<void> {
    this.heldOnly(taskId)
    await this.host.push(taskId)
    if (!(await this.host.unsaved(taskId))) this.settle(taskId, false)
  }

  /** **Discard**: the thread is deleted with its worktrees and the changes in them. */
  async discard(taskId: string, now = Date.now()): Promise<void> {
    this.heldOnly(taskId)
    const removed = await this.host.remove(taskId, true)
    const state = this.state()
    this.save({
      ...state,
      held: state.held.filter((entry) => entry.taskId !== taskId),
      passes: keptPasses(state.passes, { at: now, archived: [], deleted: 1, ...removed }, now),
    })
    this.host.changed()
  }

  /** What cleanup did this week, or null when it did nothing. */
  week(now = Date.now()): CleanupWeek | null {
    const archived = this.host.archived()
    return cleanupWeek(this.state().passes, now, (id) => archived.has(id))
  }

  /** **Undo**: threads cleanup archived this week come back, and cleanup leaves them alone from then on. */
  undo(now = Date.now()): number {
    const archived = this.host.archived()
    const ids = undoableThreads(this.state().passes, now, (id) => archived.has(id))
    for (const id of ids) this.host.archive(id, false)
    const state = this.state()
    this.save({ ...state, kept: [...new Set([...state.kept, ...ids])] })
    if (ids.length) this.host.changed()
    return ids.length
  }
}
