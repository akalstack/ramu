import { randomUUID } from 'node:crypto'
import type { ReportRequest, ThreadReportOrigin } from '@ramu/shared/types'
import type { Workspace } from '../workspace/workspace'

/** Every request whose threads report back together, by id, in app state. */
const KEY = 'report-groups'
/** A request still waiting this long after it started sends what it holds; one that went out is forgotten after it. */
const KEEP_MS = 14 * 24 * 60 * 60_000

/** One thread's settled report, held until every thread of its request has settled. */
export interface HeldReport {
  from: ThreadReportOrigin
  brief: string
  /** The follow-up notes its report completed. */
  followUps: string[]
}

interface StoredGroup {
  id: string
  /** The chat that started the threads, which reads the combined report. */
  chatTaskId: string
  request: string
  taskIds: string[]
  createdAt: number
  held: Record<string, HeldReport>
  /** When the combined report went out, or the group fell back to one report a thread. */
  closedAt?: number
}

/** What a thread's report is now: still working, settled with its report held, or no longer reporting to its chat. */
export type MemberState = 'working' | 'settled' | 'gone'

/**
 * Threads one chat started together for one request. Each thread's report is held here rather than sent, so the chat
 * is woken once, with every report, when the last thread settles (finished, failed, stopped, or waiting on the person),
 * and the person reads one combined report instead of one card a thread.
 */
export class ReportGroups {
  constructor(
    private readonly workspace: Pick<Workspace, 'getAppState' | 'setAppState'>,
    private readonly now: () => number = Date.now,
  ) {}

  private all(): Record<string, StoredGroup> {
    return this.workspace.getAppState<Record<string, StoredGroup>>(KEY, {})
  }

  private save(groups: Record<string, StoredGroup>): void {
    const cutoff = this.now() - KEEP_MS
    this.workspace.setAppState(
      KEY,
      Object.fromEntries(Object.entries(groups).filter(([, group]) => (group.closedAt ?? Infinity) > cutoff)),
    )
  }

  /** Groups threads started together; a single thread reports on its own as before. */
  create(chatTaskId: string, request: string, taskIds: string[]): ReportRequest | null {
    if (taskIds.length < 2) return null
    const id = randomUUID()
    this.save({
      ...this.all(),
      [id]: { id, chatTaskId, request, taskIds: [...taskIds], createdAt: this.now(), held: {} },
    })
    return { id, text: request }
  }

  /** The open request a thread's report to this chat belongs to. */
  of(chatTaskId: string, taskId: string): ReportRequest | null {
    const group = Object.values(this.all()).find(
      (entry) => !entry.closedAt && entry.chatTaskId === chatTaskId && entry.taskIds.includes(taskId),
    )
    return group ? { id: group.id, text: group.request } : null
  }

  /** Keeps a thread's newest settled report; a thread that settles again after more work replaces it. */
  hold(id: string, taskId: string, report: HeldReport): void {
    const groups = this.all()
    const group = groups[id]
    if (!group || group.closedAt) return
    this.save({ ...groups, [id]: { ...group, held: { ...group.held, [taskId]: report } } })
  }

  /** Stops holding: the request's reports go one a thread from now on, as for threads started alone. */
  close(id: string): void {
    const groups = this.all()
    const group = groups[id]
    if (!group || group.closedAt) return
    this.save({ ...groups, [id]: { ...group, closedAt: this.now() } })
  }

  /**
   * The requests whose every thread has settled or stopped reporting, with their held reports in the order the threads
   * started, closed as they are returned. One left open past `KEEP_MS` goes with what it holds, so a thread that never
   * settles does not keep the others' reports from the chat for good.
   */
  due(
    state: (taskId: string) => MemberState,
    chatTaskId: string,
  ): { request: ReportRequest; chatTaskId: string; held: HeldReport[] }[] {
    const groups = this.all()
    const out: { request: ReportRequest; chatTaskId: string; held: HeldReport[] }[] = []
    let changed = false
    for (const group of Object.values(groups)) {
      if (group.closedAt || group.chatTaskId !== chatTaskId) continue
      const states = group.taskIds.map((taskId) => (group.held[taskId] ? state(taskId) : stateWithout(state(taskId))))
      const expired = this.now() - group.createdAt > KEEP_MS
      if (!expired && states.some((entry) => entry === 'working')) continue
      const held = group.taskIds.flatMap((taskId, index) =>
        group.held[taskId] && states[index] !== 'gone' ? [group.held[taskId]] : [],
      )
      groups[group.id] = { ...group, closedAt: this.now() }
      changed = true
      if (held.length) out.push({ request: { id: group.id, text: group.request }, chatTaskId: group.chatTaskId, held })
    }
    if (changed) this.save(groups)
    return out
  }
}

/** A thread with no report held yet has not settled, whatever it is doing, unless it no longer reports here. */
const stateWithout = (state: MemberState): MemberState => (state === 'gone' ? 'gone' : 'working')
