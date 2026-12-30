import { withoutEmails } from '@ramu/shared/providers/providers'
import { answersWhilePaused, heldByPause, pauseRecord } from '../workspace/chatPause'
import { randomUUID } from 'node:crypto'
import { threadLink, threadLinkTaskId } from '@ramu/shared/chat/chatReferences'
import { isTransportFailure } from '@ramu/client-runtime'
import { clipText } from '@ramu/shared/text'
import type { AgentSettings, ReasoningEffort, StartedThread, ThreadReportOutcome } from '@ramu/shared/types'
import type { TouchedRemote } from '@ramu/shared/chat/touchedProjects'
import type { Db } from '../db'
import type { AgentService } from '../agent'
import { queueAnswer, type QueueAnswer, type QueueRequest } from './threadQueue'
import type { AgentHostService } from '../remote/agentHosts'
import { hostDisplayName } from '../remote/hostName'

/** How long a start waits for its host to come back before it is reported as failed. */
export const PENDING_MS = 24 * 60 * 60_000
/** Remote threads are checked on this cadence, far slower than local ones, and only while unsettled. */
export const REMOTE_POLL_MS = 60_000

/** What one remote thread start asks the other host for. The other host enforces its own limits on every field. */
export interface RemoteRequest {
  /** The standing instructions of the chat behind the request; a host from before them ignores this. */
  instructions?: { text: string; chat: string }
  thread: {
    prompt: string
    title?: string
    project?: string
    checkout?: 'default' | 'current' | 'worktree'
    branch?: string
    /** The finish line the thread keeps working toward there. */
    goal?: string
  }
  depth: number
  access: AgentSettings['access']
  settings: AgentSettings
  /** A model handle and effort the agent picked from the other host's models; that host resolves them. */
  model?: string
  effort?: ReasoningEffort
  from: { host: string; thread: string; request: string }
}

/** The other host's answer for one thread it started for this host. */
export interface RemoteStatus {
  threadId: string
  title: string
  project: string | null
  state: string
  error?: string
  latest?: string
  /** The latest step its agent took (a tool's summary), redacted and clipped by the other host. */
  step?: string
  /** How many tool calls its agent has made. */
  tools?: number
}

/** A host from before this one may still pass on a provider's error that names a login. */
const safeStatus = (status: RemoteStatus): RemoteStatus =>
  status.error ? { ...status, error: withoutEmails(status.error) } : status

interface Row {
  id: string
  host_id: string
  remote_task_id: string | null
  title: string
  source_task_id: string | null
  source_session_id: string | null
  state: 'pending' | 'started' | 'failed'
  request: string | null
  reported: string | null
  error: string | null
  created_at: number
  retry_until: number | null
}

const SETTLED = new Set(['completed', 'needs-input', 'failed', 'interrupted', 'cancelled'])
const REPORTS: Record<string, string> = {
  completed: 'finished',
  'needs-input': 'needs you',
  failed: 'failed',
  interrupted: 'was interrupted',
  cancelled: 'the person stopped it',
}

const REVOKED =
  'The pairing with that host was revoked there, so this host can no longer follow the thread. It may still be running on that host.'
/** The other host refused this host's token: the pairing was revoked or expired, which retrying cannot fix. */
const revoked = (error: unknown) =>
  (error as { status?: number })?.status === 401 || /rejected the access token/i.test(String((error as Error)?.message))

/** A remote thread's id as agents on this host see it, distinct from any local thread id. */
export const remoteThreadId = (id: string) => `remote:${id}`

/**
 * Threads this host's agents start on another paired host: started there through the host pairing, followed from here.
 * The other host never calls back; this host asks about unsettled threads on a slow cadence, keeps a start for a host
 * that is offline for a day, and tells the starting thread once about each outcome.
 */
export class RemoteThreads {
  private nextPoll = 0

  constructor(
    private readonly db: Db,
    private readonly agents: AgentService,
    readonly hosts: AgentHostService,
    private readonly changed: () => void,
  ) {}

  /**
   * Starts each thread on the host, or keeps it waiting when the host cannot be reached. One failure never stops the rest.
   * With no source session, no thread is told of its outcome: whoever started it follows it.
   */
  async start(
    source: { taskId: string; sessionId: string | null },
    host: { id: string; name: string },
    requests: Omit<RemoteRequest, 'from'>[],
    from: Omit<RemoteRequest['from'], 'host'>,
  ): Promise<StartedThread[]> {
    const started: StartedThread[] = []
    for (const request of requests) {
      const id = randomUUID()
      const title = request.thread.title?.trim() || clipText(request.thread.prompt.split('\n')[0]!.trim(), 60)
      const body: RemoteRequest = { ...request, from: { ...from, host: hostDisplayName() } }
      this.db
        .prepare(
          "INSERT INTO remote_threads (id, host_id, title, source_task_id, source_session_id, state, request, created_at, retry_until) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)",
        )
        .run(
          id,
          host.id,
          title,
          source.taskId,
          source.sessionId,
          JSON.stringify(body),
          Date.now(),
          Date.now() + PENDING_MS,
        )
      const outcome = await this.attempt(this.row(id)!)
      started.push({
        taskId: remoteThreadId(id),
        title: outcome.title ?? title,
        projectName: outcome.project ?? request.thread.project ?? '',
        host: host.name,
        ...(outcome.pending ? { pending: true } : {}),
        ...(outcome.error ? { error: outcome.error } : {}),
        ...(outcome.note ? { note: outcome.note } : {}),
      })
    }
    this.changed()
    return started
  }

  private row(id: string): Row | undefined {
    return this.db.prepare('SELECT * FROM remote_threads WHERE id = ?').get(id) as unknown as Row | undefined
  }

  /** One try at starting a waiting thread. The row's id keys the call, so a retry after a lost answer starts it once. */
  private async attempt(
    row: Row,
  ): Promise<{ title?: string; project?: string; pending?: boolean; error?: string; note?: string }> {
    try {
      const [answer] = (await this.hosts.invoke(
        row.host_id,
        'hostThreads.start',
        [JSON.parse(row.request!)],
        row.id,
      )) as {
        taskId: string
        title: string
        projectName: string
        error?: string
        note?: string
      }[]
      if (!answer?.taskId) throw new Error(answer?.error ?? 'The host did not start the thread.')
      this.db
        .prepare(
          "UPDATE remote_threads SET state = 'started', remote_task_id = ?, title = ?, request = NULL, error = ? WHERE id = ?",
        )
        .run(answer.taskId, answer.title, answer.error ?? null, row.id)
      return {
        title: answer.title,
        project: answer.projectName,
        ...(answer.error ? { error: answer.error } : {}),
        // The other host's own words, so they are bounded before an agent here reads them.
        ...(typeof answer.note === 'string' && answer.note ? { note: clipText(answer.note, 600) } : {}),
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (revoked(error)) {
        this.db
          .prepare("UPDATE remote_threads SET state = 'failed', request = NULL, error = ? WHERE id = ?")
          .run(REVOKED, row.id)
        return { error: REVOKED }
      }
      // A host that cannot be reached is tried again until the start expires; an answer from the host is final.
      if (isTransportFailure(error) || /not connect|timed out|unreachable|ENOTFOUND|EHOSTUNREACH/i.test(message)) {
        this.db.prepare('UPDATE remote_threads SET error = ? WHERE id = ?').run(message, row.id)
        return { pending: true, note: `It waits and is tried again by itself. ${message}` }
      }
      this.db
        .prepare("UPDATE remote_threads SET state = 'failed', request = NULL, error = ? WHERE id = ?")
        .run(message, row.id)
      return { error: message }
    }
  }

  /** The linked host this host started a thread on, by the thread's id there. */
  startedOn(threadId: string): string | null {
    const row = this.db.prepare('SELECT host_id FROM remote_threads WHERE remote_task_id = ?').get(threadId) as
      { host_id: string } | undefined
    return row?.host_id ?? null
  }

  /** Remote threads this thread started, for thread_status and thread_message. */
  startedBy(taskId: string): Row[] {
    return this.db
      .prepare('SELECT * FROM remote_threads WHERE source_task_id = ? ORDER BY created_at')
      .all(taskId) as unknown as Row[]
  }

  /** How many threads this thread started on linked hosts have not reported yet, so they still work. */
  workingFor(taskId: string): number {
    return this.startedBy(taskId).filter(
      (row) => row.state === 'pending' || (row.state === 'started' && row.reported === null),
    ).length
  }

  /** How many remote threads on `hostId` are still pending or unreported, so turning off that link asks first. */
  activeForHost(hostId: string): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM remote_threads WHERE host_id = ? AND (state = 'pending' OR (state = 'started' AND reported IS NULL))",
      )
      .get(hostId) as { count: number } | undefined
    return row?.count ?? 0
  }

  /** What the chat's Explorer shows of the threads `taskId` started on linked hosts. */
  touchedBy(taskId: string): TouchedRemote[] {
    const hosts = this.hosts.list()
    return this.startedBy(taskId).map((row) => {
      const host = hosts.find((entry) => entry.id === row.host_id)
      return {
        hostId: host?.hostId ?? null,
        hostName: host?.name ?? '',
        taskId: row.remote_task_id,
        title: row.title,
        state: row.state,
      }
    })
  }

  /** The remote thread `named` means among those this thread started: its `remote:` id, or the link to it. */
  ownedBy(taskId: string, named: string): Row | undefined {
    const linked = threadLinkTaskId(named)
    return this.startedBy(taskId).find(
      (row) => remoteThreadId(row.id) === named || (!!linked && row.remote_task_id === linked),
    )
  }

  /** Where one of these threads lives: its host's name, its id there (null until it started) and how its start went. */
  whereIs(threadId: string): { host: string; taskId: string | null; state: Row['state'] } | null {
    const row = threadId.startsWith('remote:') ? this.row(threadId.slice('remote:'.length)) : undefined
    if (!row) return null
    const host = this.hosts.list().find((entry) => entry.id === row.host_id)
    return { host: host?.name ?? '', taskId: row.remote_task_id, state: row.state }
  }

  async status(row: Row): Promise<Record<string, unknown>> {
    const host = this.hosts.list().find((entry) => entry.id === row.host_id)
    const base = {
      threadId: remoteThreadId(row.id),
      title: row.title,
      relation: 'started',
      host: host?.name ?? null,
      // The `remote:` id means something only to agents here; the person's app finds the thread by its id there.
      ...(row.remote_task_id ? { link: threadLink(row.remote_task_id) } : {}),
    }
    if (row.state === 'pending')
      return { ...base, state: 'waiting for the host', ...(row.error ? { error: row.error } : {}) }
    if (row.state === 'failed') return { ...base, state: 'failed', error: row.error }
    try {
      const [status] = (await this.hosts.invoke(row.host_id, 'hostThreads.status', [
        row.remote_task_id,
      ])) as RemoteStatus[]
      return status
        ? { ...base, ...safeStatus(status), threadId: base.threadId }
        : { ...base, state: 'removed on that host' }
    } catch (error) {
      if (revoked(error)) return { ...base, state: 'pairing revoked', error: REVOKED }
      return { ...base, state: 'unknown', error: error instanceof Error ? error.message : String(error) }
    }
  }

  /** Sends a thread there a message, and answers its id there; an older host gives none. */
  async message(row: Row, text: string, mode: 'queue' | 'steer'): Promise<string | undefined> {
    if (row.state !== 'started' || !row.remote_task_id) throw new Error('That thread has not started on its host yet.')
    const answer = (await this.hosts.invoke(row.host_id, 'hostThreads.message', [row.remote_task_id, text, mode])) as {
      messageId?: unknown
    } | null
    return typeof answer?.messageId === 'string' ? answer.messageId : undefined
  }

  /** Lists or acts on the messages waiting in a thread there. */
  async queue(row: Row, request: QueueRequest): Promise<QueueAnswer> {
    if (row.state !== 'started' || !row.remote_task_id) throw new Error('That thread has not started on its host yet.')
    const answer = await this.hosts
      .invoke(row.host_id, 'hostThreads.queue', [row.remote_task_id, request])
      .catch((error: unknown) => {
        if (/Unknown method|A paired host may only/.test(String(error)))
          throw new Error(
            'That host runs an earlier Ramu, which cannot do this from here. Its messages go as they were sent; the person can act on them there, or update it.',
          )
        throw error
      })
    return queueAnswer.parse(answer)
  }

  /** Retries waiting starts and reports settled threads, on a slow cadence. */
  async tick(now = Date.now()): Promise<void> {
    if (now < this.nextPoll) return
    this.nextPoll = now + REMOTE_POLL_MS
    await this.hosts.renew(now)
    const rows = this.db
      .prepare(
        "SELECT * FROM remote_threads WHERE state = 'pending' OR (state = 'started' AND source_session_id IS NOT NULL)",
      )
      .all() as unknown as Row[]
    for (const row of rows) {
      if (row.state === 'pending') {
        // A paused project's start waits for Resume, and its day of retries starts then. One it made answering the
        // person since the pause goes on.
        if (
          row.source_task_id &&
          heldByPause(this.db, row.source_task_id) &&
          !(
            answersWhilePaused(this.db, row.source_task_id) &&
            row.created_at >= pauseRecord(this.db, row.source_task_id)!.at
          )
        ) {
          this.db.prepare('UPDATE remote_threads SET retry_until = ? WHERE id = ?').run(now + PENDING_MS, row.id)
          continue
        }
        if ((row.retry_until ?? 0) < now) {
          this.db
            .prepare("UPDATE remote_threads SET state = 'failed', request = NULL, error = ? WHERE id = ?")
            .run(
              `The host could not be reached for a day, so the thread was not started.${row.error ? ` Last error: ${row.error}` : ''}`,
              row.id,
            )
          await this.report(
            row,
            'failed',
            'The host could not be reached for a day, so the thread was not started.',
            '',
          )
          continue
        }
        const outcome = await this.attempt(row)
        if (!outcome.pending) this.changed()
        continue
      }
      let status: RemoteStatus | undefined
      try {
        ;[status] = (await this.hosts.invoke(row.host_id, 'hostThreads.status', [row.remote_task_id])) as RemoteStatus[]
      } catch (error) {
        // A revoked pairing is final: the starting thread hears it once and this host stops asking.
        if (revoked(error)) {
          this.db.prepare("UPDATE remote_threads SET state = 'failed', error = ? WHERE id = ?").run(REVOKED, row.id)
          await this.report(row, 'interrupted', REVOKED, '', true)
        }
        continue
      }
      if (!status || !SETTLED.has(status.state)) continue
      await this.settle(row, status)
    }
  }

  /** Tells the starting thread once about each outcome, whichever loop saw it first. */
  private async settle(row: Row, status: RemoteStatus): Promise<void> {
    const signature = `${status.state}:${status.latest ?? ''}`.slice(0, 2000)
    if (this.row(row.id)?.reported === signature) return
    this.db.prepare('UPDATE remote_threads SET reported = ? WHERE id = ?').run(signature, row.id)
    await this.report(row, status.state, safeStatus(status).error ?? '', status.latest ?? '')
  }

  private async report(row: Row, state: string, error: string, latest: string, unconfirmed = false): Promise<void> {
    if (!row.source_session_id) return
    let source
    try {
      source = this.agents.get(row.source_session_id)
    } catch {
      return
    }
    // A stopped starting thread keeps the report in its paused queue, which does not wake it.
    if (['failed', 'restored'].includes(source.state)) return
    const host = this.hosts.list().find((entry) => entry.id === row.host_id)?.name ?? 'another host'
    // One line, as for a thread on this host: the report stays with the thread, and thread_status reads it on demand.
    const text = `Thread "${row.title}" on ${host} (threadId ${remoteThreadId(row.id)}): ${[
      unconfirmed ? 'cannot confirm whether it is still running' : (REPORTS[state] ?? state),
      error ? clipText(error.replace(/\s+/g, ' '), 200) : '',
      latest ? `report ${latest.length.toLocaleString('en-US')} chars` : '',
    ]
      .filter(Boolean)
      .join(' · ')}. thread_status with its threadId gives its full report.`
    const detail = [error ? `Error: ${error}` : '', latest].filter(Boolean).join('\n\n')
    await this.agents
      .submit(
        source.id,
        text,
        'queue',
        [],
        undefined,
        false,
        {
          kind: 'thread-report',
          taskId: row.remote_task_id ?? remoteThreadId(row.id),
          title: row.title,
          outcome: state as ThreadReportOutcome,
          ...(unconfirmed ? { unconfirmed: true as const } : {}),
          host,
          ...(detail ? { detail: clipText(detail, 4000) } : {}),
        },
        true,
      )
      .catch((reason) => console.error('Remote thread report:', reason))
  }
}
