import type { PausedBy, PauseState, StillRunning } from '@ramu/shared/chat/chatPause'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import { isInAppChat } from '../workspace/channelThreads'
import {
  pauseExemptKey,
  pauseKey,
  pauseMembers,
  pauseRecord,
  heldByPause,
  type PauseRecord,
} from '../workspace/chatPause'
import type { Workspace } from '../workspace/workspace'

/** The title of the line that tells a resumed thread to go on; a thread still holding one has not finished. */
export const RESUMED_TITLE = 'Resumed'

const RESUMED_TEXT =
  'The person paused this work and has now resumed it. Continue where you stopped; check what your last step left behind before you repeat it.'

const WRITING = new Set(['starting', 'running'])

/** Resumes still owed to linked hosts that could not be reached, tried again until they answer. */
const OWED = 'pause-resume-owed'

export interface ChatPauseHost {
  agents: Pick<
    AgentService,
    'list' | 'get' | 'getGoal' | 'controlGoal' | 'interrupt' | 'queueContinuation' | 'releaseHeld' | 'queued'
  >
  workspace: Pick<Workspace, 'findTask' | 'getAppState' | 'setAppState'>
  /** Takes a parked start out of the line while it is held. */
  leaveLine(taskId: string): void
  /** Starts what was parked, as room allows. */
  resumeStarts(): void
  /** Calls a paired host. */
  invoke?: (hostId: string, method: string, args: unknown[]) => Promise<unknown>
  hostName?: (hostId: string) => string
  changed(): void
}

export class ChatPause {
  constructor(
    private readonly db: Db,
    private readonly host: ChatPauseHost,
  ) {}

  state(taskId: string): PauseState {
    const record = pauseRecord(this.db, taskId)
    return {
      paused: !!record,
      running: record?.running ?? [],
      ...(record?.by ? { at: record.at, by: record.by } : {}),
    }
  }

  /** Whether the thread's work is held or about to go on, so it has no outcome to report yet. */
  pending(taskId: string): boolean {
    if (heldByPause(this.db, taskId)) return true
    return this.mains(taskId).some((session) =>
      this.host.agents
        .queued(session.id)
        .some((message) => message.from?.kind === 'ramu' && message.from.title === RESUMED_TITLE),
    )
  }

  /** A person's pause of one of their projects, with where they pressed it. Nothing else pauses a project. */
  async pauseChat(taskId: string, by: PausedBy): Promise<PauseState> {
    if (!isInAppChat(this.db, taskId)) throw new Error('Only a project can be paused this way.')
    return this.hold(taskId, by)
  }

  /** A paired host's paused project pauses a thread it started here. */
  async pause(taskId: string): Promise<PauseState> {
    if (isInAppChat(this.db, taskId)) throw new Error('Only a person can pause a project.')
    return this.hold(taskId)
  }

  /** Stops what `root` and the threads under it are doing and holds everything that would start more. */
  private async hold(root: string, by?: PausedBy): Promise<PauseState> {
    if (pauseRecord(this.db, root)) return this.state(root)
    const record: PauseRecord = {
      at: Date.now(),
      ...(by ? { by } : {}),
      stopped: [],
      goals: [],
      remote: [],
      running: [],
    }
    const save = () => this.host.workspace.setAppState(pauseKey(root), record)
    // Held from here on, so nothing new starts while the running turns are being stopped.
    save()
    const members = pauseMembers(this.db, root)
    for (const id of members) {
      this.db.prepare('DELETE FROM app_state WHERE key = ?').run(pauseExemptKey(id))
      this.host.leaveLine(id)
    }
    const stopping: Promise<unknown>[] = []
    for (const session of members.flatMap((id) => this.mains(id))) {
      const goal = this.host.agents.getGoal(session.id)
      if (goal?.status === 'active') {
        this.host.agents.controlGoal(session.id, 'pause')
        record.goals.push(session.id)
      }
      // One waiting on the person's answer does no work, so its question stays.
      if (!WRITING.has(session.state)) continue
      record.stopped.push(session.id)
      stopping.push(
        this.host.agents
          .interrupt(session.id, { held: true })
          .catch((error: unknown) => console.error('Pausing a turn:', error)),
      )
    }
    save()
    this.host.changed()
    await Promise.all(stopping)
    await this.pauseRemote(members, record)
    // Resumed while the linked hosts were being asked: theirs are resumed too.
    if (pauseRecord(this.db, root)?.at !== record.at) await this.resumeRemote(record.remote)
    else save()
    this.host.changed()
    return this.state(root)
  }

  /** Continues what a pause held; each thread waits for room as any other work does. */
  async resume(root: string): Promise<PauseState> {
    const record = pauseRecord(this.db, root)
    if (!record) return this.state(root)
    const members = pauseMembers(this.db, root)
    this.db.prepare('DELETE FROM app_state WHERE key = ?').run(pauseKey(root))
    for (const id of members) {
      this.db.prepare('DELETE FROM app_state WHERE key = ?').run(pauseExemptKey(id))
      const task = this.host.workspace.findTask(id)
      // Another pause still holds it, or the person finished or put it away meanwhile.
      if (!task || task.doneAt || task.status === 'archived' || heldByPause(this.db, id)) continue
      for (const session of this.mains(id)) {
        // A goal resumed goes on by itself; a turn without one is told to.
        if (record.goals.includes(session.id)) this.host.agents.controlGoal(session.id, 'resume')
        else if (record.stopped.includes(session.id) && !WRITING.has(session.state))
          this.host.agents.queueContinuation(session.id, RESUMED_TEXT, {
            kind: 'ramu',
            title: RESUMED_TITLE,
            asked: true,
          })
        this.host.agents.releaseHeld(session.id)
      }
    }
    this.host.resumeStarts()
    this.host.changed()
    await this.resumeRemote(record.remote)
    return this.state(root)
  }

  /** Tries the linked hosts still owed a Resume. */
  async tick(): Promise<void> {
    const owed = this.host.workspace.getAppState<PauseRecord['remote']>(OWED, [])
    if (!owed.length) return
    this.host.workspace.setAppState(OWED, [])
    await this.resumeRemote(owed)
  }

  private mains(taskId: string) {
    return this.host.agents.list(taskId).filter((session) => !session.parentId)
  }

  private async pauseRemote(members: readonly string[], record: PauseRecord): Promise<void> {
    const rows = members.flatMap(
      (id) =>
        this.db
          .prepare(
            "SELECT host_id AS hostId, remote_task_id AS taskId, title FROM remote_threads WHERE source_task_id = ? AND state = 'started' AND reported IS NULL",
          )
          .all(id) as { hostId: string; taskId: string; title: string }[],
    )
    await Promise.all(
      rows.map(async ({ hostId, taskId, title }) => {
        const running: StillRunning = { title, host: this.host.hostName?.(hostId) ?? hostId }
        try {
          if (!this.host.invoke) throw new Error('No linked hosts.')
          await this.host.invoke(hostId, 'hostThreads.pause', [taskId])
          record.remote.push({ hostId, taskId })
        } catch {
          record.running.push(running)
        }
      }),
    )
  }

  private async resumeRemote(remote: PauseRecord['remote']): Promise<void> {
    await Promise.all(
      remote.map(async (entry) => {
        try {
          await this.host.invoke?.(entry.hostId, 'hostThreads.resume', [entry.taskId])
        } catch (error) {
          if (isUnknownMethodError(error)) return
          this.host.workspace.setAppState(OWED, [
            ...this.host.workspace.getAppState<PauseRecord['remote']>(OWED, []),
            entry,
          ])
        }
      }),
    )
  }
}
