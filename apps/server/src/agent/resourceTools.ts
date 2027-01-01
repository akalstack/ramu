import { inAgentWords } from './agentWords'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  agentSafeName,
  idleAgents,
  memorySize,
  resourceReport,
  resourceThreadName,
  threadActivity,
  type HostResources,
  type ReportedThread,
  type ResourceItem,
  type ResourceReport,
  type ResourceSnapshot,
  type ThreadResources,
} from '@ramu/shared/resources'
import { parseRestarted, type ThreadServer } from '@ramu/shared/servers'
import { NO_PROJECT, type AgentSessionInfo, type Task } from '@ramu/shared/types'
import { z } from 'zod'
import type { IdleStop } from './idleAgents'

export const RESOURCES_GUIDE = `resources_status shows what Ramu's work uses on each host you can reach: memory, CPU, room for agents and who waits for it (with what it needs), Ramu's own total, idle agents and the heaviest threads. Pass detail or a threadId for each thread's processes and dev servers. resources_free stops an idle agent, a thread's dev servers, a process resources_status listed, or every idle agent. It never touches processes Ramu did not start, and a working turn stops only after the person approves.

A command that opens a desktop app or a browser (Electron, a built app, Playwright, a smoke test, a screenshot script) waits in a line of its own, usually one at a time for the whole host, and holds its place for as long as it runs: launch one app or browser for a task, reuse it for every check and screenshot, and close it as soon as you are done, since other threads' checks wait for it. Put RAMU_HEAVY=app before a script that launches one (RAMU_HEAVY=app node shots.mjs) when its name does not say so, so it waits its turn instead of starting beside another thread's app.`

const STATUS_DESCRIPTION = `What Ramu's work uses on the hosts you can reach, for questions such as "why is this thread waiting for room?" or "what is eating memory?". Each host has memory and CPU, room (how many agents may run, what takes it, and the threads waiting with why and what they need), Ramu's own total, idle agents (their memory is freed by stopping them; each starts again with its thread's next message) and the heaviest threads. A thread sees every thread on its host; a read-only thread sees itself, the threads it started or that started it, and its repository's threads, with the rest added up. Other hosts show only the threads this host started there. Pass detail true, or a threadId, for each thread's processes (kind and id) and dev servers (pid and port), which resources_free takes; buildTools are the processes a running or recent build uses, such as a Gradle daemon, and are not servers. Disk space is storage_status's. Read-only.`

const FREE_DESCRIPTION = `Free memory and processor on this host by stopping what Ramu's work holds. action idle_agents stops idle threads' agents, as Resources' Stop idle agents does (threadIds narrows it); each starts again with its thread's next message, and one whose goal carries on or that has messages queued keeps its agent. agent stops one thread's agent. servers stops the dev servers and idle build daemons a thread left running; its agent may start them again. process stops one process resources_status listed for the thread (processes[].id) or a server by its pid. A thread may stop its own processes and servers and what belongs to threads it started or follows; anything else on the host waits for the person's approval outside Full access. A read-only thread may stop only its own processes and servers. A working agent turn, and a terminal the person opened, wait for the person's approval in the same way, so in Full access name one only when you mean to stop it. Processes Ramu did not start are never touched. Reports what it stopped and the memory that freed. Disk space is freed with storage_free.`

/** How long another host may take to answer before it is reported as unreachable. */
const REMOTE_MS = 8000
const RUNNING = new Set(['starting', 'running', 'needs-input'])

type Relation = { taskId: string; relation: string }

/** What the resource tools read and stop. Each stop goes through the path the person's own Stop takes. */
/** Why a thread's agent is still running after it was asked to stop. */
const keptWhy = (result: IdleStop, threadId: string) => {
  const failure = result.failed.find((entry) => entry.taskId === threadId)
  return failure
    ? `stopping it failed: ${failure.why}`
    : 'it started working, still runs something in the background, its goal carries on or messages wait for it'
}

export interface ResourceToolDeps {
  /** `fresh` reads again rather than reuse the last few seconds' reading, so a stop's effect is measured. */
  snapshot(fresh?: boolean): Promise<ResourceSnapshot>
  host(): HostResources
  servers(): Promise<ThreadServer[]>
  stopServer(taskId: string, pid: number, port: number): Promise<void>
  stopDaemons(taskId: string): Promise<{ stopped: number; busy: number }>
  /** Stops these threads' agents where they rest with nothing waiting on them. */
  stopIdleAgents(taskIds: string[]): Promise<IdleStop>
  stopAgent(sessionId: string): Promise<void>
  stopCommand(taskId: string, id: string): void
  closeTerminal(id: string): void
  stopDevice(taskId: string): Promise<void>
  sessions(): AgentSessionInfo[]
  task(taskId: string): Task | null
  projectName(projectId: string): string | undefined
  related(taskId: string): Relation[]
  /** Whether the thread manages other threads: every main thread that is not read-only. */
  manages(taskId: string): boolean
  ownedByHost(deviceId: string, taskId: string): boolean
  hostName(): string
  remotes(): { id: string; name: string }[]
  remote(id: string, method: string, args: unknown[]): Promise<unknown>
}

const statusInput = {
  host: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('Only this host, by name; leave out for every host you can reach.'),
  threadId: z.string().trim().min(1).max(100).optional().describe('Only this thread, with its processes and servers.'),
  detail: z.boolean().default(false).describe("Every thread's processes and servers, not only the heaviest threads."),
}

const freeInput = {
  action: z.enum(['idle_agents', 'agent', 'servers', 'process']),
  threadId: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('The thread, from resources_status; required for agent, servers and process.'),
  threadIds: z
    .array(z.string().trim().min(1).max(100))
    .min(1)
    .max(50)
    .optional()
    .describe('For idle_agents: only these threads.'),
  processId: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe("For process: a processes[].id from resources_status, or a server's pid."),
}

type FreeInput = {
  action: 'idle_agents' | 'agent' | 'servers' | 'process'
  threadId?: string
  threadIds?: string[]
  processId?: string
}

/** One thing a call stopped or left, as the result names it. */
interface Stopped {
  threadId: string
  title: string
  what: string
}

/** The caller as the rules see it: its thread, whether it manages other threads, and the threads it may act on freely. */
interface Caller {
  taskId: string
  manager: boolean
  own: Set<string>
}

export class ResourceTools {
  constructor(private readonly deps: ResourceToolDeps) {}

  private safeTask(taskId: string): Task | null {
    try {
      return this.deps.task(taskId)
    } catch {
      return null
    }
  }

  private caller(taskId: string): Caller {
    const manager = this.deps.manages(taskId)
    const related = this.deps.related(taskId)
    const own = new Set(
      manager
        ? related.filter((entry) => entry.relation === 'started' || entry.relation === 'following').map((e) => e.taskId)
        : [taskId],
    )
    return { taskId, manager, own }
  }

  private about(taskId: string, thread: Pick<ThreadResources, 'taskId' | 'items'>): ReportedThread {
    const task = this.safeTask(taskId) ?? undefined
    const name = resourceThreadName(task?.title, thread)
    const project = task && task.projectId !== NO_PROJECT ? this.deps.projectName(task.projectId) : undefined
    return {
      title: agentSafeName(name.text),
      ...(project ? { project } : {}),
      activity: threadActivity(task, thread),
    }
  }

  /** Which threads the caller may see on this host: all for a managing thread; else itself, related threads and its project's. */
  private visible(taskId: string): (other: string) => boolean {
    const caller = this.caller(taskId)
    if (caller.manager) return () => true
    const related = new Set([taskId, ...this.deps.related(taskId).map((entry) => entry.taskId)])
    const projectId = this.safeTask(taskId)?.projectId
    return (other) => {
      if (related.has(other)) return true
      const project = this.safeTask(other)?.projectId
      return !!projectId && projectId !== NO_PROJECT && project === projectId
    }
  }

  private async localReport(
    see: (taskId: string) => boolean,
    current: boolean,
    options: { detail?: boolean; threadId?: string },
  ): Promise<ResourceReport> {
    const [snapshot, servers] = await Promise.all([this.deps.snapshot(), this.deps.servers().catch(() => [])])
    const host = this.deps.host()
    const byId = new Map(snapshot.threads.map((thread) => [thread.taskId, thread]))
    return resourceReport({
      host: this.deps.hostName(),
      current,
      snapshot,
      pressure: host.pressure ?? null,
      ...(host.load ? { load: host.load } : {}),
      servers,
      describe: (taskId) =>
        see(taskId) ? this.about(taskId, byId.get(taskId) ?? { taskId, items: [] as ResourceItem[] }) : null,
      ...(options.detail ? { detail: true } : {}),
      ...(options.threadId ? { threadId: options.threadId } : {}),
    })
  }

  /** resources_status for an agent on this host. */
  async status(taskId: string, options: { host?: string; threadId?: string; detail?: boolean }) {
    const wanted = options.host?.toLowerCase()
    const local = this.deps.hostName()
    const remotes = this.deps
      .remotes()
      .filter((remote) => !wanted || remote.name.toLowerCase().includes(wanted) || remote.id === options.host)
    const includeLocal = !wanted || local.toLowerCase().includes(wanted) || wanted === 'this'
    if (!includeLocal && !remotes.length)
      throw new Error(`No host you can reach is named ${options.host}. Leave host out to see every host.`)
    const hosts: unknown[] = []
    if (includeLocal) hosts.push(await this.localReport(this.visible(taskId), true, options))
    const answers = await Promise.all(
      remotes.map(async (remote) => {
        try {
          const answer = await Promise.race([
            this.deps.remote(remote.id, 'hostThreads.resources', [
              {
                ...(options.detail ? { detail: true } : {}),
                ...(options.threadId ? { threadId: options.threadId } : {}),
              },
            ]),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), REMOTE_MS).unref?.()),
          ])
          return { ...(answer as object), host: remote.name }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return {
            host: remote.name,
            unavailable: /unknown method|not allowed|may only/i.test(message)
              ? 'That host runs an older Ramu without resources_status.'
              : 'That host did not answer.',
          }
        }
      }),
    )
    hosts.push(...answers)
    const thread = options.threadId && includeLocal ? options.threadId : null
    return {
      hosts: inAgentWords(hosts),
      next: thread
        ? 'resources_free with this threadId stops its agent, servers or one of its processes.'
        : 'detail true or a threadId lists processes and servers; resources_free stops idle agents, a thread’s servers or a listed process on this host.',
    }
  }

  /** This host's report with every thread named, as a problem report keeps it. */
  diagnostic() {
    return this.localReport(() => true, true, {})
  }

  /** What a paired host may read here: the host's figures and the threads it started here, the rest added up. */
  forHost(deviceId: string, options: { detail?: boolean; threadId?: string }) {
    return this.localReport((taskId) => this.deps.ownedByHost(deviceId, taskId), false, options)
  }

  private threadBytes(snapshot: ResourceSnapshot, taskIds: Iterable<string>): number {
    const wanted = new Set(taskIds)
    return snapshot.threads.filter((thread) => wanted.has(thread.taskId)).reduce((sum, t) => sum + t.rssBytes, 0)
  }

  private title(taskId: string, snapshot: ResourceSnapshot): string {
    const thread = snapshot.threads.find((entry) => entry.taskId === taskId) ?? { taskId, items: [] }
    return this.about(taskId, thread).title
  }

  /** resources_free. `ask` shows the person one approval card and resolves false when they decline. */
  async free(
    taskId: string,
    input: FreeInput,
    ask: (detail: string, signal?: AbortSignal) => Promise<boolean>,
    signal?: AbortSignal,
  ) {
    const caller = this.caller(taskId)
    const before = await this.deps.snapshot(true)
    const stopped: Stopped[] = []
    const kept: { threadId: string; title: string; why: string }[] = []
    const approvals: string[] = []
    const work: (() => Promise<void>)[] = []
    const touched = new Set<string>()
    const target = (threadId: string | undefined) => {
      if (!threadId) throw new Error(`${input.action} needs threadId, from resources_status.`)
      if (!caller.manager && threadId !== caller.taskId)
        throw new Error(
          'A read-only thread may stop only its own processes and servers; tell the person what you found instead.',
        )
      return threadId
    }
    const needsPerson = (threadId: string) => caller.manager && !caller.own.has(threadId) && threadId !== caller.taskId
    const sessionsOf = (threadId: string) => this.deps.sessions().filter((session) => session.taskId === threadId)

    if (input.action === 'idle_agents') {
      if (!caller.manager)
        throw new Error(
          "A read-only thread does not stop other threads' idle agents. It may stop its own servers and processes.",
        )
      const idle = idleAgents(before.threads).taskIds.filter(
        (id) => id !== caller.taskId && (!input.threadIds || input.threadIds.includes(id)),
      )
      if (!idle.length) return { stopped: [], freed: '0 MB', note: 'No idle agents to stop.' }
      const others = idle.filter(needsPerson)
      if (others.length)
        approvals.push(
          `Stop the idle agents of ${others.map((id) => `"${this.title(id, before)}"`).join(', ')}; each starts again with its thread's next message.`,
        )
      work.push(async () => {
        const result = await this.deps.stopIdleAgents(idle)
        const done = new Set(result.stopped)
        for (const id of idle) {
          touched.add(id)
          if (done.has(id)) stopped.push({ threadId: id, title: this.title(id, before), what: 'agent' })
          else
            kept.push({
              threadId: id,
              title: this.title(id, before),
              why: keptWhy(result, id),
            })
        }
      })
    } else if (input.action === 'agent') {
      const threadId = target(input.threadId)
      const lead = sessionsOf(threadId).findLast((session) => !session.parentId && session.state !== 'stopped')
      if (!lead) throw new Error('That thread has no agent running.')
      if (threadId === caller.taskId) throw new Error('This is your own agent; end your turn instead.')
      const working = RUNNING.has(lead.state)
      if (working)
        approvals.push(`Stop the working agent of "${this.title(threadId, before)}" in the middle of its turn.`)
      else if (needsPerson(threadId))
        approvals.push(
          `Stop the idle agent of "${this.title(threadId, before)}"; it starts again with its next message.`,
        )
      work.push(async () => {
        touched.add(threadId)
        if (working) {
          await this.deps.stopAgent(lead.id)
          stopped.push({ threadId, title: this.title(threadId, before), what: 'agent' })
          return
        }
        const result = await this.deps.stopIdleAgents([threadId])
        if (result.stopped.includes(threadId))
          stopped.push({ threadId, title: this.title(threadId, before), what: 'agent' })
        else
          kept.push({
            threadId,
            title: this.title(threadId, before),
            why: keptWhy(result, threadId),
          })
      })
    } else if (input.action === 'servers') {
      const threadId = target(input.threadId)
      const servers = (await this.deps.servers()).filter((server) => server.taskId === threadId && !server.daemon)
      if (needsPerson(threadId))
        approvals.push(`Stop the dev servers and idle build daemons "${this.title(threadId, before)}" left running.`)
      work.push(async () => {
        touched.add(threadId)
        const title = this.title(threadId, before)
        for (const server of servers) {
          try {
            await this.deps.stopServer(threadId, server.pid, server.port)
            stopped.push({ threadId, title, what: `${agentSafeName(server.process)} on port ${server.port}` })
          } catch (error) {
            // Otherwise it stopped already, or it was one process listening on several ports.
            const why = error instanceof Error ? error.message : ''
            if (parseRestarted(why)) kept.push({ threadId, title, why })
          }
        }
        const daemons = await this.deps.stopDaemons(threadId).catch(() => ({ stopped: 0, busy: 0 }))
        if (daemons.stopped)
          stopped.push({
            threadId,
            title,
            what: `${daemons.stopped} build daemon${daemons.stopped === 1 ? '' : 's'}`,
          })
        if (daemons.busy)
          kept.push({ threadId, title, why: `${daemons.busy} build daemon${daemons.busy === 1 ? '' : 's'} mid-build` })
      })
    } else {
      const threadId = target(input.threadId)
      if (!input.processId) throw new Error('process needs processId: a processes[].id or a server pid.')
      const processId = input.processId
      const thread = before.threads.find((entry) => entry.taskId === threadId)
      const item = thread?.items.find((entry) => entry.id === processId)
      const pid = /^\d+$/.test(processId) ? Number(processId) : null
      const servers =
        !item && pid !== null
          ? (await this.deps.servers()).filter((server) => server.taskId === threadId && server.pid === pid)
          : []
      if (!item && !servers.length)
        throw new Error(
          'That is not a process Ramu started for this thread, or it has stopped. resources_status with this threadId lists them.',
        )
      const title = this.title(threadId, before)
      if (item?.kind === 'agent') {
        if (threadId === caller.taskId && !this.deps.sessions().find((s) => s.id === item.id)?.parentId)
          throw new Error('This is your own agent; end your turn instead.')
        const session = this.deps.sessions().find((entry) => entry.id === item.id)
        if (session && RUNNING.has(session.state))
          approvals.push(
            `Stop the working agent "${agentSafeName(item.name)}" of "${title}" in the middle of its turn.`,
          )
      }
      if (item?.kind === 'terminal')
        approvals.push(`Close the terminal "${agentSafeName(item.name)}" the person opened in "${title}".`)
      if (needsPerson(threadId) && !approvals.length)
        approvals.push(`Stop ${item ? agentSafeName(item.name) : `the server on pid ${pid}`} in "${title}".`)
      work.push(async () => {
        touched.add(threadId)
        if (item) {
          if (item.kind === 'agent') await this.deps.stopAgent(item.id)
          else if (item.kind === 'command') this.deps.stopCommand(threadId, item.id)
          else if (item.kind === 'terminal') this.deps.closeTerminal(item.id)
          else await this.deps.stopDevice(threadId)
          stopped.push({
            threadId,
            title,
            what: `${item.kind} ${item.kind === 'agent' ? '' : agentSafeName(item.name)}`.trim(),
          })
          return
        }
        for (const server of servers) await this.deps.stopServer(threadId, server.pid, server.port)
        stopped.push({
          threadId,
          title,
          what: `${agentSafeName(servers[0]!.process)} on port ${servers.map((s) => s.port).join(', ')}`,
        })
      })
    }

    if (approvals.length) {
      const allowed = await ask(`${approvals.join('\n')}\n\nRamu stops only what it started for these threads.`, signal)
      if (!allowed) throw new Error('The person declined. Do not stop these another way; tell them what you found.')
    }
    for (const step of work) await step()
    const after = await this.deps.snapshot(true).catch(() => before)
    const freed = Math.max(0, this.threadBytes(before, touched) - this.threadBytes(after, touched))
    return {
      stopped,
      ...(kept.length ? { kept } : {}),
      freed: memorySize(freed),
      ...(after.memory ? { free: memorySize(after.memory.availableBytes) } : {}),
    }
  }

  /** Registers both tools for one agent session; the connection, not an argument, names the calling thread. */
  register(
    server: McpServer,
    current: () => AgentSessionInfo,
    ask: (detail: string, signal?: AbortSignal) => Promise<boolean>,
  ) {
    const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
    server.registerTool(
      'resources_status',
      { description: STATUS_DESCRIPTION, inputSchema: statusInput },
      async (args) => result(await this.status(current().taskId, args)),
    )
    server.registerTool(
      'resources_free',
      { description: FREE_DESCRIPTION, inputSchema: freeInput },
      async (args, extra) => result(await this.free(current().taskId, args, ask, extra.signal)),
    )
  }
}
