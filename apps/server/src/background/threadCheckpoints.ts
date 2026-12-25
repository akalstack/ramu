import { existsSync } from 'node:fs'
import { z } from 'zod'
import { checkpointBrief, remoteKey, type CheckpointCopy } from '@ramu/shared/continuation'
import { clipText } from '@ramu/shared/text'
import { redactSecrets } from '@ramu/shared/secrets'
import { NO_PROJECT, type AgentHostSummary, type StartedThread } from '@ramu/shared/types'
import type { Db } from '../db'
import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'
import { branchExists, currentBranch, git, publishRemote } from '../workspace/git'
import {
  checkpointCommit,
  checkpointRef,
  checkpointUnder,
  fetchCheckpoint,
  markMoved,
  movedTo,
  pushCheckpoint,
  remoteRef,
  snapshotTree,
  unpublished,
  type MovedTo,
} from '../workspace/checkpointRefs'
import { isReadOnlyThread } from '../agent/readOnlyThreads'
import type { ThreadService } from './threads'

const PROMPT_LIMIT = 100_000
const commitId = z.string().regex(/^[0-9a-f]{40,64}$/)

/** What a thread's host sends its linked hosts at each turn: enough to continue it there if this host goes away. */
const copyMessage = z.object({
  hostId: z.string().min(1).max(100),
  hostName: z.string().max(80),
  taskId: z.string().uuid(),
  title: z.string().max(200),
  running: z.boolean(),
  at: z.number().int().min(0),
  prompt: z.string().max(PROMPT_LIMIT).optional(),
  checkpoint: z
    .object({
      remoteUrl: z.string().min(1).max(2000),
      repoName: z.string().max(200),
      branch: z.string().max(250),
      commit: commitId,
      at: z.number().int().min(0),
    })
    .optional(),
})
type CopyMessage = z.infer<typeof copyMessage>
type Checkpoint = NonNullable<CopyMessage['checkpoint']>

interface StoredCopy extends Omit<CopyMessage, 'prompt' | 'checkpoint'> {
  prompt: string
  checkpoint: Checkpoint
  projectId: string
  projectName: string
  continued?: { taskId: string; at: number }
}

/** This host's own record of a thread's last checkpoint, and where it went when another host continued it. */
interface OwnCheckpoint {
  tree: string
  head: string
  commit: string
  at: number
  moved?: MovedTo
}

interface Place {
  cwd: string
  remote: string
  remoteUrl: string
  branch: string
  repoName: string
}

const ownKey = (taskId: string) => `thread-checkpoint:${taskId}`
const ACTIVE = new Set(['starting', 'running', 'needs-input'])

/** The linked hosts this host can call; `AgentHostService` in the server. */
export interface CheckpointLinks {
  list(): AgentHostSummary[]
  invoke(id: string, method: string, args: unknown[]): Promise<unknown>
}

type Agents = Pick<AgentService, 'all' | 'stop' | 'continuationPrompt' | 'recordContinued'>

/**
 * Lets a thread continue on another host when its own goes offline. After a turn that changed files, and when it stops,
 * a thread pushes its checkout to a private ref on its project's remote and tells its linked hosts; one that has the
 * project can start from that ref. Pushing only where the ref was left means a host whose thread moved stops instead
 * of overwriting it.
 */
export class ThreadCheckpoints {
  private readonly states = new Map<string, string>()
  private readonly queues = new Map<string, Promise<unknown>>()

  constructor(
    private readonly db: Db,
    private readonly workspace: Workspace,
    private readonly agents: Agents,
    private readonly threads: Pick<ThreadService, 'projectWithRemote' | 'startFromCheckpoint'>,
    private readonly links: CheckpointLinks,
    private readonly self: { hostId: string; name(): string },
    private readonly changed: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  /** One thing at a time per thread, so a checkpoint and a stand-down never race on its ref. */
  private serial<T>(taskId: string, work: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(taskId) ?? Promise.resolve()).then(work, work)
    const settled = next.catch(() => {})
    this.queues.set(taskId, settled)
    void settled.then(() => {
      if (this.queues.get(taskId) === settled) this.queues.delete(taskId)
    })
    return next
  }

  /** Follows a thread's state: a turn that starts tells the linked hosts, and one that ends or stops checkpoints. */
  observe(session: { id: string; taskId: string; parentId?: string | null }, state: string): Promise<unknown> | null {
    if (session.parentId) return null
    const before = this.states.get(session.id)
    this.states.set(session.id, state)
    if (state === before) return null
    const work = (fn: () => Promise<unknown>) => this.serial(session.taskId, fn).catch(() => {})
    if ((state === 'running' || state === 'starting') && !ACTIVE.has(before ?? ''))
      return work(async () => {
        if (!(await this.verify(session.taskId))) await this.share(session.taskId, true)
      })
    if (before && ACTIVE.has(before) && ['idle', 'needs-input', 'stopped', 'failed'].includes(state))
      return work(() => this.pushNow(session.taskId))
    return null
  }

  private own(taskId: string): OwnCheckpoint | null {
    return this.workspace.getAppState<OwnCheckpoint | null>(ownKey(taskId), null)
  }

  /** The one repository a thread works in and the remote its checkpoints go to, or null when it has none. */
  private async place(taskId: string): Promise<Place | null> {
    let task
    try {
      task = this.workspace.getTask(taskId)
    } catch {
      return null
    }
    if (task.projectId === NO_PROJECT || isReadOnlyThread(this.db, taskId)) return null
    const bindings = this.workspace.listBindings(taskId)
    const binding = bindings.length === 1 ? bindings[0]! : null
    if (!binding || !existsSync(binding.cwd)) return null
    const branch = (await currentBranch(binding.cwd)) ?? ''
    const { remote } = await publishRemote(binding.cwd, branch || null)
    if (!remote) return null
    const remoteUrl = (await git(binding.cwd, ['remote', 'get-url', remote])).trim()
    return { cwd: binding.cwd, remote, remoteUrl, branch, repoName: binding.repoName }
  }

  /** Pushes the thread's checkout to its private ref when it changed since the last checkpoint. */
  checkpoint(taskId: string): Promise<'pushed' | 'unchanged' | 'moved' | 'skipped'> {
    return this.serial(taskId, () => this.pushNow(taskId))
  }

  private async pushNow(taskId: string): Promise<'pushed' | 'unchanged' | 'moved' | 'skipped'> {
    const own = this.own(taskId)
    if (own?.moved) return 'moved'
    const place = await this.place(taskId)
    if (!place) return 'skipped'
    const snapshot = await snapshotTree(place.cwd)
    if (own && own.tree === snapshot.tree && own.head === snapshot.head) {
      await this.share(taskId, false, place, own)
      return 'unchanged'
    }
    // A thread that has changed nothing yet has nothing another host could not start from the branch itself.
    if (!own && !snapshot.changed && !(await unpublished(place.cwd))) return 'skipped'
    const commit = await checkpointCommit(place.cwd, snapshot, taskId)
    const ref = checkpointRef(taskId)
    if ((await pushCheckpoint(place.cwd, place.remote, commit, ref, own?.commit ?? null)) === 'moved') {
      const found = await this.claimedBy(taskId, place)
      if (found.to) {
        this.standDown(taskId, found.to)
        return 'moved'
      }
      // No other host's marker: the ref is this host's own from a checkpoint it lost track of, or it was removed.
      if ((await pushCheckpoint(place.cwd, place.remote, commit, ref, found.commit)) === 'moved') return 'skipped'
    }
    const saved: OwnCheckpoint = { tree: snapshot.tree, head: snapshot.head, commit, at: this.now() }
    this.workspace.setAppState(ownKey(taskId), saved)
    await this.share(taskId, false, place, saved)
    return 'pushed'
  }

  /**
   * Checks the ref of a thread that has pushed a checkpoint; when another host has claimed it, this host's copy stops
   * here. True when it stood down.
   */
  private async verify(taskId: string): Promise<boolean> {
    const own = this.own(taskId)
    if (!own) return false
    if (own.moved) {
      this.stopSessions(taskId)
      return true
    }
    const place = await this.place(taskId)
    if (!place) return false
    const now = await remoteRef(place.cwd, place.remote, checkpointRef(taskId)).catch(() => undefined)
    // Unreachable says nothing; only a ref that moved does.
    if (now === undefined || now === own.commit) return false
    const found = await this.claimedBy(taskId, place)
    if (!found.to) return false
    this.standDown(taskId, found.to)
    return true
  }

  /** The host that continued this thread, when its marker is on the ref, and the commit the ref points at. */
  private async claimedBy(taskId: string, place: Place): Promise<{ to: MovedTo | null; commit: string | null }> {
    const local = `refs/ramu/seen/${taskId}`
    const fetched = await fetchCheckpoint(place.cwd, place.remote, checkpointRef(taskId), local).catch(() => null)
    return { to: fetched ? movedTo(fetched.message) : null, commit: fetched?.commit ?? null }
  }

  /** Another host continued this thread: it stops here, says where it went and never pushes its ref again. */
  private standDown(taskId: string, to: MovedTo): void {
    const own = this.own(taskId)
    this.workspace.setAppState(ownKey(taskId), { ...(own ?? { tree: '', head: '', commit: '', at: 0 }), moved: to })
    this.stopSessions(taskId)
    try {
      this.agents.recordContinued(taskId, { ...to, title: this.workspace.getTask(taskId).title })
    } catch {
      // A thread with no agent has nothing to label.
    }
    this.changed()
  }

  private stopSessions(taskId: string): void {
    for (const session of this.agents.all())
      if (session.taskId === taskId && !session.parentId && ACTIVE.has(session.state)) this.agents.stop(session.id)
  }

  /** Tells every linked host where the thread is: running or not, its conversation and its last checkpoint. */
  private async share(taskId: string, running: boolean, known?: Place, saved?: OwnCheckpoint | null): Promise<void> {
    const own = saved ?? this.own(taskId)
    if (!own || own.moved || !this.links.list().length) return
    const place = known ?? (await this.place(taskId))
    if (!place) return
    const session = this.agents
      .all()
      .filter((entry) => entry.taskId === taskId && !entry.parentId)
      .at(-1)
    let prompt: string | undefined
    try {
      // The prompt only grows at the end of a turn; a turn starting sends the state alone.
      if (session && !running)
        prompt = clipText(redactSecrets(await this.agents.continuationPrompt(session.id)), PROMPT_LIMIT)
    } catch {
      prompt = undefined
    }
    const message: CopyMessage = {
      hostId: this.self.hostId,
      hostName: clipText(this.self.name(), 80),
      taskId,
      title: clipText(this.workspace.getTask(taskId).title, 200),
      running,
      at: this.now(),
      ...(prompt !== undefined ? { prompt } : {}),
      checkpoint: {
        remoteUrl: place.remoteUrl,
        repoName: place.repoName,
        branch: place.branch,
        commit: own.commit,
        at: own.at,
      },
    }
    await Promise.all(
      this.links.list().map((link) => this.links.invoke(link.id, 'hostThreads.checkpoint', [message]).catch(() => {})),
    )
  }

  /** Every minute: a running thread whose ref another host claimed stops here before it pushes again. */
  async tick(): Promise<void> {
    const running = new Set(
      this.agents
        .all()
        .filter((session) => !session.parentId && ACTIVE.has(session.state))
        .map((session) => session.taskId),
    )
    for (const taskId of running) await this.serial(taskId, () => this.verify(taskId)).catch(() => false)
  }

  /** A linked host's thread, kept only when a project here has its remote, so this host can continue it. */
  async receive(caller: { id: string }, input: unknown): Promise<{ kept: boolean }> {
    const message = copyMessage.parse(input)
    const row = this.db
      .prepare('SELECT device_id, data FROM thread_checkpoints WHERE task_id=?')
      .get(message.taskId) as { device_id: string; data: string } | undefined
    // Only the host a thread came from speaks for it.
    if (row && row.device_id !== caller.id) return { kept: false }
    const stored = row ? (JSON.parse(row.data) as StoredCopy) : null
    if (stored?.continued) return { kept: true }
    const checkpoint = message.checkpoint ?? stored?.checkpoint
    const project = checkpoint ? await this.threads.projectWithRemote(checkpoint.remoteUrl) : null
    if (!checkpoint || !project) {
      if (row) this.db.prepare('DELETE FROM thread_checkpoints WHERE task_id=?').run(message.taskId)
      return { kept: false }
    }
    const copy: StoredCopy = {
      ...message,
      prompt: message.prompt ?? stored?.prompt ?? '',
      checkpoint,
      projectId: project.projectId,
      projectName: project.name,
    }
    this.db
      .prepare(
        'INSERT INTO thread_checkpoints (task_id, host_id, device_id, data, received_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(task_id) DO UPDATE SET host_id=excluded.host_id, data=excluded.data, received_at=excluded.received_at',
      )
      .run(message.taskId, message.hostId, caller.id, JSON.stringify(copy), this.now())
    this.changed()
    return { kept: true }
  }

  private stored(taskId: string): StoredCopy | null {
    const row = this.db.prepare('SELECT data FROM thread_checkpoints WHERE task_id=?').get(taskId) as
      { data: string } | undefined
    return row ? (JSON.parse(row.data) as StoredCopy) : null
  }

  /** Other hosts' threads this host can continue, newest first; never their conversations. */
  list(): CheckpointCopy[] {
    const rows = this.db.prepare('SELECT data FROM thread_checkpoints ORDER BY received_at DESC LIMIT 200').all() as {
      data: string
    }[]
    return rows.map(({ data }) => {
      const copy = JSON.parse(data) as StoredCopy
      return {
        taskId: copy.taskId,
        hostId: copy.hostId,
        hostName: copy.hostName,
        title: copy.title,
        projectName: copy.projectName,
        running: copy.running,
        recordedAt: copy.at,
        checkpointAt: copy.checkpoint.at,
        branch: copy.checkpoint.branch,
        commit: copy.checkpoint.commit,
        ...(copy.continued ? { continuedAs: copy.continued.taskId } : {}),
      }
    })
  }

  /**
   * Continues another host's thread here from its last checkpoint: claims its ref so that host stops, opens a worktree
   * at the checkpoint with its uncommitted changes, and starts with the conversation and what was lost. A retry after a
   * thread started returns that thread.
   */
  continueHere(taskId: string): Promise<StartedThread> {
    return this.serial(`continue:${taskId}`, async () => {
      const copy = this.stored(taskId)
      if (!copy) throw new Error('This host has no checkpoint of that thread.')
      if (copy.continued)
        return { taskId: copy.continued.taskId, title: copy.title, projectName: copy.projectName } as StartedThread
      const project = await this.threads.projectWithRemote(copy.checkpoint.remoteUrl)
      const repo = project ? this.workspace.listRepositories(project.projectId) : []
      if (!project || repo.length !== 1) throw new Error(`No repository here has ${copy.checkpoint.repoName}.`)
      const root = repo[0]!.root
      const remote = await this.remoteFor(root, copy.checkpoint.remoteUrl)
      const ref = checkpointRef(taskId)
      const fetched = await fetchCheckpoint(root, remote, ref, `refs/ramu/continue/${taskId}`)
      const mark = movedTo(fetched.message)
      if (mark && mark.hostId !== this.self.hostId) throw new Error(`This thread already continued on ${mark.host}.`)
      const checkpoint = await checkpointUnder(root, fetched.commit, fetched.message)
      const claim = { hostId: this.self.hostId, host: clipText(this.self.name(), 80), taskId: '' }
      let marker = mark ? fetched.commit : null
      if (!marker) {
        const claimed = await markMoved(root, remote, ref, checkpoint, claim)
        if (claimed.outcome === 'moved')
          throw new Error(`${copy.hostName} pushed a newer checkpoint just now, so it is back. Open it there.`)
        marker = claimed.marker
      }
      const branch = await this.freeBranch(root, copy.checkpoint.branch || `ramu/${taskId.slice(0, 8)}`)
      await git(root, ['branch', branch, checkpoint])
      const started = await this.threads.startFromCheckpoint({
        projectId: project.projectId,
        repoId: repo[0]!.id,
        branch,
        title: copy.title,
        brief: checkpointBrief(copy.prompt, {
          hostName: copy.hostName,
          checkpointAt: copy.checkpoint.at,
          commit: checkpoint,
          recordedAt: copy.at,
          running: copy.running,
        }),
        from: { hostId: copy.hostId, hostName: copy.hostName, taskId },
      })
      // The marker now names the new thread, so the old host's thread links here once it returns.
      await markMoved(root, remote, ref, checkpoint, { ...claim, taskId: started.taskId }, marker).catch(() => null)
      const continued: StoredCopy = { ...copy, continued: { taskId: started.taskId, at: this.now() } }
      this.db.prepare('UPDATE thread_checkpoints SET data=? WHERE task_id=?').run(JSON.stringify(continued), taskId)
      this.changed()
      return started
    })
  }

  /** The remote of this repository that points where the checkpoint was pushed. */
  private async remoteFor(root: string, url: string): Promise<string> {
    const lines = (await git(root, ['config', '--get-regexp', '^remote\\..*\\.url$']).catch(() => '')).split('\n')
    for (const line of lines) {
      const [key, value] = line.split(/\s+/)
      if (key && value && remoteKey(value) === remoteKey(url)) return key.replace(/^remote\./, '').replace(/\.url$/, '')
    }
    throw new Error('This repository no longer has the remote the checkpoint was pushed to.')
  }

  private async freeBranch(root: string, wanted: string): Promise<string> {
    const taken = new Set(
      (
        this.db.prepare("SELECT task_branch AS branch FROM bindings WHERE mode = 'worktree'").all() as {
          branch: string
        }[]
      ).map((entry) => entry.branch),
    )
    for (let n = 1; n < 100; n++) {
      const name = n === 1 ? wanted : `${wanted}-${n}`
      if (!taken.has(name) && !(await branchExists(root, name))) return name
    }
    throw new Error('No free branch name to continue on.')
  }
}
