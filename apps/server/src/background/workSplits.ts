import { randomUUID } from 'node:crypto'
import { clipText } from '@ramu/shared/text'
import type {
  AgentSessionInfo,
  AgentSettings,
  PullRequestChecksState,
  RepositoryBinding,
  StartedThread,
  Task,
  TaskPullRequest,
} from '@ramu/shared/types'
import { NO_PROJECT } from '@ramu/shared/types'
import {
  briefsMatch,
  mergeOrder,
  observedChecks,
  sharedFiles,
  splitProblem,
  type WorkSplit,
  type WorkSplitAction,
  type WorkSplitConflict,
  type WorkSplitPart,
  type WorkSplitPartState,
} from '@ramu/shared/workCards'
import type { AgentService } from '../agent'
import { GitError, commitBranchInfo, continuationFacts, git } from '../workspace/git'
import type { Workspace } from '../workspace/workspace'
import type { ThreadService } from './threads'

/** Every split this host holds, by id, in app state. */
const KEY = 'work-splits'
/** A split stops being followed this long after it was proposed, and is forgotten after twice that. */
const FOLLOW_MS = 14 * 24 * 60 * 60_000
const BUSY = new Set(['starting', 'running', 'needs-input'])
/** The most of a part's diff of shared files its dependent part's brief carries. */
const DIFF_LIMIT = 30_000

/** What the agent asks for in one part. */
export interface SplitPartRequest {
  id: string
  title?: string
  prompt: string
  project: string
  needs?: string[]
  /** Paths whose diff the parts that need this one get; without them, its contract files (API descriptions, schemas, types). */
  shares?: string[]
}

interface StoredPart {
  id: string
  job: string
  prompt: string
  projectId: string
  needs: string[]
  shares: string[]
  taskId: string | null
  /** A running thread whose brief matches; cleared by Reply or Start anyway. */
  match: string | null
  replied?: true
  stopped?: true
  error?: string
}

/** What the host last saw of a started part's checkout. */
interface PartFacts {
  branch: string | null
  head: string | null
  /** Commits on its branch since it left its base. */
  ahead: number
  checkpoint: boolean
}

interface StoredSplit {
  id: string
  chatTaskId: string
  chatSessionId: string | null
  request: string
  settings: AgentSettings
  state: 'proposed' | 'started' | 'stopped'
  createdAt: number
  parts: StoredPart[]
  facts: Record<string, PartFacts>
  conflicts: WorkSplitConflict[]
  clean: string[]
}

/** What splits are read from and act on, on this host. */
export interface WorkSplitHost {
  workspace: Pick<Workspace, 'getTask' | 'listTasks' | 'listProjects' | 'listBindings' | 'getAppState' | 'setAppState'>
  agents: Pick<AgentService, 'list' | 'events' | 'submit' | 'interrupt' | 'workSplitShown'>
  threads: Pick<ThreadService, 'plan' | 'start' | 'movedTo'>
  /** The forge's checks on the thread's pull request, or null when it reports none. */
  checks: (task: Task) => PullRequestChecksState
  pullRequest: (task: Task) => TaskPullRequest | null
  changed: () => void
}

const titleOf = (prompt: string) => clipText(prompt.trim().split('\n')[0]!.trim() || 'New thread', 60)
const live = (part: StoredPart) => !part.replied

/**
 * Requests across projects: one card listing the parts, each with its project and the parts it builds on, with Start
 * all and Edit. The host, not a model, starts a part once the parts it needs reach their checkpoint (their branch pushed
 * with nothing left unpushed and passing checks), briefed with their diff of the shared files; it compares parallel
 * branches in one project with `git merge-tree`; and it ends with the pull requests in the order the needs give.
 */
export class WorkSplits {
  private running: Promise<void> | null = null
  /** Parts being started now, so a tick and an action never start one twice. */
  private readonly starting = new Set<string>()
  /** Merge-tree answers by the two heads compared, so an unchanged pair is not compared again. */
  private readonly compared = new Map<string, string[]>()

  constructor(private readonly host: WorkSplitHost) {}

  private all(): Record<string, StoredSplit> {
    return this.host.workspace.getAppState<Record<string, StoredSplit>>(KEY, {})
  }

  private get(id: string): StoredSplit {
    const split = this.all()[id]
    if (!split) throw new Error('That request is no longer on this host.')
    return split
  }

  /** Applies one change to a split as it is stored now, so an action and a tick never overwrite each other. */
  private update(id: string, change: (split: StoredSplit) => void): StoredSplit {
    const all = this.all()
    const split = all[id]
    if (!split) throw new Error('That request is no longer on this host.')
    change(split)
    const now = Date.now()
    const kept = Object.fromEntries(
      Object.entries(all).filter(([, entry]) => entry.id === id || now - entry.createdAt < FOLLOW_MS * 2),
    )
    this.host.workspace.setAppState(KEY, kept)
    this.host.changed()
    return split
  }

  /**
   * Ramu's chat proposes a split: each part resolved to a project before anything starts, checked against running
   * threads, and shown as one card in the chat. Nothing runs until Start all.
   */
  async propose(
    chat: { taskId: string; sessionId: string | null },
    input: { request: string; parts: SplitPartRequest[] },
    settings: AgentSettings,
    signal?: AbortSignal,
  ): Promise<WorkSplit> {
    const asked = input.parts.map((part) => ({ ...part, needs: [...new Set(part.needs ?? [])] }))
    const problem = splitProblem(asked)
    if (problem) throw new Error(problem)
    const parts: StoredPart[] = []
    for (const part of asked) {
      const [planned] = await this.host.threads.plan(
        [{ prompt: part.prompt, project: part.project }],
        null,
        settings,
        signal,
      )
      if (!planned || planned.projectId === NO_PROJECT)
        throw new Error(`Name a project for the part "${part.id}"; work with no project starts with thread_start.`)
      const job = part.title?.trim() || titleOf(part.prompt)
      parts.push({
        id: part.id,
        job,
        prompt: part.prompt,
        projectId: planned.projectId,
        needs: part.needs,
        shares: part.shares ?? [],
        taskId: null,
        match: this.matching(planned.projectId, part.prompt),
      })
    }
    return this.save(chat, input.request, parts, settings)
  }

  /**
   * Before Ramu's chat starts threads: those whose brief matches a running thread in the same project are held on one
   * card offering Reply and Start anyway, and the rest start as asked. Null when none matches.
   */
  hold(
    chat: { taskId: string; sessionId: string | null },
    entries: readonly { projectId: string; prompt: string; title?: string }[],
    settings: AgentSettings,
  ): { split: WorkSplit; held: number[] } | null {
    const held: number[] = []
    const parts: StoredPart[] = []
    entries.forEach((entry, index) => {
      if (entry.projectId === NO_PROJECT) return
      const match = this.matching(entry.projectId, entry.prompt)
      if (!match) return
      held.push(index)
      const job = entry.title?.trim() || titleOf(entry.prompt)
      parts.push({
        id: `part-${index + 1}`,
        job,
        prompt: entry.prompt,
        projectId: entry.projectId,
        needs: [],
        shares: [],
        taskId: null,
        match,
      })
    })
    if (!held.length) return null
    return { split: this.save(chat, parts[0]!.job, parts, settings), held }
  }

  private save(
    chat: { taskId: string; sessionId: string | null },
    request: string,
    parts: StoredPart[],
    settings: AgentSettings,
  ): WorkSplit {
    const split: StoredSplit = {
      id: randomUUID(),
      chatTaskId: chat.taskId,
      chatSessionId: chat.sessionId,
      request: clipText(request.replace(/\s+/g, ' ').trim(), 300),
      settings,
      state: 'proposed',
      createdAt: Date.now(),
      parts,
      facts: {},
      conflicts: [],
      clean: [],
    }
    this.host.workspace.setAppState(KEY, { ...this.all(), [split.id]: split })
    if (chat.sessionId) this.host.agents.workSplitShown(chat.sessionId, split.id)
    this.host.changed()
    return this.card(split)
  }

  /** A running thread in the project whose brief asks for the same work, or null. */
  private matching(projectId: string, prompt: string): string | null {
    for (const task of this.host.workspace.listTasks(projectId).reverse()) {
      if (task.status === 'archived') continue
      const mains = this.host.agents.list(task.id).filter((session) => !session.parentId)
      const latest = mains.at(-1)
      if (!latest || !BUSY.has(latest.state)) continue
      const first = this.host.agents.events(mains[0]!.id).find((event) => event.kind === 'user' && !event.agentId)
      const brief = first?.kind === 'user' ? first.text : ''
      if (briefsMatch(prompt, brief) || briefsMatch(prompt, task.title)) return task.id
    }
    return null
  }

  private lookup(taskId: string): Task | null {
    try {
      return this.host.workspace.getTask(this.host.threads.movedTo(taskId))
    } catch {
      return null
    }
  }

  private latest(taskId: string): AgentSessionInfo | undefined {
    return this.host.agents
      .list(taskId)
      .filter((session) => !session.parentId)
      .at(-1)
  }

  /** The split card, from the host's state with no model call. */
  read(id: string): WorkSplit {
    return this.card(this.get(id))
  }

  private stateOf(split: StoredSplit, part: StoredPart, task: Task | null): WorkSplitPartState {
    if (part.replied) return 'replied'
    if (!part.taskId) {
      if (part.error) return 'failed'
      if (split.state === 'proposed') return 'proposed'
      return split.state === 'stopped' || part.stopped ? 'stopped' : 'waiting'
    }
    if (!task) return 'stopped'
    const session = this.latest(task.id)
    if (split.facts[part.id]?.checkpoint) return 'checkpoint'
    if (!session || BUSY.has(session.state)) return task.status === 'archived' ? 'stopped' : 'running'
    if (session.state === 'failed') return 'failed'
    if (session.state === 'stopped' || task.status === 'archived') return 'stopped'
    return 'finished'
  }

  private card(split: StoredSplit): WorkSplit {
    const projects = this.host.workspace.listProjects()
    const parts = split.parts.map((part): WorkSplitPart => {
      const task = part.taskId ? this.lookup(part.taskId) : null
      const matched = part.match ? this.lookup(part.match) : null
      return {
        id: part.id,
        job: part.job,
        prompt: part.prompt,
        project: { id: part.projectId, name: projects.find((p) => p.id === part.projectId)?.name ?? part.projectId },
        needs: part.needs,
        state: this.stateOf(split, part, task),
        taskId: task?.id ?? null,
        sessionId: task ? (this.latest(task.id)?.id ?? null) : null,
        branch: split.facts[part.id]?.branch ?? null,
        pullRequest: task ? this.host.pullRequest(task) : null,
        match: matched ? { taskId: matched.id, job: matched.title } : null,
        error: part.error ?? null,
      }
    })
    const remaining = parts.filter((part) => part.state !== 'replied')
    const ids = new Set(remaining.map((part) => part.id))
    const allPulls = remaining.length > 0 && remaining.every((part) => part.pullRequest)
    const working = remaining.some((part) => ['waiting', 'running'].includes(part.state))
    return {
      id: split.id,
      request: split.request,
      state:
        split.state === 'proposed'
          ? 'proposed'
          : split.state === 'stopped'
            ? 'stopped'
            : (allPulls || !remaining.length) && !working
              ? 'done'
              : 'running',
      parts,
      conflicts: split.conflicts,
      clean: split.clean,
      mergeOrder: allPulls
        ? mergeOrder(remaining.map((part) => ({ id: part.id, needs: part.needs.filter((need) => ids.has(need)) })))
        : null,
    }
  }

  /** The split card's actions: Start all, Edit, Remove, Reply, Start anyway and Stop. */
  async act(id: string, action: WorkSplitAction): Promise<WorkSplit> {
    const part = (split: StoredSplit) => {
      if (action.kind === 'start' || (action.kind === 'stop' && !action.partId)) return null
      const found = split.parts.find((entry) => entry.id === action.partId)
      if (!found) throw new Error('That part is no longer on the card.')
      return found
    }
    const unstarted = (entry: StoredPart | null) => {
      if (!entry || entry.taskId || entry.replied)
        throw new Error('That part has already started, so it stays as it is.')
      return entry
    }
    switch (action.kind) {
      case 'start': {
        const split = this.get(id)
        if (split.state !== 'proposed') throw new Error('These parts have already started.')
        const matched = split.parts.find((entry) => live(entry) && entry.match)
        if (matched)
          throw new Error(`Choose Reply or Start anyway for "${matched.job}" first: a running thread already does it.`)
        this.update(id, (stored) => {
          stored.state = 'started'
        })
        await this.advance(id)
        break
      }
      case 'edit': {
        const split = this.get(id)
        const target = unstarted(part(split))
        let projectId = target.projectId
        if (action.projectId && action.projectId !== target.projectId) {
          const [planned] = await this.host.threads.plan(
            [{ prompt: target.prompt, project: action.projectId }],
            null,
            split.settings,
          )
          if (!planned || planned.projectId === NO_PROJECT) throw new Error('Choose a project for this part.')
          projectId = planned.projectId
        }
        const prompt = action.prompt?.trim() || target.prompt
        const job = action.job?.trim() ? clipText(action.job.trim(), 200) : target.job
        const match = this.matching(projectId, prompt)
        this.update(id, (stored) => {
          const entry = unstarted(part(stored))
          Object.assign(entry, { projectId, prompt, job, match })
        })
        break
      }
      case 'remove':
        this.update(id, (stored) => {
          const target = unstarted(part(stored))
          stored.parts = stored.parts.filter((entry) => entry !== target)
          for (const entry of stored.parts) entry.needs = entry.needs.filter((need) => need !== target.id)
          if (!stored.parts.length) stored.state = 'stopped'
        })
        break
      case 'reply': {
        const target = unstarted(part(this.get(id)))
        const into = target.match ? this.lookup(target.match) : null
        const session = into ? this.latest(into.id) : undefined
        if (!session) throw new Error('That thread is gone. Start this part instead.')
        await this.host.agents.submit(session.id, target.prompt, 'queue', [], undefined, true)
        this.update(id, (stored) => {
          const entry = unstarted(part(stored))
          entry.replied = true
          entry.match = null
          // A proposal with nothing left to start is settled by the reply.
          if (stored.state === 'proposed' && stored.parts.every((other) => other.replied)) stored.state = 'started'
        })
        break
      }
      case 'start-anyway': {
        const split = this.update(id, (stored) => {
          unstarted(part(stored)).match = null
          // A card holding one request that matched starts it at once: choosing Start anyway is choosing to start it.
          if (stored.state === 'proposed' && stored.parts.length === 1) stored.state = 'started'
        })
        if (split.state === 'started') await this.advance(id)
        break
      }
      case 'stop': {
        const split = this.get(id)
        const targets = action.partId ? [part(split)!] : split.parts
        for (const target of targets) {
          const task = target.taskId ? this.lookup(target.taskId) : null
          const session = task ? this.latest(task.id) : undefined
          if (session && BUSY.has(session.state)) await this.host.agents.interrupt(session.id)
        }
        this.update(id, (stored) => {
          if (!action.partId) stored.state = 'stopped'
          else {
            const entry = part(stored)!
            if (!entry.taskId) entry.stopped = true
          }
        })
        break
      }
    }
    return this.read(id)
  }

  /** Starts every part whose needs reached their checkpoint and that is not started, stopped or held on a match. */
  private async advance(id: string): Promise<void> {
    const split = this.get(id)
    if (split.state !== 'started') return
    const byId = new Map(split.parts.map((part) => [part.id, part]))
    for (const part of split.parts) {
      if (!live(part) || part.taskId || part.stopped || part.error || part.match) continue
      const needs = part.needs.map((need) => byId.get(need)).filter((need) => need && live(need)) as StoredPart[]
      if (!needs.every((need) => split.facts[need.id]?.checkpoint)) continue
      const key = `${id}:${part.id}`
      if (this.starting.has(key)) continue
      this.starting.add(key)
      try {
        const started = await this.startPart(split, part, needs)
        this.update(id, (stored) => {
          const entry = stored.parts.find((other) => other.id === part.id)
          if (!entry) return
          if (started.error || !started.taskId) entry.error = started.error ?? 'The thread did not start.'
          if (started.taskId) entry.taskId = started.taskId
        })
      } catch (error) {
        this.update(id, (stored) => {
          const entry = stored.parts.find((other) => other.id === part.id)
          if (entry) entry.error = error instanceof Error ? error.message : String(error)
        })
      } finally {
        this.starting.delete(key)
      }
    }
  }

  private async startPart(split: StoredSplit, part: StoredPart, needs: StoredPart[]): Promise<StartedThread> {
    const request = { prompt: part.prompt, title: part.job, project: part.projectId }
    // Each part gets its own branch, so parallel parts in one project never share a checkout.
    const planned = await this.host.threads
      .plan([{ ...request, checkout: 'worktree' }], null, split.settings)
      .catch(() => this.host.threads.plan([request], null, split.settings))
    const context = [
      `This is the part "${part.job}" of one request across projects: ${JSON.stringify(split.request)}. Push your branch, run the project's checks and open a pull request when it is done.`,
      ...(await Promise.all(needs.map((need) => this.handoff(split, need)))),
    ].join('\n\n')
    const [started] = await this.host.threads.start(planned, {
      source: { taskId: split.chatTaskId, sessionId: null },
      settings: split.settings,
      context,
      depth: 0,
      groupId: `${split.id}:${part.id}`,
    })
    if (!started) throw new Error('The thread did not start.')
    return started
  }

  /** What a dependent part's brief says of a part it needs: its branch, and its diff of the shared files. */
  private async handoff(split: StoredSplit, need: StoredPart): Promise<string> {
    const task = need.taskId ? this.lookup(need.taskId) : null
    const binding = task ? this.checkout(task.id) : null
    const branch = split.facts[need.id]?.branch
    const head = `It builds on the part "${need.job}", whose branch ${branch ?? ''} is pushed with passing checks.`
    if (!binding) return head
    try {
      const base = await this.baseOf(binding)
      const changed = (await git(binding.cwd, ['diff', '--name-only', `${base}...HEAD`])).split('\n').filter(Boolean)
      const shared = sharedFiles(changed, need.shares)
      if (!shared.length)
        return `${head} It changed ${changed.join(', ') || 'no files'}; none of them is a shared contract file.`
      const diff = await git(binding.cwd, ['diff', `${base}...HEAD`, '--', ...shared])
      return `${head} Its diff of the shared files, which this part builds on:\n\`\`\`diff\n${clipText(diff.trim(), DIFF_LIMIT)}\n\`\`\``
    } catch {
      return head
    }
  }

  private checkout(taskId: string): RepositoryBinding | null {
    return (
      this.host.workspace
        .listBindings(taskId)
        .find((binding) => !binding.folderOnly && !binding.notGit && binding.cwd) ?? null
    )
  }

  private async baseOf(binding: RepositoryBinding): Promise<string> {
    if (binding.baseRef) return binding.baseRef
    const { defaultBranch } = await commitBranchInfo(binding.cwd)
    if (!defaultBranch) throw new Error('No base branch')
    return defaultBranch
  }

  /**
   * Whether the forge's checks pass or, with none reported, the thread's own: at least one check passed by its exit
   * code after the last edit and none failed or still runs. A hidden exit status or a run of no tests proves nothing.
   */
  private checksPass(task: Task): boolean {
    const forge = this.host.checks(task)
    if (forge) return forge === 'success'
    const events = this.host.agents
      .list(task.id)
      .filter((session) => !session.parentId)
      .flatMap((session) => this.host.agents.events(session.id))
    const checks = observedChecks(events)
    return (
      checks.some((check) => check.verdict === 'passed') &&
      !checks.some((check) => check.verdict === 'failed' || check.verdict === 'running')
    )
  }

  private async factsOf(part: StoredPart): Promise<PartFacts> {
    const none: PartFacts = { branch: null, head: null, ahead: 0, checkpoint: false }
    const task = part.taskId ? this.lookup(part.taskId) : null
    const binding = task ? this.checkout(task.id) : null
    if (!task || !binding) return none
    const facts = await continuationFacts(binding.cwd).catch(() => null)
    if (!facts) return none
    const base = await this.baseOf(binding).catch(() => null)
    const ahead = base
      ? Number((await git(binding.cwd, ['rev-list', '--count', `${base}..HEAD`]).catch(() => '0')).trim()) || 0
      : 0
    const head = (await git(binding.cwd, ['rev-parse', 'HEAD']).catch(() => '')).trim() || null
    const pushed = facts.pushed && facts.unpushed === 0 && facts.dirtyFiles === 0 && ahead > 0
    return {
      branch: facts.branch || binding.taskBranch,
      head,
      ahead,
      checkpoint: pushed && this.checksPass(task),
    }
  }

  /**
   * Compares the branches of parallel parts in one project, those where neither needs the other, with
   * `git merge-tree`: the files it cannot merge are a conflict on the card, and a project where every pair merges is
   * said to be clean.
   */
  private async compare(
    split: StoredSplit,
    facts: Record<string, PartFacts>,
  ): Promise<{ conflicts: WorkSplitConflict[]; clean: string[] }> {
    const projects = this.host.workspace.listProjects()
    const needsOf = (id: string, seen = new Set<string>()): Set<string> => {
      for (const need of split.parts.find((part) => part.id === id)?.needs ?? [])
        if (!seen.has(need)) {
          seen.add(need)
          needsOf(need, seen)
        }
      return seen
    }
    const started = split.parts.filter(
      (part) => live(part) && part.taskId && facts[part.id]?.head && facts[part.id]!.ahead,
    )
    const conflicts: WorkSplitConflict[] = []
    const compared = new Set<string>()
    for (const [index, a] of started.entries())
      for (const b of started.slice(index + 1)) {
        if (a.projectId !== b.projectId || needsOf(a.id).has(b.id) || needsOf(b.id).has(a.id)) continue
        const binding = this.checkout(this.host.threads.movedTo(a.taskId!))
        if (!binding) continue
        const files = await this.mergeTree(binding.cwd, facts[a.id]!.head!, facts[b.id]!.head!)
        if (!files) continue
        const project = projects.find((entry) => entry.id === a.projectId)?.name ?? a.projectId
        compared.add(project)
        if (files.length) conflicts.push({ parts: [a.id, b.id], project, files })
      }
    const clean = [...compared].filter((project) => !conflicts.some((conflict) => conflict.project === project))
    return { conflicts, clean }
  }

  /** The files Git cannot merge between two commits, without touching any checkout; null when Git cannot tell. */
  private async mergeTree(cwd: string, a: string, b: string): Promise<string[] | null> {
    const key = `${a}:${b}`
    const known = this.compared.get(key)
    if (known) return known
    let files: string[]
    try {
      await git(cwd, ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', a, b])
      files = []
    } catch (error) {
      // Exit status 1 is a conflict: the tree, then each conflicted file.
      if (!(error instanceof GitError) || error.exitCode !== 1) return null
      files = [...new Set(error.stdout.split('\0').slice(1).filter(Boolean))]
    }
    this.compared.set(key, files)
    return files
  }

  /** Follows started splits: reads each part's checkout, compares parallel branches, and starts parts whose needs are met. */
  tick(): Promise<void> {
    this.running ??= this.follow().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async follow(): Promise<void> {
    const now = Date.now()
    for (const split of Object.values(this.all())) {
      // A split whose parts all have their pull request and stopped working has nothing left to follow.
      if (split.state !== 'started' || now - split.createdAt > FOLLOW_MS || this.card(split).state === 'done') continue
      try {
        const facts: Record<string, PartFacts> = {}
        for (const part of split.parts) if (live(part) && part.taskId) facts[part.id] = await this.factsOf(part)
        const { conflicts, clean } = await this.compare(split, facts)
        const changed =
          JSON.stringify([facts, conflicts, clean]) !== JSON.stringify([split.facts, split.conflicts, split.clean])
        if (changed)
          this.update(split.id, (stored) => {
            stored.facts = facts
            stored.conflicts = conflicts
            stored.clean = clean
          })
        await this.advance(split.id)
      } catch (error) {
        // One split's checkout that cannot be read never holds up the others.
        console.error('Request across projects:', error)
      }
    }
  }
}
