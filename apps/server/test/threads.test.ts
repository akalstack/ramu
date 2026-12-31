import { listedThreads } from '@ramu/shared/doneThreads'
import type { ArchivedBy } from '@ramu/shared/archivedThreads'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentEvent,
  AgentSessionInfo,
  AgentSessionState,
  AgentSettings,
  FallbackStep,
  MessageOrigin,
  ProviderCatalog,
  UsageReading,
  ChatGoal,
} from '@ramu/shared/types'
import { modelHandle } from '@ramu/shared/chat/modelChoice'
import { currentStep } from '@ramu/shared/chat/agentActivity'
import { threadLink } from '@ramu/shared/chat/chatReferences'
import { threadChipSource } from '@ramu/shared/chat/linkChips'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { SubagentGate } from '../src/background/subagentGate'
import type { SubagentMode } from '@ramu/shared/subagents'
import type { AgentService } from '../src/agent'
import {
  ThreadService,
  type ThreadRename,
  briefOf,
  briefProblem,
  GIVEN_GOAL,
  MAX_DEPTH,
  threadMessageText,
} from '../src/background/threads'
import type { HelperSkill } from '../src/background/skillHelpers'
import { messageMode } from '../src/background/messageMode'
import { MAX_HOPS, PAIR_WAKES } from '../src/background/loopGuard'
import { soundsMidWork } from '../src/background/threadOutcome'
import { PENDING_MS, REMOTE_POLL_MS, RemoteThreads, type RemoteRequest } from '../src/background/remoteThreads'
import type { AgentHostService } from '../src/remote/agentHosts'
import type { DeviceInfo } from '../src/remote/devices'
import { isHelperThread, isReadOnlyThread } from '../src/agent/readOnlyThreads'
import { providerAdapter } from '../src/providers/adapters'
import { threadStarter } from '@ramu/shared/workThreads'
import { WorkCards } from '../src/background/workCards'
import { AdmissionQueue } from '../src/background/admission'
import { configureProviderBinaries } from '../src/providers/providerBinaries'
import { contextEntries } from '../src/workspace/chatContext'
import { isInAppChat, markConversationThread, markInAppChat, openInAppChats } from '../src/workspace/channelThreads'
import {
  instructionsBlock,
  instructionsToInherit,
  instructionsView,
  saveChatInstructions,
} from '../src/workspace/chatInstructions'
import { pauseKey } from '../src/workspace/chatPause'
import { continuedFrom } from '@ramu/shared/continuation'
import { transcriptOf } from '../src/agent/handoff'
import type { ReadJob } from '../src/agent/readQueries'
import { checkoutTurnEnded, checkoutTurnStarted } from '../src/background/checkoutWork'
import { crowdedRoom, testRoom } from './testRoom'

type Handler = (
  input: Record<string, unknown>,
  extra: { signal: AbortSignal },
) => Promise<{
  isError?: boolean
  content: { text: string }[]
}>

let db: Db, ws: Workspace, service: ThreadService
let sessions: Map<string, AgentSessionInfo>
let events: Map<string, AgentEvent[]>
let approvals: boolean[], permissionDetails: string[]
/** Set to show approvals as cards the person answers later, as the app does; each waits in `cards` for its answer. */
let cardsShow: boolean
let cards: { resolve: (allow: boolean) => void; reject: (error: Error) => void }[]
let delivered: { id: string; text: string }[]
let problems: { id: string; message: string }[]
/** The next message handed to an agent fails with this. */
let refuseNext: string | null
/** Whether agents take a message into the running turn. */
let takesMessages: boolean
/** What waits in each session's queue, where a test needs a message there. */
let waiting: Map<string, { from: MessageOrigin }[]>
let locationsAsked: { name: string; parent: string }[]
let pickedParent: string | null
let projectsFolder: string
let renames: unknown[][] = []
let createdIn: string[]
let submitted: {
  id: string
  text: string
  mode: string
  from?: MessageOrigin
  brief?: string
  attachments?: unknown
}[]
let recorded: { id: string; threads: unknown[] }[]
let archiveCards: { id: string; taskId: string; title: string; afterTurn?: boolean }[]
let doneCards: { id: string; taskId: string; title: string; afterTurn?: boolean }[]
let doneImpact: {
  commands: number
  helpers: number
  computer: boolean
  browserTabs: number
  servers: number
  turn: boolean
}
let calls: string[]
/** Runs as the service makes each call, to read what a client would see meanwhile. */
let duringCall: ((method: string) => void) | null = null
/** This host's Default access; Auto here, as on a host whose person changed it. */
let hostDefaultAccess: AgentSettings['access']
let failStart: boolean
let goals: { id: string; objective: string }[]
let goalMode: 'auto' | 'manual'
/** Goals the agent service holds, by session. */
let sessionGoals: Map<string, unknown>
/** Sessions whose goal was paused because their thread was handed to Deliver. */
let heldGoals: string[]
let api: Project, web: Project, apiRoot: string
let remote: RemoteThreads
let hostCalls: { id: string; method: string; args: unknown[]; key?: string }[]
let interrupted: string[]
/** Sessions a restart left to resume by themselves. */
let recovering: Set<string>
/** The thread service as a restarted host builds it again, on the same records. */
let restartService: () => ThreadService
let hostFails: Error | null
let startedWith: unknown[] | undefined
let advisorStep: FallbackStep | null
let checkoutDefault: 'current' | 'worktree'
const opus = {
  provider: 'claude-code',
  id: 'opus',
  name: 'Opus 5.5',
  efforts: ['low', 'medium', 'high'],
  defaultEffort: 'medium',
  isDefault: true,
} as const
const catalogs = [
  {
    provider: 'codex',
    models: [
      {
        provider: 'codex',
        id: 'gpt-5.5',
        name: 'GPT-5.5',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        isDefault: true,
      },
    ],
  },
  // A provider's error may name a login; another host must never see it.
  { provider: 'claude-code', error: 'Signed out of me@example.com', models: [{ ...opus, efforts: [...opus.efforts] }] },
] as ProviderCatalog[]
/** The person's message in the caller's turn running now, as the session store reads it; null for a turn nobody started. */
let projectLines: { id: string; taskId?: string; title?: string; moved?: number }[] = []
let personTurn: { seq: number; first: boolean } | null = null
/** Lines saying a waiting thread started by itself, by the session they were written in. */
let startedLater: { id: string; taskId: string; title: string }[] = []
let openQuestions: Map<string, unknown[]>
let questionCards: Record<string, unknown>[]
let usageReadings: UsageReading[]
/** A settings change of the person's that waits for a turn to end, by session. */
let heldSettings: Map<string, AgentSettings>
let answered: { id: string; requestId: string; answers: Record<string, string>; note?: string }[]
/** What the paired host answers about its projects and room, when a test changes it. */
let hostProjects: Record<string, unknown> | null = null
let remoteStatus: Record<string, unknown> = { state: 'running', threadId: 'far-1', title: 'Remote', project: 'jobs' }

type Project = Awaited<ReturnType<Workspace['addProjectFromFolder']>>['project']

const session = (id: string, taskId: string, settings: Partial<AgentSettings> = {}): AgentSessionInfo => {
  const info = {
    id,
    taskId,
    state: 'running',
    parentId: null,
    settings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
    covers: [],
  } as unknown as AgentSessionInfo
  sessions.set(id, info)
  events.set(id, [{ kind: 'user', text: 'Add dueDate to the API' } as AgentEvent])
  return info
}

const tools = (sessionId: string) => {
  const registered: Record<string, Handler> = {}
  service.register(
    { registerTool: (name: string, _def: unknown, handler: Handler) => (registered[name] = handler) } as never,
    sessionId,
  )
  const call = async (name: string, input: Record<string, unknown>) => {
    const out = await registered[name]!(input, { signal: new AbortController().signal })
    if (out.isError) throw new Error(out.content[0]!.text)
    return JSON.parse(out.content[0]!.text)
  }
  return { registered, call }
}

beforeEach(async () => {
  db = openDb(':memory:')
  sessions = new Map()
  openQuestions = new Map()
  waiting = new Map()
  questionCards = []
  usageReadings = []
  heldSettings = new Map()
  hostProjects = null
  answered = []
  events = new Map()
  approvals = []
  cardsShow = false
  cards = []
  delivered = []
  problems = []
  refuseNext = null
  takesMessages = true
  permissionDetails = []
  locationsAsked = []
  renames = []
  createdIn = []
  pickedParent = null
  interrupted = []
  recovering = new Set()
  submitted = []
  recorded = []
  archiveCards = []
  doneCards = []
  doneImpact = { commands: 0, helpers: 0, computer: false, browserTabs: 0, servers: 0, turn: false }
  calls = []
  duringCall = null
  hostDefaultAccess = 'auto'
  failStart = false
  goals = []
  goalMode = 'auto'
  sessionGoals = new Map()
  heldGoals = []
  advisorStep = null
  personTurn = null
  projectLines = []
  startedLater = []
  const root = mkdtempSync(join(tmpdir(), 'ramu-agent-threads-'))
  // Its own worktree folder per test: a shared one fills with leftovers until no thread name is free.
  ws = new Workspace(db, join(root, 'worktrees'))
  for (const name of ['api', 'web']) mkdirSync(join(root, name))
  apiRoot = join(root, 'api')
  const run = (...args: string[]) => execFileSync('git', args, { cwd: apiRoot })
  run('init', '-q', '-b', 'main')
  writeFileSync(join(apiRoot, 'schema.ts'), 'export const fields = []\n')
  run('add', '.')
  run('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init')
  // The person has already said where projects go, so Full access creates without asking, as on a host in use.
  projectsFolder = root
  ws.rememberProjectParent(root)
  api = (await ws.addProjectFromFolder(join(root, 'api'))).project
  web = (await ws.addProjectFromFolder(join(root, 'web'))).project
  let started = 0
  checkoutDefault = 'current'
  const agents = {
    waitingSettings: (id: string) => heldSettings.get(id) ?? null,
    get: (id: string) => {
      const found = sessions.get(id)
      if (!found) throw new Error(`Unknown session ${id}`)
      return found
    },
    list: (taskId: string) => [...sessions.values()].filter((s) => s.taskId === taskId),
    hasMain: (taskId: string) => [...sessions.values()].some((s) => s.taskId === taskId && !s.parentId),
    events: (id: string) => events.get(id) ?? [],
    eventsOfKinds: (id: string, kinds: readonly AgentEvent['kind'][]) =>
      (events.get(id) ?? []).filter((event) => kinds.includes(event.kind)),
    checkTrail: (id: string) =>
      (events.get(id) ?? []).filter((event) => event.kind === 'tool-use' || event.kind === 'tool-result'),
    readPooled: async (job: ReadJob) =>
      job.kind === 'conversation' ? transcriptOf(events.get(job.sessionId) ?? []) : [],
    personMessageThisTurn: () => personTurn,
    threadStartedLater: (id: string, thread: { taskId: string; title: string }) => startedLater.push({ id, ...thread }),
    threadQuestionShown: (id: string, card: Record<string, unknown>) => {
      questionCards.push({ id, ...card })
      events.set(id, [...(events.get(id) ?? []), { kind: 'thread-question', ...card } as AgentEvent])
    },
    launchSettings: () => ({ advisor: advisorStep !== null }),
    advisorStep: () => advisorStep,
    requestPermission: vi.fn(
      async (
        _id: string,
        _tool: string,
        detail: string,
        _signal?: AbortSignal,
        options?: { projectLocation?: { name: string; parent: string }; onShown?: (requestId: string) => void },
      ) => {
        permissionDetails.push(detail)
        if (options?.projectLocation) {
          locationsAsked.push({ ...options.projectLocation })
          // The person picks another folder on the card before creating.
          if (pickedParent) options.projectLocation.parent = pickedParent
        }
        if (cardsShow && options?.onShown) {
          const answer = new Promise<boolean>((resolve, reject) => cards.push({ resolve, reject }))
          options.onShown(`card-${cards.length}`)
          return answer
        }
        return approvals.shift() ?? false
      },
    ),
    deliverUpdate: (id: string, text: string) => delivered.push({ id, text }),
    threadsStarted: (id: string, threads: unknown[]) => recorded.push({ id, threads }),
    projectStarted: (id: string, event: object) => projectLines.push({ id, ...event }),
    threadArchived: (id: string, note: { taskId: string; title: string }) => archiveCards.push({ id, ...note }),
    threadDone: (id: string, note: { taskId: string; title: string; afterTurn?: boolean }) =>
      doneCards.push({ id, ...note }),
    interrupt: vi.fn(async (id: string) => interrupted.push(id)),
    submit: vi.fn(
      async (
        id: string,
        text: string,
        mode: string,
        attachments?: unknown,
        _reviewId?: string,
        _fromUser?: boolean,
        from?: MessageOrigin,
      ) => {
        const refusal = refuseNext
        refuseNext = null
        if (refusal) throw new Error(refusal)
        submitted.push({ id, text, mode, from, attachments })
        // As the dispatcher answers: an idle thread starts a turn, a running one takes a steer or queues it.
        return sessions.get(id)?.state !== 'running' ? 'started' : mode === 'steer' ? 'steered' : 'queued'
      },
    ),
    takesMessages: () => takesMessages,
    reportProblem: (id: string, message: string) => problems.push({ id, message }),
    // A finished report gathered for its starting thread reads here as the queued update it becomes.
    submitGathered: (id: string, text: string, from: MessageOrigin, brief: string) => {
      submitted.push({ id, text, mode: 'queue', from, brief })
      return 'queued'
    },
    gatherReports: () => {},
    analyze: vi.fn(async () => ({ message: '{"projectIds":[],"reason":""}' })),
    validateSettings: vi.fn(async (settings: AgentSettings) => {
      if (settings.provider === 'cursor') throw new Error('Not installed here')
    }),
    isRecoveryPending: (id: string) => recovering.has(id),
    providerWait: () => null,
    autoResumeOf: () => true,
    getGoal: (id: string) => sessionGoals.get(id) ?? null,
    closeGoalForDone: vi.fn((id: string) => {
      const goal = sessionGoals.get(id) as { status: string } | undefined
      if (goal && goal.status !== 'completed')
        sessionGoals.set(id, { ...goal, status: 'paused', pausedBy: 'user', closed: { at: 1, verified: false } })
    }),
    controlGoal: vi.fn((id: string, _action: string, by?: ChatGoal['resumedBy']) => {
      sessionGoals.set(id, { ...(sessionGoals.get(id) as ChatGoal), status: 'active', resumedBy: by })
    }),
    queued: (id: string) => waiting.get(id) ?? [],
    pausedMessages: () => null,
    all: () => [...sessions.values()],
    continuationPrompt: (id: string) => `Transcript of ${id}`,
    context: () => null,
    catalog: async () => catalogs,
    usage: { all: () => usageReadings },
    openQuestions: (id: string) => openQuestions.get(id) ?? [],
    replyQuestion: vi.fn((id: string, requestId: string, answers: Record<string, string>, note?: string) =>
      answered.push({ id, requestId, answers, note }),
    ),
    relocate: vi.fn(async (id: string, scope: { cwd: string }) => {
      sessions.set(id, { ...sessions.get(id)!, cwd: scope.cwd })
    }),
    folderInUse: (taskId: string) =>
      [...sessions.values()].some((s) => s.taskId === taskId && s.state !== 'idle' && s.state !== 'stopped'),
    changeFolder: vi.fn(async (id: string, place: () => { cwd: string }) => {
      sessions.set(id, { ...sessions.get(id)!, cwd: place().cwd })
      return true
    }),
    setGoal: vi.fn((id: string, objective: string) => goals.push({ id, objective })),
    goalPreferences: () => ({ mode: goalMode }),
    holdGoalForDelivery: vi.fn((id: string) => {
      heldGoals.push(id)
      const goal = sessionGoals.get(id) as { status: string } | undefined
      if (goal?.status === 'active') sessionGoals.set(id, { ...goal, status: 'paused', pausedBy: 'user' })
    }),
  } as unknown as AgentService
  const invoke = async (method: string, args: unknown[]) => {
    calls.push(method)
    duringCall?.(method)
    if (method === 'tasks.workspaceOptions')
      return {
        defaultCheckoutMode: checkoutDefault,
        worktreeUnavailable: await ws.worktreeUnavailable(args[0] as string),
      }
    if (method === 'tasks.create') return ws.createTask(args[0] as Parameters<Workspace['createTask']>[0])
    if (method === 'tasks.setup') return ws.setupTask(args[0] as string)
    if (method === 'tasks.rename') return ws.renameTask(args[0] as string, args[1] as string)
    if (method === 'tasks.archive')
      return void ws.setArchived(args[0] as string, args[1] as boolean, args[2] as ArchivedBy | undefined)
    if (method === 'tasks.done') {
      const task = ws.setDone(args[0] as string, args[1] as boolean)
      // As the host does when a thread is reopened.
      if (!args[1]) service.rejoin(args[0] as string)
      return task
    }
    if (method === 'tasks.doneImpact') return doneImpact
    if (method === 'folders.addProject') return ws.addProjectFromFolder(args[0] as string)
    if (method === 'folders.create') {
      // New projects go beside the test's own repositories, never into the real parent the service chose.
      createdIn.push(args[0] as string)
      const target = join(apiRoot, '..', args[1] as string)
      mkdirSync(target)
      return target
    }
    if (method === 'projects.folderRename') {
      const { root } = ws.getProject(args[0] as string)
      return { from: root, to: join(root!, '..', args[1] as string), problem: null }
    }
    if (method === 'projects.rename') {
      renames.push(args)
      return ws.renameProject(args[0] as string, args[1] as string)
    }
    if (method === 'folders.clone') {
      // The test clones into its own temporary folder, never the real parent the service chose.
      const [, name] = args as [string, string]
      const target = join(apiRoot, '..', name)
      execFileSync('git', ['clone', '-q', apiRoot, target])
      return target
    }
    if (method === 'settings.models.get')
      return {
        defaultSetId: 's',
        defaultStepId: 'b',
        sets: [{ id: 's', steps: [{ id: 'b', provider: 'codex', model: 'gpt-5.5', effort: 'high' }] }],
      }
    if (method === 'settings.app.get') return { defaultAutoFallback: true, defaultAccess: hostDefaultAccess }
    if (method === 'tasks.delete') return ws.deleteTask(args[0] as string, false)
    if (method === 'agent.start') {
      if (failStart) throw new Error('No login')
      const [taskId, prompt, settings] = args as [string, string, AgentSettings]
      startedWith = args.slice(3)
      const info = session(`started-${++started}`, taskId, settings)
      events.set(info.id, [{ kind: 'user', text: prompt } as AgentEvent])
      return info
    }
    throw new Error(`Unexpected ${method}`)
  }
  hostCalls = []
  hostFails = null
  const hosts = {
    list: () => [{ id: 'h1', name: 'vps', address: 'http://vps', deviceId: 'd1', expiresAt: null, addedAt: 1 }],
    find: (named: string) => (named === 'vps' ? hosts.list()[0]! : null),
    resolve: async (named: string) => hosts.find(named),
    renew: async () => {},
    invoke: async (id: string, method: string, args: unknown[], key?: string) => {
      hostCalls.push({ id, method, args, key })
      if (hostFails) throw hostFails
      if (method === 'hostThreads.start') {
        const asked = args[0] as RemoteRequest
        return [
          {
            taskId: 'far-1',
            title: asked.thread.title ?? 'Remote',
            projectName: 'jobs',
            ...(asked.model === 'nope' ? { note: '"nope" is not a model on that host. It runs gpt-5.5 instead.' } : {}),
          },
        ]
      }
      if (method === 'hostThreads.models')
        return {
          platform: 'linux',
          arch: 'x64',
          providers: [
            { provider: 'codex', models: [{ handle: 'gpt-5.5', name: 'GPT-5.5', efforts: ['high'] }], more: 0 },
          ],
        }
      if (method === 'hostThreads.status') return [remoteStatus]
      if (method === 'hostThreads.stop') return { stopped: true }
      if (method === 'hostThreads.projects' && hostProjects) return hostProjects
      if (method === 'hostThreads.projects')
        return { platform: 'linux', arch: 'x64', projects: [{ id: 'jobs', name: 'jobs', gitEmail: 'me@vps' }] }
      return { sent: true }
    },
  } as unknown as AgentHostService
  remote = new RemoteThreads(db, agents, hosts, () => {})
  service = new ThreadService(db, ws, agents, invoke, () => {}, remote)
  restartService = () => new ThreadService(db, ws, agents, invoke, () => {}, remote)
})

/** Makes the thread a chat app conversation's own thread, which still takes reports after a restart. */
/** The thread reads the last message another thread sent it, as its transcript records one. */
const takes = (sessionId: string, seq: number) => {
  const { text, from } = submitted.findLast((entry) => entry.id === sessionId)!
  says(sessionId, seq, { kind: 'user', text, from, at: Date.now() })
}
const says = (sessionId: string, seq: number, event: string | object) => {
  const { foreign_keys: keys } = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }
  db.exec('PRAGMA foreign_keys = OFF')
  db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
    sessionId,
    seq,
    JSON.stringify(typeof event === 'string' ? { kind: 'text', text: event } : event),
  )
  db.exec(`PRAGMA foreign_keys = ${keys}`)
}

const inConversation = (taskId: string) =>
  markConversationThread(
    db,
    taskId,
    { id: 'tg', name: 'Telegram' },
    { channelId: 'tg', conversationId: '1', thread: '' },
    true,
  )

const callerIn = async (
  project: Project,
  access: AgentSettings['access'] = 'full',
  mode: 'current' | 'worktree' = 'current',
) => {
  const task = await ws.createTask({ projectId: project.id, title: 'Plan the dueDate field', mode })
  return { task, session: session('caller', task.id, { access }) }
}

describe('a chat', () => {
  it('gets no tool that works on a thread’s own branch, and marks done only threads it names', async () => {
    const { task } = await callerIn(api)
    const asThread = tools('caller')
    expect(asThread.registered).toHaveProperty('thread_continue_in_worktree')
    inConversation(task.id)
    const asChat = tools('caller')
    expect(asChat.registered).not.toHaveProperty('thread_continue_in_worktree')
    expect(asChat.registered).not.toHaveProperty('review_before_pull_request')
    for (const kept of ['thread_start', 'thread_message', 'thread_status', 'thread_list'])
      expect(asChat.registered, kept).toHaveProperty(kept)
    await expect(asChat.call('thread_done', {})).rejects.toThrow('This is a project’s conversation')
  })
})

describe('Start a thread from this', () => {
  it('starts a thread in the picked project that reports back to the chat, and only from a chat', async () => {
    const { task } = await callerIn(api)
    const input = { projectId: web.id, title: 'Fix the date picker', prompt: 'The date picker shows the wrong month.' }
    await expect(service.startFromChat('caller', input, DEFAULT_AGENT_SETTINGS)).rejects.toThrow('Only a project')
    inConversation(task.id)
    const started = await service.startFromChat('caller', input, DEFAULT_AGENT_SETTINGS)
    expect(ws.getTask(started.taskId)).toMatchObject({ projectId: web.id, title: 'Fix the date picker' })
    expect(service.related(task.id)).toContainEqual({ taskId: started.taskId, relation: 'started' })
  })
})

describe('waiting for room', () => {
  it('parks a thread a paused chat starts, and starts it on Resume or when the person asks', async () => {
    await callerIn(api)
    ws.setAppState(pauseKey(sessions.get('caller')!.taskId), { at: 1 })
    const call = (prompt: string) => tools('caller').call('thread_start', { threads: [{ prompt }] })
    const first = (await call('First part')).started[0].threadId as string
    const second = (await call('Second part')).started[0].threadId as string
    expect(calls).not.toContain('agent.start')
    expect(service.startHeld(first)).toBe(true)
    await vi.waitFor(() => expect(sessions.has('started-1')).toBe(true))
    expect(sessions.get('started-1')!.taskId).toBe(first)
    service.resumeWaitingStarts()
    expect(sessions.has('started-2')).toBe(false)
    db.prepare('DELETE FROM app_state WHERE key = ?').run(pauseKey(sessions.get('caller')!.taskId))
    service.resumeWaitingStarts()
    await vi.waitFor(() => expect(sessions.has('started-2')).toBe(true))
    expect(sessions.get('started-2')!.taskId).toBe(second)
  })

  it('starts the first helper on a named model at once, holds the next, and refuses it when the plan is nearly used', async () => {
    let plan = 0
    let mode: SubagentMode = 'auto'
    let lowMemory = true
    const working = () => [...sessions.values()].filter((s) => s.id.startsWith('started-') && s.state === 'running')
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    service.subagents = new SubagentGate({
      mode: () => mode,
      asked: () => true,
      native: () => [],
      helpers: () => working().length,
      lowMemory: () => lowMemory,
      planUsed: () => plan,
      busy: () => false,
      held: () => {},
    })
    await callerIn(api)
    const call = (prompt: string) =>
      tools('caller').call('thread_start', { model: 'gpt-5.5', reportBack: true, threads: [{ prompt }] })
    await call('Review the migration')
    expect(working()).toHaveLength(1)
    const waiting = (await call('Review the tests')).started[0].threadId as string
    expect(admission.queued()).toEqual([waiting])
    lowMemory = false
    plan = 95
    await expect(call('Review the docs')).rejects.toThrow(/plan is almost used up/)
    // With subagents off a named model gets a thread of its own, which follows the threads' rules.
    mode = 'off'
    const thread = (await call('Review the README')).started[0].threadId as string
    expect(isHelperThread(db, thread)).toBe(false)
  })

  it('holds threads Ramu starts while the host is under pressure, in order, with Start now and after a restart', async () => {
    const host = crowdedRoom()
    const room = () => new AdmissionQueue({ room: host })
    const admission = room()
    service.admission = admission
    await callerIn(api)
    const call = (prompt: string) => tools('caller').call('thread_start', { threads: [{ prompt }] })
    const first = (await call('First part')).started[0].threadId as string
    const second = (await call('Second part')).started[0].threadId as string
    // Each thread exists and says it waits; neither agent has started.
    expect(calls).not.toContain('agent.start')
    expect(admission.queued()).toEqual([first, second])
    expect(ws.getAppState(`room-start:${first}`, null)).not.toBeNull()
    // Start now lets the second through at once, ahead of the first and past the pressure.
    admission.startNow(second)
    await vi.waitFor(() => expect(sessions.has('started-1')).toBe(true))
    expect(sessions.get('started-1')!.taskId).toBe(second)
    expect(ws.getAppState(`room-start:${second}`, null)).toBeNull()
    // After a restart the first takes its place in line again, and starts once there is room.
    const restarted = room()
    service.admission = restarted
    service.resumeWaitingStarts()
    expect(restarted.queued()).toEqual([first])
    host.now = null
    restarted.pump()
    await vi.waitFor(() => expect(sessions.has('started-2')).toBe(true))
    expect(sessions.get('started-2')!.taskId).toBe(first)
    expect(restarted.queued()).toEqual([])
    admission.stop()
    restarted.stop()
  })

  it('shows a started thread’s first message and how its start goes until its agent runs', async () => {
    await callerIn(api)
    const seen: { during: string; state?: string; prompt?: string; from?: string }[] = []
    const id = () => ws.listTasks().find((task) => task.title === 'Show the ETA')!.id
    const note = (during: string) => {
      const start = service.pendingStart(id())
      seen.push({
        during,
        state: start?.state,
        prompt: start?.prompt.slice(0, 12),
        from: start?.from?.kind,
      })
    }
    duringCall = (method) => {
      if (method === 'tasks.setup' || method === 'agent.start') note(method)
    }
    approvals.push(true)
    const out = await tools('caller').call('thread_start', {
      threads: [{ title: 'Show the ETA', prompt: 'Show the ETA on the order page', mode: 'worktree' }],
    })
    expect(seen).toEqual([
      { during: 'tasks.setup', state: 'setting-up', prompt: 'Show the ETA', from: 'thread-message' },
      { during: 'agent.start', state: 'starting', prompt: expect.any(String), from: 'thread-message' },
    ])
    expect(service.pendingStart(out.started[0].threadId)).toBeNull()
  })

  it('keeps the first message of a started thread whose agent could not start, with why', async () => {
    await callerIn(api)
    failStart = true
    await tools('caller').call('thread_start', { threads: [{ title: 'Show the ETA', prompt: 'Show the ETA' }] })
    const { id } = ws.listTasks().find((task) => task.title === 'Show the ETA')!
    expect(service.pendingStart(id)).toBeNull()
    expect(service.parked(id)).toMatchObject({
      prompt: expect.stringContaining('Show the ETA'),
      waiting: { kind: 'stopped', reason: 'No login' },
    })
  })

  it('keeps a stopped waiting thread out of the line, says so, and puts it back only when the person asks', async () => {
    const room = () => new AdmissionQueue({ room: crowdedRoom() })
    const admission = room()
    service.admission = admission
    await callerIn(api)
    const call = (prompt: string) => tools('caller').call('thread_start', { threads: [{ prompt }] })
    const first = (await call('First part')).started[0].threadId as string
    const second = (await call('Second part')).started[0].threadId as string
    await expect(service.stopStarted([first], false)).resolves.toEqual({ stopped: 1 })
    expect(admission.queued()).toEqual([second])
    expect(service.startStopped(first)).toBe(true)
    expect(service.parked(first)!.waiting).toEqual({ kind: 'stopped' })
    expect(JSON.stringify(await tools('caller').call('thread_status', { threadId: first }))).toContain(
      'out of the line',
    )
    expect(await tools('caller').call('thread_message', { threadId: first, text: 'Any news?' })).toMatchObject({
      queued: false,
      note: expect.stringContaining('state queue'),
    })
    // A restart puts the others back in line, not the stopped one.
    const restarted = room()
    service.admission = restarted
    service.resumeWaitingStarts()
    expect(restarted.queued()).toEqual([second])
    // Never on the agent's own initiative.
    const queue = () => tools('caller').call('thread_update', { threadId: first, state: 'queue' })
    await expect(queue()).rejects.toThrow(/person stopped it/i)
    personTurn = { seq: 3, first: false }
    expect(await queue()).toMatchObject({ changed: ['state'] })
    // It takes its old place.
    expect(restarted.queued()).toEqual([first, second])
    expect(service.parked(first)).toMatchObject({ waiting: { kind: 'room' }, messages: [{ text: 'Any news?' }] })
    expect(service.startStopped(first)).toBe(false)
    // Start now on a stopped one does the same, then starts it.
    await service.stopStarted([first], false)
    expect(service.requeue(first)).toBe(true)
    expect(restarted.startNow(first)).toBe(true)
    await vi.waitFor(() => expect(sessions.has('started-1')).toBe(true))
    expect(sessions.get('started-1')!.taskId).toBe(first)
    admission.stop()
    restarted.stop()
  })

  it('queues again a thread an earlier release took out of the line without saying so', async () => {
    const room = () => new AdmissionQueue({ room: crowdedRoom() })
    const admission = room()
    service.admission = admission
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Stranded' }] })
    const id = out.started[0].threadId as string
    // What its Stop on the parent did: out of the line, with nothing saying so.
    admission.leave(id)
    const restarted = room()
    service.admission = restarted
    service.resumeWaitingStarts()
    expect(restarted.queued()).toEqual([id])
    admission.stop()
    restarted.stop()
  })

  it('tells the asking agent a waiting thread starts by itself, keeps a message for its brief, and starts only one agent however often Start now is pressed', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Wait for room' }] })
    const id = out.started[0].threadId as string
    expect(out.started[0].note).toContain('starts by itself')
    expect(out.started[0].note).toMatch(/1st in line, because the host is low on memory/)
    // A message meanwhile waits with its brief.
    expect(await tools('caller').call('thread_message', { threadId: id, text: 'Any news?' })).toMatchObject({
      queued: true,
    })
    expect(admission.startNow(id)).toBe(true)
    await vi.waitFor(() => expect(sessions.has('started-1')).toBe(true))
    // Its agent starts with its first message, and the one that waited follows as the caller's own.
    expect((events.get('started-1')![0] as { text: string }).text).toMatch(/^Wait for room/)
    await vi.waitFor(() =>
      expect(submitted.find((entry) => entry.id === 'started-1')).toMatchObject({
        text: expect.stringContaining('Any news?'),
        from: { kind: 'thread-message', title: 'Plan the dueDate field' },
      }),
    )
    // Pressed again, from a card read before it started: the thread already has its agent.
    expect(admission.startNow(id)).toBe(false)
    expect(admission.waiting(id)).toBe(false)
    expect(calls.filter((call) => call === 'agent.start')).toHaveLength(1)
    admission.stop()
  })
  it('lets the starting thread change a waiting thread with thread_update: brief, title, place in line, then cancel', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    await callerIn(api)
    const call = (prompt: string) => tools('caller').call('thread_start', { threads: [{ prompt }] })
    const first = (await call('First part')).started[0].threadId as string
    const second = (await call('Second part')).started[0].threadId as string
    const out = await tools('caller').call('thread_update', {
      threadId: second,
      brief: 'Second part, in integer cents',
      title: 'Cents',
      priority: 'front',
    })
    expect(out).toMatchObject({ changed: ['brief', 'priority', 'title'], title: 'Cents' })
    expect(service.parked(second)).toMatchObject({ prompt: 'Second part, in integer cents' })
    expect(admission.queued()).toEqual([second, first])
    expect(ws.getTask(second).title).toBe('Cents')
    // The model the person picked while it waits is theirs: an agent's later change does not replace it.
    const settings = { ...service.parked(second)!.settings, model: 'picked-model' }
    service.editParked(second, { settings }, true)
    const kept = await tools('caller').call('thread_update', { threadId: second, effort: 'high' })
    expect(JSON.stringify(kept)).toContain('keeps their choice')
    expect(service.parked(second)!.settings).toEqual(settings)
    expect(await tools('caller').call('thread_update', { threadId: second, state: 'cancel' })).toMatchObject({
      changed: ['state'],
    })
    expect(ws.getTask(second).doneAt).toBeTruthy()
    admission.stop()
  })
  it('renames a thread or project the person names, tells the conversation once, and can be undone', async () => {
    const renames: ThreadRename[] = []
    service.threadRenamed = (_id, renamed) => renames.push(renamed)
    const { task: own } = await callerIn(api)
    const helper = await ws.createTask({ projectId: api.id, title: 'Helper', mode: 'current' })
    ws.setGeneratedTitle(helper.id, 'Automatic name')
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Shop', mode: 'current' })
    markInAppChat(db, chat.id, 'Shop')
    const rename = (threadId: string | undefined, title: string) =>
      tools('caller').call('thread_update', { ...(threadId ? { threadId } : {}), title })

    expect(await rename(undefined, 'Due dates')).toMatchObject({ changed: ['title'], title: 'Due dates' })
    expect(ws.getTask(own.id).title).toBe('Due dates')
    expect(await rename(helper.id, 'Checkout tests')).toMatchObject({ changed: ['title'] })
    expect(await rename('Shop', 'Shop launch')).toMatchObject({ threadId: chat.id, title: 'Shop launch' })
    // The same name again changes nothing and says nothing.
    expect(await rename(helper.id, 'Checkout tests')).toMatchObject({ changed: [] })
    expect(renames.map(({ of, before, name, source }) => [of, before, name, source])).toEqual([
      ['thread', 'Plan the dueDate field', 'Due dates', expect.any(String)],
      ['thread', 'Automatic name', 'Checkout tests', 'ai'],
      ['project', 'Shop', 'Shop launch', expect.any(String)],
    ])

    // A chosen name: automatic naming leaves it alone until Undo makes the old, automatic one current again.
    expect(ws.setGeneratedTitle(helper.id, 'Newer automatic name').title).toBe('Checkout tests')
    expect(() => ws.undoRename(helper.id, 'Automatic name', 'ai', 'Another name')).toThrow('renamed again')
    expect(ws.undoRename(helper.id, 'Automatic name', 'ai', 'Checkout tests').title).toBe('Automatic name')
    expect(ws.titleSource(helper.id)).toBe('ai')
    expect(ws.setGeneratedTitle(helper.id, 'Newer automatic name').title).toBe('Newer automatic name')
  })
  it('asks which thread is meant when several share the name, and renames none', async () => {
    await callerIn(api)
    const twins = [
      await ws.createTask({ projectId: api.id, title: 'Twin', mode: 'current' }),
      await ws.createTask({ projectId: web.id, title: 'Twin', mode: 'current' }),
    ]
    await expect(tools('caller').call('thread_update', { threadId: 'twin', title: 'One' })).rejects.toThrow(
      /2 threads here are named "twin".*Ask the person/,
    )
    expect(twins.map(({ id }) => ws.getTask(id).title)).toEqual(['Twin', 'Twin'])
  })
  it('lets a thread another one started rename a thread elsewhere only when the person asks it', async () => {
    const { task: own } = await callerIn(api)
    const starter = await ws.createTask({ projectId: web.id, title: 'Starter', mode: 'current' })
    db.prepare(
      'INSERT INTO thread_links (id, group_id, source_task_id, source_session_id, target_task_id, depth, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('link', 'group', starter.id, null, own.id, 1, Date.now())
    const other = await ws.createTask({ projectId: web.id, title: 'Elsewhere', mode: 'current' })
    const rename = (more = {}) =>
      tools('caller').call('thread_update', { threadId: other.id, title: 'Renamed', ...more })
    personTurn = null
    await expect(rename()).rejects.toThrow('may rename only itself')
    personTurn = { seq: 1, first: false }
    await expect(rename({ state: 'done' })).rejects.toThrow('may change only itself')
    expect(ws.getTask(other.id).title).toBe('Elsewhere')
    expect(await rename()).toMatchObject({ changed: ['title'] })
  })
  it('lets the person read and edit a parked brief, queue messages and move it up, and its agent starts with all of it', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    await callerIn(api)
    const call = (prompt: string) => tools('caller').call('thread_start', { threads: [{ prompt }] })
    const first = (await call('First part')).started[0].threadId as string
    const second = (await call('Second part')).started[0].threadId as string
    const third = (await call('Fix cart rounding')).started[0].threadId as string
    expect(service.parked(third)).toMatchObject({
      prompt: expect.stringContaining('Fix cart rounding'),
      messages: [],
      waiting: { kind: 'room', position: 3 },
    })
    // Ramu's chat and the starting thread read its place in line.
    const status = await tools('caller').call('thread_status', { threadId: third })
    expect(JSON.stringify(status)).toContain('3rd in line')
    // The person rewrites the brief and picks another model and access while it waits.
    const settings = {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'codex' as const,
      model: 'gpt-5.5',
      access: 'edits' as const,
    }
    service.editParked(third, { prompt: 'Fix cart rounding in integer cents', settings })
    // A message from the person and one from the agent wait with it, shown as queued.
    service.queueParked(third, 'Also cover discounts.')
    const sent = await tools('caller').call('thread_message', { threadId: third, text: 'The API now returns cents.' })
    expect(sent).toMatchObject({ queued: true, note: expect.stringContaining('Added to its brief') })
    service.queueParked(third, 'Never mind this one.')
    service.unqueueParked(third, 2)
    expect(service.parked(third)).toMatchObject({
      prompt: 'Fix cart rounding in integer cents',
      settings: { provider: 'codex', model: 'gpt-5.5', access: 'edits' },
      messages: [{ text: 'Also cover discounts.' }, { text: 'The API now returns cents.', from: expect.any(String) }],
    })
    // Move to front, and the place holds after a restart.
    expect(service.moveParked(third, 'front')).toBe(true)
    expect(admission.queued()).toEqual([third, first, second])
    expect(service.moveParked(third, 'up')).toBe(false)
    const restarted = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = restarted
    service.resumeWaitingStarts()
    expect(restarted.queued()).toEqual([third, first, second])
    // Cancel (marked done) leaves the line; Undo puts it back in its place.
    ws.setDone(third, true)
    restarted.leave(third)
    expect(restarted.queued()).toEqual([first, second])
    ws.setDone(third, false)
    service.rejoin(third)
    expect(restarted.queued()).toEqual([third, first, second])
    // Its agent starts with the edited brief, the settings picked and every message, in order.
    restarted.startNow(third)
    await vi.waitFor(() => expect(sessions.has('started-1')).toBe(true))
    const agent = sessions.get('started-1')!
    expect(agent.taskId).toBe(third)
    expect(agent.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', access: 'edits' })
    const text = (events.get('started-1')![0] as { text: string }).text
    expect(text).toMatch(/^Fix cart rounding in integer cents/)
    // Each message that waited follows in order under who sent it: the person's as theirs, the agent's as its thread's.
    await vi.waitFor(() => expect(submitted.filter((entry) => entry.id === 'started-1')).toHaveLength(2))
    const followed = submitted.filter((entry) => entry.id === 'started-1')
    expect(followed[0]).toMatchObject({ text: 'Also cover discounts.' })
    expect(followed[0]!.from).toBeUndefined()
    expect(followed[1]).toMatchObject({ text: expect.stringContaining('The API now returns cents.') })
    expect(followed[1]!.from).toMatchObject({ kind: 'thread-message' })
    expect(followed.map((entry) => entry.text).join('\n')).not.toContain('Never mind this one.')
    expect(service.parked(third)).toBeNull()
    expect(() => service.queueParked(third, 'Too late')).toThrow(/has started/)
    admission.stop()
    restarted.stop()
  })

  it('hands the messages that waited to the turn it starts with, and tells the sender of one it could not hand over', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    await callerIn(api)
    const id = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Write payment tests' }] })).started[0]
      .threadId as string
    await tools('caller').call('thread_message', { threadId: id, text: 'Cover refunds.' })
    await tools('caller').call('thread_message', { threadId: id, text: 'And discounts.' })
    refuseNext = 'Provider switch in progress.'
    admission.startNow(id)
    await vi.waitFor(() => expect(submitted.filter((entry) => entry.id === 'started-1')).toHaveLength(1))
    // Behind the first turn, a goal that runs for hours would never read it.
    expect(submitted.at(-1)).toMatchObject({ text: expect.stringContaining('And discounts.'), mode: 'steer' })
    expect(delivered).toEqual([
      { id: 'caller', text: expect.stringMatching(/could not be delivered.*Cover refunds\./) },
    ])
    expect(problems).toEqual([{ id: 'started-1', message: expect.stringContaining('Cover refunds.') }])
    admission.stop()
  })

  it('keeps the first turn of an agent that would have to stop for a waiting message', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    takesMessages = false
    await callerIn(api)
    const id = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Write payment tests' }] })).started[0]
      .threadId as string
    service.queueParked(id, 'Cover refunds.')
    admission.startNow(id)
    await vi.waitFor(() => expect(submitted).toMatchObject([{ id: 'started-1', mode: 'queue' }]))
    admission.stop()
  })

  it('keeps the files of waiting messages over a restart, drops removed ones and sends the rest when it starts', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    const stored = (id: string) => ({ id, name: `${id}.txt`, size: 1, mimeType: 'text/plain', path: `/store/${id}` })
    const resolve = (ids: string[]) =>
      ids.map((id) => {
        if (id === 'gone') throw new Error('This attachment is unavailable or changed.')
        return stored(id)
      })
    service.admission = admission
    service.resolveAttachments = resolve
    await callerIn(api)
    const id = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Write payment tests' }] })).started[0]
      .threadId as string
    expect(() => service.queueParked(id, '')).toThrow(/text or a file/)
    expect(() => service.queueParked(id, 'See this', ['gone'])).toThrow(/unavailable/)
    service.editParked(id, { attachments: ['brief', 'extra'] })
    service.editParked(id, { attachments: ['brief'] })
    service.queueParked(id, '', ['photo'])
    service.queueParked(id, 'Never mind.', ['dropped'])
    service.unqueueParked(id, 1)

    service = restartService()
    service.admission = admission
    service.resolveAttachments = resolve
    expect(service.parked(id)).toMatchObject({
      takesFiles: true,
      attachments: [{ id: 'brief' }],
      messages: [{ text: '', attachments: [{ id: 'photo' }] }],
    })
    // A message that is its files alone can lose its words, never both.
    expect(() => service.editParked(id, { prompt: '', attachments: [] })).toThrow(/text or a file/)

    const session = await service.startParked(id, '', ['late'])
    expect(startedWith![0]).toEqual(['brief'])
    await vi.waitFor(() => expect(submitted.filter((entry) => entry.id === session!.id)).toHaveLength(2))
    expect(submitted.filter((entry) => entry.id === session!.id).map((entry) => entry.attachments)).toEqual([
      [stored('photo')],
      [stored('late')],
    ])
    admission.stop()
  })

  it('starts a parked thread with its brief when an older app sends it a message, instead of losing the brief', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    await callerIn(api)
    const id = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Write payment tests' }] })).started[0]
      .threadId as string
    const session = await service.startParked(id, 'Cover refunds too.')
    expect(session!.taskId).toBe(id)
    expect((events.get(session!.id)![0] as { text: string }).text).toMatch(/^Write payment tests/)
    // The person's message follows the first as their own.
    await vi.waitFor(() =>
      expect(submitted.find((entry) => entry.id === session!.id)).toMatchObject({ text: 'Cover refunds too.' }),
    )
    expect(submitted.find((entry) => entry.id === session!.id)!.from).toBeUndefined()
    expect(admission.waiting(id)).toBe(false)
    expect(service.startParked(id, 'again')).toBeNull()
    admission.stop()
  })
})

it('starts on the next login that is on when its own was turned off while it waited', async () => {
  const admission = new AdmissionQueue({ room: crowdedRoom() })
  service.admission = admission
  await callerIn(api)
  const id = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Write payment tests' }] })).started[0]
    .threadId as string
  service.editParked(id, { settings: { ...service.parked(id)!.settings, provider: 'codex', accountId: 'work' } }, true)
  const work = (enabled: boolean) =>
    configureProviderBinaries({
      codex: { binary: '', accountId: 'default', accounts: [{ id: 'work', name: 'Work', enabled }] },
    })
  try {
    work(false)
    const session = await service.startParked(id, '')
    expect(session!.settings).toMatchObject({ provider: 'codex', accountId: 'default' })
  } finally {
    configureProviderBinaries({})
    admission.stop()
  }
})

describe('starts the person asked for', () => {
  const full = () => {
    const admission = new AdmissionQueue({ room: testRoom({ why: 'processor' }) })
    service.admission = admission
    return admission
  }

  it('starts what the person asked for at once while there is room, and says why and where the rest wait', async () => {
    const room = testRoom()
    // The first start fills what the worktrees' disk had left.
    room.take = () => void (room.now = { why: 'disk', disk: 'Drive' })
    const admission = new AdmissionQueue({ room })
    service.admission = admission
    // The caller works in its own worktree, so the threads it starts may use the project's checkout.
    await callerIn(api, 'full', 'worktree')
    personTurn = { seq: 3, first: false }
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Fix the waiting for room feature' }, { prompt: 'Explain the resources panel' }],
    })
    expect(out.started[0].note).toBeUndefined()
    expect(calls.filter((call) => call === 'agent.start')).toHaveLength(1)
    // The second one is told to the caller as waiting, with its place in line and why.
    expect(admission.queued()).toEqual([out.started[1].threadId])
    expect(out.started[1].note).toContain('Tell the person it is waiting and its place in line')
    expect(out.started[1].note).toContain('1st in line, because the disk Drive is nearly full')
    admission.stop()
  })

  it('holds a requested thread while memory is low, ahead of unattended work, and says when it started', async () => {
    const room = crowdedRoom()
    // Just recovered: one goes through, the next a while later.
    room.take = () => void (room.apart = 'memory')
    const admission = new AdmissionQueue({ room })
    service.admission = admission
    await callerIn(api)
    const routine = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Unattended part' }] }))
      .started[0].threadId as string
    personTurn = { seq: 3, first: false }
    const asked = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Blank conversation view' }] }))
      .started[0].threadId as string
    expect(admission.queued()).toEqual([asked, routine])
    expect(admission.waitOf(asked)).toMatchObject({ position: 1, why: 'memory' })
    // Memory recovers: the requested thread starts by itself and the caller gets one line; the other still waits.
    room.now = null
    admission.pump()
    await vi.waitFor(() => expect(sessions.has('started-1')).toBe(true))
    expect(sessions.get('started-1')!.taskId).toBe(asked)
    await vi.waitFor(() => expect(startedLater).toEqual([{ id: 'caller', taskId: asked, title: expect.any(String) }]))
    expect(admission.queued()).toEqual([routine])
    // Start now on the other is the person's own doing, so no line is written for it.
    admission.startNow(routine)
    await vi.waitFor(() => expect(sessions.has('started-2')).toBe(true))
    expect(startedLater).toHaveLength(1)
    admission.stop()
  })

  it('keeps a thread that waits for room in the thread list a link looks it up in', async () => {
    const admission = full()
    await callerIn(api)
    personTurn = null
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Carry on with the next part' }] })
    const taskId = out.started[0].threadId as string
    expect(admission.queued()).toEqual([taskId])
    const listed = listedThreads(ws.listTasks(), { recentDone: 0, keep: [taskId] })
    expect(listed.map((task) => task.id)).toContain(taskId)
    admission.stop()
  })

  it('holds a thread the caller starts in a turn nobody started just now, such as a goal continuation', async () => {
    const admission = full()
    await callerIn(api)
    personTurn = null
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Carry on with the next part' }] })
    expect(out.started[0].note).toContain('waits for room')
    expect(calls).not.toContain('agent.start')
    expect(admission.queued()).toEqual([out.started[0].threadId])
    admission.stop()
  })

  it('holds starts from the brief a thread was started with, which nobody wrote just now', async () => {
    const admission = new AdmissionQueue({ room: testRoom({ why: 'processor' }) })
    service.admission = admission
    const { task } = await callerIn(api, 'full', 'worktree')
    db.prepare(
      'INSERT INTO thread_links (id, group_id, source_task_id, source_session_id, target_task_id, depth, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('link', 'group', null, null, task.id, 1, Date.now())
    personTurn = { seq: 1, first: true }
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Split this further' }] })
    expect(out.started[0].note).toContain('waits for room')
    expect(calls).not.toContain('agent.start')
    // The person writing to that thread afterwards is their own request again.
    personTurn = { seq: 9, first: false }
    const asked = await tools('caller').call('thread_start', { threads: [{ prompt: 'Now do this' }] })
    // It goes before what nobody asked for just now.
    expect(admission.queued()).toEqual([asked.started[0].threadId, out.started[0].threadId])
    admission.stop()
  })
  it('names a paired host with room and the same project for a thread that waits here, without starting there', async () => {
    const admission = full()
    await callerIn(api)
    personTurn = null
    hostProjects = { platform: 'linux', arch: 'x64', projects: [{ id: 'p9', name: 'API' }], room: 3 }
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Carry on with the next part' }] })
    expect(out.started[0].note).toContain('vps has room for 3 now and has API')
    expect(hostCalls.some((call) => call.method === 'hostThreads.start')).toBe(false)
    // A host with no room, or one that does not say, is not named.
    hostProjects = { platform: 'linux', arch: 'x64', projects: [{ id: 'p9', name: 'api' }], room: 0 }
    const full2 = await tools('caller').call('thread_start', { threads: [{ prompt: 'And the part after' }] })
    expect(full2.started[0].note).not.toContain('vps')
    admission.stop()
  })
})

describe('quiet threads', () => {
  it('are looked for on the host’s thread tick', async () => {
    const scan = vi.spyOn(service.quiet, 'scan')
    await service.tick()
    expect(scan).toHaveBeenCalled()
  })
})

describe('waitsOnOthers', () => {
  const make = (title: string) => ws.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
  const link = (source: string, target: string) =>
    db
      .prepare(
        'INSERT INTO thread_links (id, group_id, source_task_id, source_session_id, target_task_id, depth, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(`${source}:${target}`, 'g', source, null, target, 1, Date.now())

  it('is true once a thread started a thread, so its turns keep the hour-long cache', async () => {
    const [starter, child, plain] = await Promise.all([make('S'), make('C'), make('P')])
    link(starter.id, child.id)
    expect(service.waitsOnOthers(starter.id)).toBe(true)
    expect(service.waitsOnOthers(child.id)).toBe(false)
    expect(service.waitsOnOthers(plain.id)).toBe(false)
  })

  it('awaits a report until a started thread has sent its final one', async () => {
    const { task } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    expect(service.awaitsReports(task.id)).toBe(true)
    expect(service.waitedOn().get(task.id)).toEqual([expect.objectContaining({ reported: false })])
    // The person stops it: its final report is in, so nothing is left to wait for.
    sessions.get('started-1')!.state = 'stopped'
    await service.tick()
    expect(service.awaitsReports(task.id)).toBe(false)
  })

  it('awaits another report once the starter gives a reported thread more work', async () => {
    const { task } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    const record = (seq: number, event: object) =>
      db
        .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
        .run(child.id, seq, JSON.stringify(event))
    record(1, { kind: 'text', text: 'Written.' })
    await service.tick()
    expect(service.awaitsReports(task.id)).toBe(false)
    // It closed itself once it reported; more work from its starter opens it again.
    await tools('caller').call('thread_message', { threadId: child.taskId, text: 'Add a test' })
    child.state = 'running'
    record(2, { kind: 'user', text: 'Add a test', from: { kind: 'thread-message', taskId: task.id, title: 'T' } })
    expect(service.awaitsReports(task.id)).toBe(true)
  })
})

describe('thread_start', () => {
  it('starts one thread in its own project at once in Full access and links both threads', async () => {
    const { task } = await callerIn(api)
    const { call } = tools('caller')
    const out = await call('thread_start', { threads: [{ prompt: 'Write the migration for dueDate' }] })
    expect(permissionDetails).toEqual([])
    expect(out.started).toHaveLength(1)
    const started = ws.getTask(out.started[0].threadId)
    expect(started.projectId).toBe(api.id)
    expect(started.title).toBe('Write the migration for dueDate')
    expect(started.startedFrom).toEqual({
      groupId: expect.any(String),
      taskId: task.id,
      title: task.title,
    })
    expect(ws.getTask(task.id).startedFrom).toBeUndefined()
    expect(recorded).toEqual([{ id: 'caller', threads: [expect.objectContaining({ taskId: started.id })] }])
  })

  it('gives a started thread its goal, ignoring a check an older agent asks for', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Fix the billing tests', goal: 'The billing tests pass', checkWith: 'test' }],
    })
    expect(goals.at(-1)).toEqual({ id: 'started-1', objective: 'The billing tests pass' })
  })

  it('tells a thread given a goal that it has one, so it does not set its own', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [
        { prompt: 'Fix the billing tests', goal: 'The billing tests pass' },
        { prompt: 'Explain the billing tests' },
      ],
    })
    const brief = (taskId: string) =>
      (events.get([...sessions.values()].find((s) => s.taskId === taskId)!.id)![0] as { text: string }).text
    expect(brief(out.started[0].threadId)).toContain(GIVEN_GOAL)
    expect(brief(out.started[1].threadId)).not.toContain(GIVEN_GOAL)
    goalMode = 'manual'
    const manual = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Fix the login tests', goal: 'The login tests pass' }],
    })
    expect(brief(manual.started[0].threadId)).not.toContain(GIVEN_GOAL)
  })

  it('starts the thread without a goal when goals are left to the person', async () => {
    await callerIn(api)
    vi.mocked((service as unknown as { agents: AgentService }).agents.setGoal).mockImplementationOnce(() => {
      throw new Error('Goals are manual on this host')
    })
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Fix the billing tests', goal: 'The billing tests pass' }],
    })
    expect(out.started[0].error).toBeUndefined()
    expect(goals).toEqual([])
  })

  it('starts in another project at once, and asks first where the person set that project to ask', async () => {
    await callerIn(api, 'edits')
    const { call } = tools('caller')
    const out = await call('thread_start', { threads: [{ prompt: 'Show dueDate', repository: 'web' }] })
    expect(permissionDetails).toEqual([])
    expect(ws.getTask(out.started[0].threadId).projectId).toBe(web.id)
    ws.setAppState('app-preferences', { autonomy: { [web.id]: { threads: 'ask' } } })
    const declined = await call('thread_start', { threads: [{ prompt: 'Show the due date badge', repository: 'web' }] })
    expect(declined).toMatchObject({ started: [], declined: true })
    expect(permissionDetails[0]).toContain('web')
    expect(ws.listTasks(web.id).filter((task) => !task.doneAt)).toHaveLength(1)
  })

  it('starts several threads at once outside Full access, as one group', async () => {
    await callerIn(api, 'auto')
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'API part' }, { prompt: 'Web part', repository: web.id }],
    })
    expect(permissionDetails).toEqual([])
    expect(out.started).toHaveLength(2)
    const [first, second] = out.started.map((entry: { threadId: string }) => ws.getTask(entry.threadId))
    expect(first.startedFrom.taskId).toBe(second.startedFrom.taskId)
  })

  it('runs a thread on the model its brief names with @, and leaves an unknown @ as text', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [
        { prompt: `@${modelHandle(opus)}\nReview the dueDate migration`, readOnly: true },
        { prompt: '@nobody please look at the API part' },
      ],
      // Opus is on the caller's own provider: kept a thread here rather than its sub-agent.
      subagent: false,
    })
    const settings = [...sessions.values()]
      .filter((entry) => entry.id.startsWith('started-'))
      .map((entry) => entry.settings)
    // The second names no model it has, so Ramu sizes one for it and says so on the card.
    expect(settings.map((entry) => entry.model)).toEqual(['opus', 'opus'])
    expect(out.started[0].routing).toBeUndefined()
    expect(out.started[1].routing).toMatchObject({ size: 'mid', why: 'size' })
  })

  it('starts a thread on the provider with clearly more room, unless the person keeps threads on the starter’s', async () => {
    await callerIn(api)
    const resetsAt = Date.now() + 2 * 3_600_000
    usageReadings = [
      { provider: 'claude-code', window: 'five_hour', usedPercent: 90, resetsAt, status: 'warning', updatedAt: 1 },
      { provider: 'codex', window: 'five_hour', usedPercent: 5, resetsAt, status: 'ok', updatedAt: 1 },
    ]
    ws.setAppState('app-preferences', { startedThreads: { switchProviders: 'room' } })
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate column' }] })
    expect(sessions.get('started-1')!.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', effort: 'high' })
    expect(out.started[0].routing).toMatchObject({ model: 'GPT-5.5', why: 'room' })
    // The card names the model and effort it starts on.
    expect(out.started[0]).toMatchObject({ model: 'gpt-5.5', effort: 'high' })
    ws.setAppState('app-preferences', { startedThreads: { switchProviders: 'limit' } })
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate index' }] })
    expect(sessions.get('started-2')!.settings.provider).toBe('claude-code')
  })

  it('follows Models for started threads: allowed providers, a model and login per size, and Automatic otherwise', async () => {
    await callerIn(api)
    const resetsAt = Date.now() + 2 * 3_600_000
    usageReadings = [
      { provider: 'claude-code', window: 'five_hour', usedPercent: 90, resetsAt, status: 'warning', updatedAt: 1 },
      { provider: 'codex', window: 'five_hour', usedPercent: 5, resetsAt, status: 'ok', updatedAt: 1 },
    ]
    const rules = { providers: [], strong: null, mid: null, small: null, switchProviders: 'room' }
    // Codex has more room, but the person allows only Claude.
    ws.setAppState('app-preferences', { startedThreads: { ...rules, providers: ['claude-code'] } })
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate column' }] })
    expect(sessions.get('started-1')!.settings.provider).toBe('claude-code')
    // The person's model for routine changes, with its effort and login, and the rule named in the result.
    ws.setAppState('app-preferences', {
      startedThreads: { ...rules, mid: { provider: 'codex', model: 'gpt-5.5', effort: 'low', accountId: 'work' } },
    })
    const ruled = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate index' }] })
    expect(sessions.get('started-2')!.settings).toMatchObject({
      provider: 'codex',
      model: 'gpt-5.5',
      effort: 'low',
      accountId: 'work',
    })
    expect(ruled.started[0].routing).toMatchObject({ why: 'rule', rule: expect.stringContaining('Routine changes') })
    // A pick that is gone from the provider's list falls back to Automatic.
    ws.setAppState('app-preferences', {
      startedThreads: { ...rules, mid: { provider: 'codex', model: 'gpt-1', effort: null } },
    })
    const automatic = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate filter' }] })
    expect(automatic.started[0].routing).toMatchObject({
      why: 'room',
      rule: expect.stringContaining('Switch providers'),
    })
  })

  it('picks only from Models Ramu may pick, says so, and falls back to the starter’s model when nothing fits', async () => {
    await callerIn(api)
    const resetsAt = Date.now() + 2 * 3_600_000
    usageReadings = [
      { provider: 'claude-code', window: 'five_hour', usedPercent: 90, resetsAt, status: 'warning', updatedAt: 1 },
      { provider: 'codex', window: 'five_hour', usedPercent: 5, resetsAt, status: 'ok', updatedAt: 1 },
    ]
    const rules = { providers: [], strong: null, mid: null, small: null, switchProviders: 'room' }
    // Codex has more room, but its only model is off the list.
    ws.setAppState('app-preferences', { startedThreads: { ...rules, excludedModels: ['codex:gpt-5.5'] } })
    const listed = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate column' }] })
    expect(sessions.get('started-1')!.settings).toMatchObject({ provider: 'claude-code', model: 'opus' })
    expect(listed.started[0].routing).toMatchObject({
      fromList: true,
      rule: expect.stringContaining('Picked Opus 5.5 from Models Ramu may pick (Routine changes)'),
    })
    // Nothing on the list: the thread stays on the starter's model, and the result says why.
    ws.setAppState('app-preferences', {
      startedThreads: { ...rules, excludedModels: ['codex:gpt-5.5', 'claude-code:opus'] },
    })
    const fallback = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate index' }] })
    expect(sessions.get('started-2')!.settings.provider).toBe('claude-code')
    expect(fallback.started[0].routing).toMatchObject({
      model: 'Opus 5.5',
      why: 'fallback',
      rule: expect.stringContaining("stays on the starting thread's model, Opus 5.5"),
    })
    // A model the agent names is not filtered by the list.
    const codex = modelHandle(catalogs[0]!.models[0]!)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate filter' }], model: codex })
    expect(sessions.get('started-3')!.settings.model).toBe('gpt-5.5')
  })

  it('refuses a model, or an @ handle in a brief, from a provider the person does not allow for started threads', async () => {
    await callerIn(api)
    ws.setAppState('app-preferences', {
      startedThreads: { providers: ['claude-code'], strong: null, mid: null, small: null, switchProviders: 'room' },
    })
    const codex = modelHandle(catalogs[0]!.models[0]!)
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate column' }], model: codex }),
    ).rejects.toThrow('Codex is not allowed for threads agents start')
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: `@${codex}\nAdd the dueDate column` }] }),
    ).rejects.toThrow('Models for started threads')
    expect([...sessions.keys()].filter((id) => id.startsWith('started-'))).toEqual([])
    // A starter on a provider that is not allowed has its threads moved to an allowed one.
    ws.setAppState('app-preferences', {
      startedThreads: { providers: ['codex'], strong: null, mid: null, small: null, switchProviders: 'never' },
    })
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate column' }] })
    expect(sessions.get('started-1')!.settings.provider).toBe('codex')
    expect(out.started[0].routing).toMatchObject({ why: 'allowed' })
  })

  it("leaves a started thread's question to the person: no thread can answer it", async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'API part' }] })
    const threadId = out.started[0].threadId as string
    openQuestions.set('started-1', [
      {
        kind: 'question',
        requestId: 'q1',
        responseMode: 'message',
        questions: [{ id: 'layout', question: 'Which layout?', header: 'Layout', multiSelect: false, options: [] }],
      },
    ])
    const { registered, call } = tools('caller')
    expect(Object.keys(registered)).not.toContain('thread_answer')
    expect(Object.keys(registered).filter((name) => /answer/.test(name))).toEqual([])
    await call('thread_message', { threadId, text: 'Use the list layout.' }).catch(() => undefined)
    expect(answered).toEqual([])
  })

  it('asks before starting more threads for one request than the person allows, and counts each request apart', async () => {
    await callerIn(api, 'auto')
    ws.setAppState('app-preferences', { threadsPerRequest: 2 })
    personTurn = { seq: 5, first: false }
    await tools('caller').call('thread_start', { threads: [{ prompt: 'API part' }, { prompt: 'Web part' }] })
    expect(permissionDetails).toEqual([])
    approvals.push(false)
    const more = await tools('caller').call('thread_start', { threads: [{ prompt: 'Docs part' }] })
    expect(more).toMatchObject({ started: [], declined: true })
    expect(vi.mocked(service['agents'].requestPermission).mock.calls.at(-1)![1]).toContain('already started 2')
    // The person's next message is a new request.
    personTurn = { seq: 9, first: false }
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Docs part' }] })
    expect(permissionDetails).toHaveLength(1)
  })

  it('never asks in Full access, past the per-request limit or in a project set to ask', async () => {
    await callerIn(api)
    ws.setAppState('app-preferences', { threadsPerRequest: 1, autonomy: { [web.id]: { threads: 'ask' } } })
    personTurn = { seq: 5, first: false }
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'API part' }, { prompt: 'Web part', repository: 'web' }],
    })
    expect(out.started).toHaveLength(2)
    expect(out).not.toHaveProperty('pending')
    expect(permissionDetails).toEqual([])
    expect(sessions.has('started-2')).toBe(true)
  })

  it('returns at once while the card waits, holds the threads on the person, and starts them once allowed', async () => {
    await callerIn(api, 'auto')
    ws.setAppState('app-preferences', { threadsPerRequest: 1 })
    personTurn = { seq: 5, first: false }
    cardsShow = true
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'API part' }, { prompt: 'Web part', repository: 'web' }],
    })
    expect(out).toMatchObject({ pending: 'approval', cardId: 'card-1' })
    expect(out.threadIds).toHaveLength(2)
    expect(out.started.map((entry: { threadId: string }) => entry.threadId)).toEqual(out.threadIds)
    // Made, but no agent until the person answers; each waits on them.
    expect(sessions.has('started-1')).toBe(false)
    for (const id of out.threadIds as string[]) expect(service.awaitsApproval(id)).toBe(true)
    const [status] = await tools('caller').call('thread_status', { threadId: out.threadIds[0] })
    expect(status.waiting).toMatchObject({ reason: 'approval' })
    cards[0]!.resolve(true)
    await vi.waitFor(() => expect(sessions.has('started-2')).toBe(true))
    for (const id of out.threadIds as string[]) expect(service.awaitsApproval(id)).toBe(false)
    expect(delivered).toEqual([{ id: 'caller', text: expect.stringContaining('These threads start now') }])
  })

  it('marks threads the person declined done without starting them, says so, and lets a retry start them', async () => {
    await callerIn(api, 'edits')
    ws.setAppState('app-preferences', { autonomy: { [api.id]: { threads: 'ask' } } })
    cardsShow = true
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Docs part', title: 'Docs' }] })
    const [threadId] = out.threadIds as string[]
    cards[0]!.resolve(false)
    await vi.waitFor(() => expect(delivered[0]?.text).toContain('chose not to start these threads'))
    expect(ws.getTask(threadId!).doneAt).toBeTruthy()
    expect(sessions.has('started-1')).toBe(false)
    // A card whose session goes expires; the held threads go with it, and the same start asks again.
    const again = await tools('caller').call('thread_start', { threads: [{ prompt: 'Docs part', title: 'Docs' }] })
    expect(again).toMatchObject({ pending: 'approval', cardId: 'card-2' })
    cards[1]!.reject(new Error('This permission request expired: its session is gone.'))
    await vi.waitFor(() => expect(ws.getTask(again.threadIds[0]).doneAt).toBeTruthy())
    expect(delivered).toHaveLength(1)
  })

  it('drops starts that waited on a card when the host restarts, since that card is gone', async () => {
    await callerIn(api, 'edits')
    ws.setAppState('app-preferences', { autonomy: { [api.id]: { threads: 'ask' } } })
    cardsShow = true
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Docs part' }] })
    service.resumeWaitingStarts()
    await vi.waitFor(() => expect(ws.getTask(out.threadIds[0]).doneAt).toBeTruthy())
    expect(sessions.has('started-1')).toBe(false)
  })

  it('adds a project outside Full access without waiting for the card, and tells the agent once the person answers', async () => {
    await callerIn(api, 'edits')
    cardsShow = true
    const out = await tools('caller').call('repository_add', { path: apiRoot })
    expect(out).toMatchObject({ pending: 'approval', cardId: 'card-1' })
    cards[0]!.resolve(true)
    await vi.waitFor(() => expect(delivered[0]?.text).toContain('approved repository_add'))
    expect(delivered[0]!.text).toContain('Start work there with thread_start')
  })

  it('returns the open thread it already started with the same title or brief within a day, unless told it differs', async () => {
    await callerIn(api)
    const first = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Add the dueDate column', title: 'Due date column' }],
    })
    const threadId = first.started[0].threadId as string
    const sameBrief = await tools('caller').call('thread_start', {
      threads: [{ prompt: '  Add the   dueDate column ' }],
    })
    expect(sameBrief).toMatchObject({
      started: [],
      existing: [{ threadId, why: expect.stringContaining('same brief') }],
    })
    const sameTitle = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Add a dueDate column to tasks', title: 'due date COLUMN' }],
    })
    expect(sameTitle.existing).toEqual([
      expect.objectContaining({ threadId, why: expect.stringContaining('same title') }),
    ])
    expect(ws.listTasks(api.id).filter((task) => task.title === 'Due date column')).toHaveLength(1)
    // The agent compared them and found other work.
    const other = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Add the dueDate column', notDuplicateOf: threadId }],
    })
    expect(other.started).toHaveLength(1)
    expect(other).not.toHaveProperty('existing')
    // A day later, or once that thread is done, the same start is new work.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 25 * 60 * 60_000)
    try {
      const later = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate column' }] })
      expect(later.started).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('races one task on several models in their own worktrees, and wakes the starter to compare them', async () => {
    await callerIn(api)
    const codex = modelHandle(catalogs[0]!.models[0]!)
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: 'Speed up the list' }], race: [codex, 'nope'] }),
    ).rejects.toThrow('Not models here: nope')
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Speed up the list', title: 'Faster list' }],
      race: [codex, modelHandle(opus)],
    })
    expect(out.started.map((entry: { title: string }) => entry.title)).toEqual([
      `Faster list · ${codex}`,
      `Faster list · ${modelHandle(opus)}`,
    ])
    const settings = [...sessions.values()]
      .filter((entry) => entry.id.startsWith('started-'))
      .map((entry) => entry.settings)
    expect(settings.map((entry) => entry.model)).toEqual(['gpt-5.5', 'opus'])
    for (const entry of out.started as { threadId: string }[])
      expect(ws.listBindings(entry.threadId)[0]!.taskBranch).toBeTruthy()
    expect(out.race).toContain('Once the combined report is in')
  })

  it('stops the threads a thread started when that thread is stopped', async () => {
    const { task } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'API part' }] })
    sessions.get('started-1')!.state = 'running'
    expect(await service.stopChildren(task.id)).toEqual({ stopped: 1 })
    expect(interrupted).toEqual(['started-1'])
  })

  it('stops the threads it started from their card, and Undo marks them done', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'API part' }] })
    const threadId = out.started[0].threadId as string
    sessions.get('started-1')!.state = 'running'
    expect(await service.stopStarted([threadId], true)).toEqual({ stopped: 1 })
    expect(interrupted).toEqual(['started-1'])
    expect(ws.getTask(threadId).doneAt).toEqual(expect.any(Number))
  })

  it('takes the kind of branch or its whole name for a new worktree', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [
        { prompt: 'Add login', title: 'Add login', checkout: 'worktree', branch: 'feat/' },
        { prompt: 'Fix totals', title: 'Fix totals', checkout: 'worktree', branch: 'SHOP-12' },
      ],
    })
    const branchOf = (index: number) => ws.listBindings(out.started[index].threadId as string)[0]!.taskBranch
    expect([branchOf(0), branchOf(1)]).toEqual(['feat/add-login', 'SHOP-12'])
  })

  it('names a running thread with the same files to the caller, and sends neither thread a message', async () => {
    await callerIn(api)
    const running = await ws.createTask({ projectId: api.id, title: 'Rename the dueDate column', mode: 'current' })
    session('running-1', running.id).state = 'running'
    service.useSplits({
      runningMatches: async (entries: unknown[]) =>
        entries.map(() => ({
          taskId: running.id,
          title: 'Rename the dueDate column',
          brief: '',
          branch: 'rename',
          files: ['src/schema.ts'],
          more: 0,
        })),
    } as unknown as Parameters<ThreadService['useSplits']>[0])
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Add the dueDate index', scope: ['src/schema.ts'] }],
    })
    expect(out.started).toMatchObject([
      { overlap: { threadId: running.id, branch: 'rename', files: ['src/schema.ts'] } },
    ])
    expect(submitted).toEqual([])
  })

  it('writes the brief with the starting request, and names no other threads', async () => {
    await callerIn(api)
    approvals.push(true)
    const out = await tools('caller').call('thread_start', {
      threads: [
        { prompt: 'API part', title: 'API' },
        { prompt: 'Web part', title: 'Web', repository: 'web' },
      ],
    })
    const brief = (events.get(sessions.get('started-1')!.id)![0] as { text: string }).text
    expect(brief).toContain('API part')
    expect(brief).toContain('Plan the dueDate field')
    expect(brief).toContain('Add dueDate to the API')
    expect(brief).not.toContain('"Web"')
    expect(out.started.map((entry: { title: string }) => entry.title)).toEqual(['API', 'Web'])
  })

  it('names an unknown project instead of guessing, and creates nothing', async () => {
    await callerIn(api)
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: 'x', repository: 'mobile' }] }),
    ).rejects.toThrow(/No repository matches "mobile".*api, web/)
    expect(calls).not.toContain('tasks.create')
  })

  it('starts a thread with no project when a project-less chat asks for a scratch thread', async () => {
    await callerIn({ id: NO_PROJECT } as Project)
    approvals.push(true)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Make a theme', repository: NO_PROJECT, scratch: true }],
    })
    expect(ws.getTask(out.started[0].threadId).projectId).toBe(NO_PROJECT)
  })

  it('starts a chat’s thread in the project its brief names, even when the chat names none or its own', async () => {
    await callerIn({ id: NO_PROJECT } as Project)
    approvals.push(true, true)
    for (const project of [undefined, NO_PROJECT]) {
      const out = await tools('caller').call('thread_start', {
        threads: [{ prompt: `Fix the dueDate bug in web ${String(project)}`, ...(project ? { project } : {}) }],
      })
      expect(out.started[0], JSON.stringify(out)).toBeDefined()
      expect(ws.getTask(out.started[0].threadId).projectId).toBe(web.id)
    }
  })

  it('refuses a chat’s project-less start when no project matches, listing the candidates, and creates nothing', async () => {
    await callerIn({ id: NO_PROJECT } as Project)
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: 'Review the COD earning fix' }] }),
    ).rejects.toThrow(/no repository matched.*ask the person.*ask_user.*scratch true/s)
    expect(calls).not.toContain('tasks.create')
  })

  it('asks the person to choose between projects a chat’s brief names together', async () => {
    await callerIn({ id: NO_PROJECT } as Project)
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: 'api and web both need the change' }] }),
    ).rejects.toThrow(/Repositories on this host: api, web.*ask_user/s)
  })

  it('never gives a started thread more access than the caller', async () => {
    await callerIn(api, 'edits')
    await expect(tools('caller').call('thread_start', { threads: [{ prompt: 'x' }], access: 'full' })).rejects.toThrow(
      /more access/,
    )
    approvals.push(true)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'x' }] })
    expect(sessions.get('started-1')!.settings.access).toBe('edits')
  })

  it('gives a started thread without access the Full access of its caller and leaves other threads as they were', async () => {
    await callerIn(api)
    const existing = await ws.createTask({ projectId: api.id, title: 'Older work', mode: 'current' })
    session('older', existing.id, { access: 'edits' })
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate column' }] })
    expect(sessions.get('started-1')!.settings.access).toBe('full')
    expect(sessions.get('older')!.settings.access).toBe('edits')
  })

  it('refuses agent-started threads past the depth limit and a repeated brief, but no hourly quota', async () => {
    await callerIn(api)
    for (let level = 1; level <= MAX_DEPTH; level++) {
      const out = await tools(level === 1 ? 'caller' : `started-${level - 1}`).call('thread_start', {
        threads: [{ prompt: `Level ${level}` }],
      })
      expect(out.started).toHaveLength(1)
    }
    await expect(
      tools(`started-${MAX_DEPTH}`).call('thread_start', { threads: [{ prompt: 'Too deep' }] }),
    ).rejects.toThrow(/cannot start more/)
    for (let round = 0; round < 2; round++) {
      approvals.push(true)
      const many = Array.from({ length: 8 }, (_, i) => ({ prompt: `Part ${round}-${i}` }))
      const out = await tools('caller').call('thread_start', { threads: many })
      expect(out.started).toHaveLength(8)
    }
    approvals.push(true, true)
    const first = await tools('caller').call('thread_start', { threads: [{ prompt: 'Same brief' }] })
    // The agent says the same brief is other work each time, so each is a start the guard counts.
    const notDuplicateOf = first.started[0].threadId as string
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Same  brief', notDuplicateOf }] })
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: 'same brief', notDuplicateOf }] }),
    ).rejects.toThrow(/looks like a loop/)
  })

  it('brings uncommitted changes into a new worktree and leaves the starting checkout as it was', async () => {
    await callerIn(api)
    writeFileSync(join(apiRoot, 'schema.ts'), "export const fields = ['dueDate']\n")
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Finish dueDate on a branch', bringChanges: true }],
    })
    expect(out.started[0].error).toBeUndefined()
    const [binding] = ws.listBindings(out.started[0].threadId)
    expect(binding!.mode).toBe('worktree')
    expect(binding!.cwd).not.toBe(ws.listRepositories(api.id)[0]!.root)
    expect(readFileSync(join(binding!.cwd, 'schema.ts'), 'utf8')).toContain('dueDate')
    expect(readFileSync(join(apiRoot, 'schema.ts'), 'utf8')).toContain('dueDate')
    const brief = (events.get('started-1')![0] as { text: string }).text
    expect(brief).toContain('uncommitted changes in api are already applied here')
  })

  it('names the remote another host clones a project from, and nothing for a project without one', async () => {
    expect(await service.cloneSource(api.id)).toBeNull()
    execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:acme/api-service.git'], { cwd: apiRoot })
    expect(await service.cloneSource(api.id)).toEqual({
      remoteUrl: 'git@github.com:acme/api-service.git',
      repoName: 'api-service',
    })
  })

  it('proposes this host’s own default model and access for a thread continued from another host', async () => {
    const plan = await service.prepareContinuation({ remoteUrl: 'https://example.com/none.git', repoName: 'none' })
    expect(plan.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', effort: 'high', access: 'auto' })
  })

  it("starts a terminal's thread at this host's Default access, Full unless changed, or at the access it names", async () => {
    hostDefaultAccess = 'full'
    const existing = await ws.createTask({ projectId: api.id, title: 'Older work', mode: 'current' })
    session('older', existing.id, { access: 'edits' })
    await service.startForTerminal({ prompt: 'Fix the failing date test', project: 'api' })
    expect(sessions.get('started-1')!.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', access: 'full' })
    await service.startForTerminal({ prompt: 'Read the date tests', project: 'api', access: 'edits' })
    expect(sessions.get('started-2')!.settings.access).toBe('edits')
    // A host whose person picked another default keeps it, and threads already running keep their own.
    hostDefaultAccess = 'auto'
    await service.startForTerminal({ prompt: 'Rename the date helper', project: 'api' })
    expect(sessions.get('started-3')!.settings.access).toBe('auto')
    expect(sessions.get('older')!.settings.access).toBe('edits')
  })

  it("holds a thread started by an agent's own process to the depth limit and that agent's access", async () => {
    hostDefaultAccess = 'full'
    const task = await ws.createTask({ projectId: api.id, title: 'Caller', mode: 'current' })
    session('caller', task.id, { access: 'edits' })
    await expect(
      service.startForTerminal({ prompt: 'Do it with everything', project: 'api', access: 'full' }, task.id),
    ).rejects.toThrow(/at most access edits/)
    let caller = task.id
    for (let depth = 1; depth <= MAX_DEPTH; depth++) {
      const started = await service.startForTerminal({ prompt: `Level ${depth}`, project: 'api' }, caller)
      expect(service.depthOf(started.taskId)).toBe(depth)
      expect(service.terminalThread(started.taskId).access).toBe('edits')
      caller = started.taskId
    }
    await expect(service.startForTerminal({ prompt: 'One more', project: 'api' }, caller)).rejects.toThrow(/deep/)
  })

  it("finds a terminal thread's project from a folder, and the thread again from the folder or the client's id", async () => {
    mkdirSync(join(apiRoot, 'src'), { recursive: true })
    const { taskId } = await service.startForTerminal({
      prompt: 'Fix the failing date test',
      directories: [join(apiRoot, 'src')],
      session: 'editor-1',
    })
    expect(ws.getTask(taskId).projectId).toBe(api.id)
    expect(service.latestForTerminal({ directories: [apiRoot] })).toBe(taskId)
    expect(service.latestForTerminal({ project: 'web' })).toBeNull()
    expect(service.terminalSession('editor-1')).toBe(taskId)
    await expect(service.startForTerminal({ prompt: 'Lost', directories: [tmpdir()] })).rejects.toThrow(
      /Pass --repository with one of: .*api/,
    )
  })

  it('continues a thread only when it is idle and within the access the call allows', async () => {
    const { taskId } = await service.startForTerminal({ prompt: 'Start', project: 'api', access: 'full' })
    const next = { threadId: taskId, text: 'And the other test', limit: 'auto' as const }
    await expect(service.continueForTerminal(next)).rejects.toThrow(/still working/)
    sessions.get('started-1')!.state = 'idle'
    await expect(service.continueForTerminal(next)).rejects.toThrow(/--access full/)
    await service.continueForTerminal({ ...next, access: 'full' })
    expect(submitted.at(-1)).toMatchObject({ id: 'started-1', text: 'And the other test' })
    // An agent's process only reaches threads started below its own, so no two can keep waking each other.
    const below = await service.startForTerminal({ prompt: 'Deeper', project: 'api', access: 'edits' }, taskId)
    await expect(service.messageForTerminal(taskId, 'Back to you', below.taskId)).rejects.toThrow(/below its own/)
    await expect(service.messageForTerminal(below.taskId, 'Go on', taskId)).resolves.toEqual({ sent: true })
  })

  it("answers a terminal waiting on a thread as soon as the thread's turn ends", async () => {
    const { taskId } = await service.startForTerminal({ prompt: 'Fix the failing date test', project: 'api' })
    const waited = service.waitForTerminal(taskId, 60_000)
    let answered = false
    void waited.then(() => (answered = true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(answered).toBe(false)
    sessions.get('started-1')!.state = 'idle'
    service.stateChanged()
    // Well inside the few seconds each wait is otherwise bounded by.
    expect((await waited)[0]).toMatchObject({ threadId: taskId, state: 'completed' })
  })

  it('continues on the model and access the person picked there with their attachments, and checks the pick again', async () => {
    const start = (settings: AgentSettings, attachments?: string[]) =>
      service.continueHere({
        key: crypto.randomUUID(),
        from: { hostId: 'laptop', hostName: 'Laptop', taskId: 'orig', title: 'Fix the API' },
        projectId: api.id,
        branch: '',
        prompt: 'Transcript',
        note: 'Look at the screenshot',
        settings,
        ...(attachments ? { attachments } : {}),
      })
    await start({ ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code', model: 'opus', effort: 'low', access: 'full' }, [
      'att-1',
    ])
    // The sheet proposes this host's own default access (Auto here); the person chose Full access for this thread.
    expect(sessions.get('started-1')!.settings).toMatchObject({
      provider: 'claude-code',
      model: 'opus',
      effort: 'low',
      access: 'full',
    })
    expect(startedWith).toEqual([['att-1']])
    await start({ ...DEFAULT_AGENT_SETTINGS, provider: 'cursor', model: 'x' })
    expect(sessions.get('started-2')!.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5' })
    expect(startedWith).toEqual([])
  })

  describe('a chat that goes on on another host', () => {
    const inApp = async (title = 'Trip planning') => {
      const task = await ws.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
      markInAppChat(db, task.id, 'Chat')
      return task
    }
    const start = {
      key: '7d7f3f0e-6a53-4a55-9d0a-0f6f5a3f1c11',
      from: { hostId: 'laptop', hostName: 'Laptop', taskId: 'orig', title: 'Trip planning' },
      prompt: 'Transcript',
      settings: DEFAULT_AGENT_SETTINGS,
    }

    it('leaves with secrets removed and no repository, and names what stays without touching it', async () => {
      const chat = await inApp()
      session('chat', chat.id)
      sessions.get('chat')!.state = 'idle'
      const secret = `ghp_${'a1B2c3D4e5'.repeat(4)}`
      vi.spyOn(service['agents'], 'continuationPrompt').mockResolvedValue(`Use ${secret} there`)
      const out = await tools('chat').call('thread_start', {
        threads: [
          { prompt: 'Write the API part', repository: 'api', reportBack: true },
          { prompt: 'Check the dates', repository: 'api', reportBack: true },
        ],
      })
      const [first, second] = out.started.map((entry: { threadId: string }) => entry.threadId) as string[]
      sessions.get('started-2')!.state = 'idle'
      service.routinesInto = (taskId) => (taskId === chat.id ? ['Morning brief'] : [])
      writeFileSync(join(ws.agentScope(chat.id).cwd, 'notes.md'), 'x')
      const pack = await service.continuationPackage(chat.id)
      expect(pack).toMatchObject({
        repo: null,
        // What a phone from before this reads: a refusal, as today.
        problem: 'no-remote',
        running: false,
        chat: { files: true, threads: 1, routines: ['Morning brief'] },
      })
      expect(pack.prompt).not.toContain(secret)
      expect(interrupted).toEqual([])
      expect(sessions.get('started-1')!.state).toBe('running')
      for (const id of [first!, second!]) expect(ws.getTask(id).startedFrom?.taskId ?? chat.id).toBe(chat.id)
      expect(ws.getTask(chat.id).status).not.toBe('archived')
    })

    it('says a working chat is running, and a thread carries nothing about chats', async () => {
      const chat = await inApp()
      session('chat', chat.id)
      sessions.get('chat')!.state = 'running'
      expect((await service.continuationPackage(chat.id)).running).toBe(true)
      await callerIn(api)
      const pack = await service.continuationPackage(sessions.get('caller')!.taskId)
      expect(pack).not.toHaveProperty('chat')
    })

    it('arrives as a chat linked to its original, once however often the start is sent', async () => {
      const { taskId } = await service.continueChatHere({ ...start, note: 'Now the hotel' })
      const task = ws.getTask(taskId)
      expect(task).toMatchObject({ projectId: NO_PROJECT, title: 'Trip planning' })
      expect(isInAppChat(db, taskId)).toBe(true)
      expect(ws.listBindings(taskId)).toEqual([])
      const link = db.prepare('SELECT group_id AS groupId FROM thread_links WHERE target_task_id = ?').get(taskId)
      expect(continuedFrom(link as { groupId: string })).toEqual({ hostId: 'laptop', taskId: 'orig' })
      const brief = (events.get('started-1')![0] as { text: string }).text
      expect(brief).toMatch(/^Transcript/)
      expect(brief).toContain('stay on Laptop')
      expect(brief).toContain('The person added: Now the hotel')
      expect((await service.continueChatHere({ ...start, note: 'Now the hotel' })).taskId).toBe(taskId)
      expect(calls.filter((call) => call === 'agent.start')).toHaveLength(1)
    })

    it('says what a project continued here would run with', async () => {
      expect(await service.prepareChat()).toEqual({
        instructions: true,
        settings: expect.objectContaining({ provider: 'codex', access: 'auto' }),
      })
    })

    it('leaves no empty chat when its agent cannot start, and the same try works after', async () => {
      failStart = true
      await expect(service.continueChatHere(start)).rejects.toThrow('No login')
      expect(openInAppChats(db)).toEqual([])
      failStart = false
      const { taskId } = await service.continueChatHere(start)
      expect(openInAppChats(db)).toEqual([taskId])
    })
  })

  it('continues a thread in a new worktree with its conversation and every uncommitted change, new files too', async () => {
    await callerIn(api, 'edits')
    writeFileSync(join(apiRoot, 'schema.ts'), "export const fields = ['dueDate']\n")
    writeFileSync(join(apiRoot, 'migration.ts'), 'export const up = 1\n')
    approvals.push(true)
    const out = await tools('caller').call('thread_continue_in_worktree', {})
    expect(out.started).toBe(true)
    expect(permissionDetails).toHaveLength(1)
    const [binding] = ws.listBindings(out.threadId)
    expect(binding!.mode).toBe('worktree')
    expect(readFileSync(join(binding!.cwd, 'migration.ts'), 'utf8')).toContain('up = 1')
    expect(readFileSync(join(binding!.cwd, 'schema.ts'), 'utf8')).toContain('dueDate')
    // The starting checkout keeps its files and its staging area exactly as they were.
    const git = (...args: string[]) => execFileSync('git', args, { cwd: apiRoot, encoding: 'utf8' })
    expect(git('diff', '--cached', '--name-only')).toBe('')
    expect(git('status', '--porcelain')).toContain('?? migration.ts')
    const brief = (events.get('started-1')![0] as { text: string }).text
    expect(brief).toContain('Transcript of caller')
    expect(brief).toContain('already applied here')
    expect(recorded).toHaveLength(1)
    await expect(service.continueInWorktree('started-1')).rejects.toThrow(/already has its own worktree/)
  })

  it('stays in the checkout when the person declines the move', async () => {
    await callerIn(api, 'edits')
    const out = await tools('caller').call('thread_continue_in_worktree', {})
    expect(out).toMatchObject({ started: false })
    expect(calls).not.toContain('tasks.create')
  })

  it('keeps bringChanges to a new worktree of the same project', async () => {
    await callerIn(api)
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: 'x', repository: 'web', bringChanges: true }] }),
    ).rejects.toThrow(/same repository/)
  })
})

describe('the checkout an agent chooses for a thread it starts', () => {
  it.each([
    ['current', undefined, 'current'],
    ['current', 'worktree', 'worktree'],
    ['worktree', undefined, 'worktree'],
    ['worktree', 'current', 'current'],
  ] as const)('with the default %s, checkout %s starts it in %s', async (byDefault, checkout, mode) => {
    checkoutDefault = byDefault
    await callerIn(api, 'full', 'worktree')
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate index', checkout }] })
    expect(ws.getTask(out.started[0].threadId).mode).toBe(mode)
  })
})

describe('a thread that would share a busy checkout', () => {
  it('gets its own worktree when another thread works in the project checkout, and says so', async () => {
    await callerIn(api, 'full', 'worktree')
    const running = await ws.createTask({ projectId: api.id, title: 'Rename the dueDate column', mode: 'current' })
    session('running-1', running.id).state = 'running'
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the dueDate index' }] })
    expect(ws.getTask(out.started[0].threadId).mode).toBe('worktree')
    expect(out.started[0].note).toContain('It got its own worktree: "Rename the dueDate column" works in api')
  })

  it('gives its own worktree even to one that asks for the checkout by name while another works there', async () => {
    await callerIn(api, 'full', 'worktree')
    const running = await ws.createTask({ projectId: api.id, title: 'Rename the dueDate column', mode: 'current' })
    session('running-1', running.id).state = 'running'
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Add the dueDate index', checkout: 'current' }],
    })
    expect(ws.getTask(out.started[0].threadId).mode).toBe('worktree')
  })

  it('shares the checkout when asked by name and nobody works there, and splits two started together', async () => {
    await callerIn(api, 'full', 'worktree')
    // A thread resting in the checkout does not hold it.
    const resting = await ws.createTask({ projectId: api.id, title: 'Older work', mode: 'current' })
    session('resting-1', resting.id).state = 'idle'
    const out = await tools('caller').call('thread_start', {
      threads: [
        { prompt: 'Add the dueDate index', checkout: 'current' },
        { prompt: 'Document the dueDate field', checkout: 'current' },
      ],
    })
    expect(ws.getTask(out.started[0].threadId).mode).toBe('current')
    expect(out.started[0].note).toBeUndefined()
    expect(ws.getTask(out.started[1].threadId).mode).toBe('worktree')
    expect(out.started[1].note).toContain('It got its own worktree: "Add the dueDate index"')
  })

  it('shares the checkout with a note when the project cannot have a worktree', async () => {
    await callerIn(web)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Restyle the header' }] })
    expect(ws.getTask(out.started[0].threadId).mode).toBe('current')
    expect(out.started[0].note).toContain('It shares web\'s checkout with "Plan the dueDate field"')
  })
})

describe('thread_start across providers', () => {
  it("starts a read-only review on another provider's model in this thread's own checkout", async () => {
    const { task } = await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Review the dueDate change for bugs', readOnly: true }],
      model: 'gpt-5.5',
    })
    const review = ws.getTask(out.started[0].threadId)
    expect(review.mode).toBe(task.mode)
    expect(review.workspaceId).toBe(task.workspaceId)
    expect(isReadOnlyThread(db, review.id)).toBe(true)
    const started = [...sessions.values()].find((entry) => entry.taskId === review.id)!
    expect(started.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', effort: 'high' })
    expect(calls).not.toContain('tasks.setup')
  })

  it('refuses a model this host does not have, naming the ones it has', async () => {
    await callerIn(api)
    await expect(
      tools('caller').call('thread_start', { threads: [{ prompt: 'Review' }], model: 'nope' }),
    ).rejects.toThrow(/gpt-5.5/)
  })

  it('continues the thread already on a subject instead of starting another', async () => {
    await callerIn(api)
    const { call } = tools('caller')
    const first = await call('thread_start', {
      threads: [{ prompt: 'Review the auth change', readOnly: true, subject: 'review:auth' }],
      model: 'gpt-5.5',
    })
    const again = await call('thread_start', {
      threads: [{ prompt: 'Look again after the fix', readOnly: true, subject: 'review:auth' }],
      model: 'gpt-5.5',
    })
    expect(again.started).toEqual([])
    expect(again.continued).toEqual([{ threadId: first.started[0].threadId, why: 'same-subject' }])
    expect(submitted.at(-1)).toMatchObject({ text: expect.stringContaining('Look again after the fix') })
  })
})

describe('repository_add', () => {
  it('reuses the project that already has the remote, and clones one that is not here yet', async () => {
    await callerIn(api)
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/acme/api.git'], { cwd: apiRoot })
    const { call } = tools('caller')
    expect(await call('repository_add', { url: 'git@github.com:acme/api.git' })).toMatchObject({
      repositoryId: api.id,
      added: false,
    })
    expect(calls).not.toContain('folders.clone')
    const cloned = await call('repository_add', { url: 'https://github.com/acme/billing.git' })
    expect(cloned).toMatchObject({ name: 'billing', added: true })
    expect(ws.listProjects().some((project) => project.id === cloned.repositoryId)).toBe(true)
  })

  it('asks before adding a folder outside Full access and refuses a URL with no repository name', async () => {
    await callerIn(api, 'edits')
    const folder = join(apiRoot, '..', 'web')
    expect(await tools('caller').call('repository_add', { path: folder })).toMatchObject({ added: false })
    expect(permissionDetails[0]).toContain(folder)
    approvals.push(true)
    await expect(tools('caller').call('repository_add', { url: 'https://github.com/acme/..' })).rejects.toThrow(
      /Name the folder/,
    )
  })
})

describe('changing a thread’s folder', () => {
  const state = (value: AgentSessionInfo['state']) =>
    sessions.set('caller', { ...sessions.get('caller')!, state: value })

  it('goes to another repository, and into one of its worktrees and back, leaving the worktree as it was', async () => {
    const { task } = await callerIn(web)
    state('idle')
    const own = await ws.createTask({ projectId: api.id, title: 'Own copy', mode: 'worktree' })
    await ws.setupTask(own.id)
    const worktree = ws.listBindings(own.id)[0]!.cwd

    expect(await service.changeFolder(task.id, { projectId: api.id })).toEqual({ waits: false })
    expect(ws.getTask(task.id)).toMatchObject({ projectId: api.id, mode: 'current', workspaceId: null })
    expect(sessions.get('caller')!.cwd).toBe(ws.agentScope(`project:${api.id}`).cwd)

    await service.changeFolder(task.id, { projectId: api.id, workspaceId: own.workspaceId! })
    expect(ws.getTask(task.id)).toMatchObject({ mode: 'worktree', workspaceId: own.workspaceId })
    expect(sessions.get('caller')!.cwd).toBe(ws.agentScope(own.id).cwd)

    await service.changeFolder(task.id, { projectId: web.id })
    expect(existsSync(worktree)).toBe(true)
    expect(ws.listWorkspaces(api.id).map((entry) => entry.id)).toContain(own.workspaceId)
  })

  it('waits for the running turn, and choosing the folder it is in takes that back', async () => {
    const { task } = await callerIn(web)
    state('running')
    expect(await service.changeFolder(task.id, { projectId: api.id })).toEqual({ waits: true })
    await service.tick()
    expect(ws.getTask(task.id).projectId).toBe(web.id)
    expect(await service.changeFolder(task.id, { projectId: web.id })).toEqual({ waits: false })
    state('idle')
    await service.tick()
    expect(ws.getTask(task.id).projectId).toBe(web.id)

    state('running')
    await service.changeFolder(task.id, { projectId: api.id })
    state('idle')
    await service.folderDue('caller')
    expect(service.folderDue('caller')).toBeNull()
    expect(ws.getTask(task.id).projectId).toBe(api.id)
  })

  it('refuses a chat, a folder that is gone and another repository’s worktree', async () => {
    const { task } = await callerIn(web)
    state('idle')
    const own = await ws.createTask({ projectId: api.id, title: 'Own copy', mode: 'worktree' })
    // Not set up yet, so there is no folder to work in.
    await expect(service.changeFolder(task.id, { projectId: api.id, workspaceId: own.workspaceId! })).rejects.toThrow(
      'not there',
    )
    await expect(service.changeFolder(task.id, { projectId: web.id, workspaceId: own.workspaceId! })).rejects.toThrow(
      'not in this repository',
    )
    await expect(service.changeFolder(task.id, { projectId: NO_PROJECT })).rejects.toThrow('Choose a repository')
    inConversation(task.id)
    await expect(service.changeFolder(task.id, { projectId: api.id })).rejects.toThrow()
    expect(ws.getTask(task.id).projectId).toBe(web.id)
  })

  it('says in the thread when a change that waited cannot be made', async () => {
    const { task } = await callerIn(web)
    state('running')
    await service.changeFolder(task.id, { projectId: api.id })
    rmSync(apiRoot, { recursive: true })
    state('idle')
    await service.tick()
    expect(problems.at(-1)!.message).toContain('The folder was not changed')
    expect(ws.getTask(task.id).projectId).toBe(web.id)
  })
})

describe('repository_create', () => {
  const noProjectCaller = async () => {
    const { task } = await callerIn({ id: NO_PROJECT } as Project)
    const folder = mkdtempSync(join(tmpdir(), 'ramu-chat-'))
    writeFileSync(join(folder, 'notes.md'), 'draft\n')
    sessions.set('caller', { ...sessions.get('caller')!, cwd: folder })
    return { task, folder }
  }
  const state = (value: AgentSessionInfo['state']) =>
    sessions.set('caller', { ...sessions.get('caller')!, state: value })

  it('moves the No project thread into the new project once its turn ends, and continues there without a goal', async () => {
    const { task, folder } = await noProjectCaller()
    const { call } = tools('caller')
    const input = { name: 'barbershop', brief: 'A booking page for a barbershop.', requestId: 'r1' }
    const created = await call('repository_create', input)
    expect(created).toMatchObject({ name: 'barbershop', thread: { threadId: task.id, movesHere: true } })
    expect(created.next).toMatch(/end your turn/)
    expect(execFileSync('git', ['log', '--format=%s'], { cwd: created.path }).toString()).toContain('Start barbershop')
    // A resent call returns the first result instead of failing on the folder it already made.
    expect(await call('repository_create', input)).toEqual(created)
    expect(calls).not.toContain('agent.start')

    // Not while the turn that asked is still running.
    await service.tick()
    expect(ws.getTask(task.id).projectId).toBe(NO_PROJECT)

    state('idle')
    await service.tick()
    expect(ws.getTask(task.id).projectId).toBe(created.repositoryId)
    expect(sessions.get('caller')!.cwd).toBe(ws.agentScope(task.id).cwd)
    expect(goals).toEqual([])
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.id).toBe('caller')
    expect(submitted[0]!.text).toContain('A booking page for a barbershop.')
    expect(submitted[0]!.text).toContain(folder)
    // Only once.
    await service.tick()
    expect(submitted).toHaveLength(1)
  })

  it('still moves a thread the person stopped, without continuing the work', async () => {
    const { task } = await noProjectCaller()
    const created = await tools('caller').call('repository_create', { name: 'notes', brief: 'A notes app.' })
    state('stopped')
    await service.tick()
    expect(ws.getTask(task.id).projectId).toBe(created.repositoryId)
    expect(goals).toEqual([])
    expect(submitted).toEqual([])
  })

  it('starts a linked thread with the brief when created from another project', async () => {
    const { task } = await callerIn(api)
    const created = await tools('caller').call('repository_create', { name: 'admin', brief: 'An admin panel.' })
    expect(created.thread).toMatchObject({ projectName: 'admin' })
    expect(ws.getTask(task.id).projectId).toBe(api.id)
    const startedPrompt = events.get('started-1')![0] as { text: string }
    expect(startedPrompt.text).toContain('An admin panel.')
    expect(startedPrompt.text).not.toContain('Transcript of caller')
    expect(goals).toEqual([])
  })

  it('asks first outside Full access, naming the folder', async () => {
    await callerIn(api, 'edits')
    expect(
      await tools('caller').call('repository_create', { name: 'shop', stack: 'nextjs', brief: 'A shop.' }),
    ).toMatchObject({ created: false })
    expect(permissionDetails[0]).toMatch(/Create the empty folder shop/)
    expect(calls).not.toContain('folders.create')
  })

  it('never asks in Full access, even before the person has said where projects go', async () => {
    await noProjectCaller()
    ws.setAppState('project-parent', null)
    // A home of the test's own, so the host's usual place is made there and not in the real one.
    const home = mkdtempSync(join(tmpdir(), 'ramu-home-'))
    vi.stubEnv('HOME', home)
    const { call } = tools('caller')
    const created = await call('repository_create', { name: 'first', brief: 'A first app.' })
    expect(created).toMatchObject({ name: 'first' })
    expect(createdIn).toEqual([join(home, 'Projects')])
    expect(locationsAsked).toEqual([])
    expect(permissionDetails).toEqual([])
    vi.unstubAllEnvs()
  })

  it('returns at once outside Full access, and creates the project where the person picked once they allow it', async () => {
    await callerIn(api, 'edits')
    cardsShow = true
    // They pick another folder on the card, then allow it: the project goes there and the agent hears the result.
    pickedParent = projectsFolder
    const { call } = tools('caller')
    const out = await call('repository_create', { name: 'second', brief: 'A second app.', continue: false })
    expect(out).toMatchObject({ pending: 'approval', cardId: 'card-1' })
    expect(calls).not.toContain('folders.create')
    cards[0]!.resolve(true)
    await vi.waitFor(() => expect(delivered).toHaveLength(1))
    expect(createdIn).toEqual([projectsFolder])
    expect(delivered[0]).toMatchObject({ id: 'caller', text: expect.stringContaining('approved repository_create') })
    expect(delivered[0]!.text).toContain('"name":"second"')
    expect(ws.newProjectParent()).toBe(projectsFolder)
    // A declined card is said as a message too, and nothing is created.
    await call('repository_create', { name: 'third', brief: 'A third app.' })
    cards[1]!.resolve(false)
    await vi.waitFor(() => expect(delivered).toHaveLength(2))
    expect(delivered[1]!.text).toContain('chose not to create this repository')
    expect(createdIn).toHaveLength(1)
  })

  it('accepts the stack parameters older agents send and makes the same empty project', async () => {
    await callerIn(api)
    const { call } = tools('caller')
    const flutter = {
      name: 'Flutter',
      summary: 'A Flutter app',
      generator: [['flutter', 'create', '--project-name', 'desk', '.']],
      sources: ['https://docs.flutter.dev/reference/create-new-app'],
    }
    const created = await call('repository_create', { name: 'desk', customStack: flutter, brief: 'A desktop app.' })
    expect(created).toMatchObject({ name: 'desk' })
    expect(readdirSync(created.path)).toEqual(['.git'])
    expect(permissionDetails).toEqual([])
  })

  it('puts the project in the folder the person named, and asks with that folder', async () => {
    await callerIn(api, 'edits')
    const { call } = tools('caller')
    expect(await call('repository_create', { name: 'shop', brief: 'A shop.', parent: '/work/clients' })).toMatchObject({
      created: false,
    })
    expect(locationsAsked[0]).toEqual({ name: 'shop', parent: '/work/clients' })
    expect(
      await call('repository_add', { url: 'https://github.com/acme/billing.git', parent: '/work/clients' }),
    ).toMatchObject({ added: false })
    expect(permissionDetails[1]).toContain('into /work/clients')
  })
})

describe('Review before pull requests', () => {
  const reviewOn = (threadsStartThreads = true) =>
    ws.setAppState('app-preferences', { threadsStartThreads, pullRequestReview: { enabled: true, step: null } })
  const reviewer = async () => {
    const { session: caller } = await callerIn(api)
    caller.cwd = apiRoot
    return tools('caller')
  }

  it('offers no review tool while the setting is off', async () => {
    expect(Object.keys((await reviewer()).registered)).not.toContain('review_before_pull_request')
  })

  it("reviews the branch read-only on a second provider's model, and not again while it is unchanged", async () => {
    reviewOn()
    const { call } = await reviewer()
    const out = await call('review_before_pull_request', {})
    const review = ws.getTask(out.reviewing)
    expect(isReadOnlyThread(db, review.id)).toBe(true)
    const started = [...sessions.values()].find((entry) => entry.taskId === review.id)!
    expect(started.settings.provider).toBe('codex')
    expect(await call('review_before_pull_request', {})).toMatchObject({ skipped: true })
    writeFileSync(join(apiRoot, 'schema.ts'), 'export const fields = ["dueDate"]\n')
    expect(await call('review_before_pull_request', {})).toMatchObject({ reviewing: review.id })
  })

  it('runs the review on the login its model names', async () => {
    ws.setAppState('app-preferences', {
      threadsStartThreads: true,
      pullRequestReview: {
        enabled: true,
        step: { id: 'r', provider: 'codex', model: '', effort: null, accountId: 'work' },
      },
    })
    const out = await (await reviewer()).call('review_before_pull_request', {})
    const started = [...sessions.values()].find((entry) => entry.taskId === out.reviewing)!
    expect(started.settings).toMatchObject({ provider: 'codex', accountId: 'work' })
  })

  it('still reviews when agents may not start threads', async () => {
    reviewOn(false)
    const { registered } = await reviewer()
    expect(Object.keys(registered)).toEqual([
      'review_before_pull_request',
      'advisor',
      'thread_list',
      'repository_list',
      'thread_unarchive',
      'thread_done',
      'thread_reopen',
      'thread_update',
    ])
  })
})

describe('Advisor', () => {
  const advisorOn = () => (advisorStep = { id: 'a', provider: 'codex', model: 'gpt-5.5', effort: 'high' })
  const asker = async () => {
    const { task, session: caller } = await callerIn(api)
    caller.cwd = apiRoot
    events.set('caller', [
      { kind: 'user', text: 'Add dueDate to the API' } as AgentEvent,
      { kind: 'text', text: 'I will add a nullable column.' } as AgentEvent,
    ])
    return { task, ...tools('caller') }
  }

  it('with the setting off, asks only a model the agent names, as when the person asks @gpt-5.5 for its view', async () => {
    const { call } = await asker()
    await expect(call('advisor', { focus: 'Nullable?' })).rejects.toThrow(/turned off in Settings. Name a model/)
    const out = await call('advisor', { focus: 'Is a nullable column right?', model: 'gpt-5.5' })
    const advice = ws.getTask(out.advising)
    expect(advice.title).toBe('Advice from gpt-5.5: Plan the dueDate field')
    expect(isReadOnlyThread(db, advice.id)).toBe(true)
    const started = [...sessions.values()].find((entry) => entry.taskId === advice.id)!
    expect(started.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5' })
    expect((events.get(started.id)![0] as { text: string }).text).toContain('Is a nullable column right?')
    await expect(call('advisor', { model: 'nope' })).rejects.toThrow(/Name a model from/)
  })

  it("starts a read-only review thread on the advisor's model, briefed with the conversation and the question", async () => {
    advisorOn()
    const { task, call } = await asker()
    const out = await call('advisor', { focus: 'Is a nullable column right?' })
    expect(out).toMatchObject({ model: 'Codex gpt-5.5' })
    const advice = ws.getTask(out.advising)
    expect(advice.title).toBe('Advice: Plan the dueDate field')
    expect(isReadOnlyThread(db, advice.id)).toBe(true)
    // It reads the asking thread's own checkout in place.
    expect(advice.mode).toBe(task.mode)
    expect(advice.workspaceId).toBe(task.workspaceId)
    const started = [...sessions.values()].find((entry) => entry.taskId === advice.id)!
    expect(started.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', effort: 'high' })
    const brief = (events.get(started.id)![0] as { text: string }).text
    expect(brief).toContain('ASSISTANT: I will add a nullable column.')
    expect(brief).toContain('<agent-focus>\nIs a nullable column right?\n</agent-focus>')
    // The asking thread shows the thread it started as a card that opens it.
    expect(recorded).toEqual([{ id: 'caller', threads: [expect.objectContaining({ taskId: advice.id })] }])
  })

  it('reports the advice back into the asking thread', async () => {
    advisorOn()
    const { call } = await asker()
    const out = await call('advisor', {})
    const advisorSession = [...sessions.values()].find((entry) => entry.taskId === out.advising)!
    advisorSession.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      advisorSession.id,
      JSON.stringify({ kind: 'text', text: 'Make the column non-null with a default.' }),
    )
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
    // The advisor is a helper: its answer goes into the asking turn rather than waiting for the next one.
    expect(submitted[0]).toMatchObject({ id: 'caller', mode: 'steer' })
    expect(submitted[0]!.text).toContain('Make the column non-null with a default.')
    expect(submitted[0]!.from).toMatchObject({ kind: 'thread-report', taskId: out.advising, outcome: 'completed' })
  })

  it('asks the same advisor thread again while the reuse rule says it fits, and a new one when it does not', async () => {
    advisorOn()
    const { call } = await asker()
    const first = await call('advisor', {})
    const advisorSession = [...sessions.values()].find((entry) => entry.taskId === first.advising)!
    // Idle with a warm cache: the next question goes to the same thread.
    advisorSession.state = 'idle'
    const again = await call('advisor', { focus: 'And the index?' })
    expect(again.advising).toBe(first.advising)
    expect(submitted.at(-1)).toMatchObject({ id: advisorSession.id, mode: 'queue' })
    expect(submitted.at(-1)!.text).toContain('And the index?')
    // On another provider's model, it starts fresh.
    advisorStep = { id: 'b', provider: 'claude-code', model: 'opus', effort: 'medium' }
    const fresh = await call('advisor', {})
    expect(fresh.advising).not.toBe(first.advising)
  })

  it('still advises when agents may not start threads, and refuses once the advisor is turned off', async () => {
    advisorOn()
    ws.setAppState('app-preferences', { threadsStartThreads: false })
    const { call, registered } = await asker()
    expect(Object.keys(registered)).toEqual([
      'advisor',
      'thread_list',
      'repository_list',
      'thread_unarchive',
      'thread_done',
      'thread_reopen',
      'thread_update',
    ])
    expect((await call('advisor', {})).advising).toEqual(expect.any(String))
    advisorStep = null
    await expect(call('advisor', {})).rejects.toThrow(/turned off/)
  })
})

describe('Let threads start threads', () => {
  const off = () => ws.setAppState('app-preferences', { threadsStartThreads: false })

  it('offers reading, archiving, marking done and restoring to a thread that launches with it off', async () => {
    await callerIn(api)
    off()
    expect(Object.keys(tools('caller').registered)).toEqual([
      'advisor',
      'thread_list',
      'repository_list',
      'thread_unarchive',
      'thread_done',
      'thread_reopen',
      'thread_update',
    ])
  })

  it('refuses in a running thread once it is turned off, and refuses a paired host', async () => {
    await callerIn(api)
    const { call } = tools('caller')
    off()
    await expect(call('thread_start', { threads: [{ prompt: 'x' }] })).rejects.toThrow(/turned off/)
    await expect(
      service.startForHost({ id: 'd', kind: 'host', maxAccess: 'edits', role: 'owner' } as DeviceInfo, {
        thread: { prompt: 'x', project: 'web' },
        depth: 1,
        access: 'edits',
        settings: DEFAULT_AGENT_SETTINGS,
        from: { host: 'laptop', thread: 'Plan', request: '' },
      }),
    ).rejects.toThrow(/turned off/)
    expect(calls).not.toContain('tasks.create')
  })
})

describe('related threads', () => {
  it('lets a started thread see and message the thread that started it, but not its siblings or unrelated threads', async () => {
    await callerIn(api)
    approvals.push(true)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'API part' }, { prompt: 'Web part', repository: 'web' }],
    })
    const [apiThread, webThread] = out.started.map((entry: { threadId: string }) => entry.threadId)
    const status = await tools('started-1').call('thread_status', {})
    const starter = ws.getTask(apiThread).startedFrom!.taskId!
    expect(status.map((entry: { threadId: string; relation: string }) => [entry.threadId, entry.relation])).toEqual([
      [starter, 'starter'],
    ])
    await expect(tools('started-1').call('thread_message', { threadId: webThread, text: 'hi' })).rejects.toThrow(
      /not related/,
    )
    const other = await ws.createTask({ projectId: web.id, title: 'Unrelated', mode: 'current' })
    await expect(tools('started-1').call('thread_message', { threadId: other.id, text: 'hi' })).rejects.toThrow(
      /not related/,
    )
  })

  it('stops two threads from messaging each other without end', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = out.started[0].threadId
    for (let i = 0; i < 25; i++)
      await tools('caller').call('thread_message', { threadId: child, text: `ping ${i}`, mode: 'queue' })
    await tools('caller').call('thread_message', { threadId: child, text: 'are you there?', mode: 'queue' })
    await tools('caller').call('thread_message', { threadId: child, text: 'are you there?', mode: 'queue' })
    await expect(
      tools('caller').call('thread_message', { threadId: child, text: 'Are you there?', mode: 'queue' }),
    ).rejects.toThrow(/looks like a loop/)
  })

  it('reports each finished thread to the starting thread once', async () => {
    await callerIn(api, 'full', 'worktree')
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    await service.tick()
    expect(submitted).toEqual([])
    // The thread commits in the project's checkout during its turn, as the host follows it.
    await checkoutTurnStarted(ws, out.started[0].threadId)
    writeFileSync(join(apiRoot, 'migration.ts'), 'export const up = 1\n')
    execFileSync('git', ['add', '-A'], { cwd: apiRoot })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'migration'], {
      cwd: apiRoot,
    })
    const own = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: apiRoot, encoding: 'utf8' }).trim()
    await checkoutTurnEnded(ws, out.started[0].threadId)
    const child = sessions.get('started-1')!
    child.state = 'idle'
    // The report reads the thread's record, as the host keeps it.
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      child.id,
      JSON.stringify({ kind: 'text', text: 'Migration written and tested.' }),
    )
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]).toMatchObject({ id: 'caller', mode: 'queue' })
    expect(submitted[0]!.text).toContain(out.started[0].threadId)
    expect(submitted[0]!.text).toContain(': finished')
    // The report is a pointer: one line, the thread's words read with thread_status when needed.
    expect(submitted[0]!.text).not.toContain('Migration written and tested.')
    expect(submitted[0]!.text).not.toContain('\n')
    expect(submitted[0]!.text).toContain('report 29 chars')
    expect(submitted[0]!.text).toContain('thread_status with its threadId gives its full report.')
    // The transcript shows it as that thread's report, not as something the person wrote.
    expect(submitted[0]!.from).toEqual({
      kind: 'thread-report',
      taskId: out.started[0].threadId,
      title: 'Write the migration',
      outcome: 'completed',
      detail: 'Migration written and tested.',
      // Where its work stands: its own commit in the project's checkout, not yet on the remote.
      commit: own,
      pushed: false,
      delivery: 'local',
    })
    expect(submitted[0]!.text).toContain(`commit ${own.slice(0, 7)} · not pushed`)
    // The report hands the unpushed work to the thread that started it.
    expect(submitted[0]!.text).toContain('Its work waits on you: merge it, push it or open a pull request')
  })

  it('spends no turn of the starting thread on a thread the person stopped', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    await service.tick()
    sessions.get('started-1')!.state = 'stopped'
    await service.tick()
    await service.tick()
    // Nothing is needed of the starting thread: the stopped thread's row says so.
    expect(submitted).toEqual([])
  })

  it('says nothing of the checks a thread ran along the way', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    // An early failure and a later pass of the same check: history that only misled on the report.
    const run = (id: string, isError: boolean) =>
      [
        { kind: 'tool-use', toolUseId: id, name: 'Bash', summary: '', input: '{"command":"pnpm typecheck"}' },
        { kind: 'tool-result', toolUseId: id, isError, summary: '', content: [{ type: 'text', text: '' }] },
      ] as AgentEvent[]
    const record = [...run('a', true), ...run('b', false), { kind: 'text', text: 'Done.' }] as AgentEvent[]
    record.forEach((event, index) =>
      db
        .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
        .run(child.id, index + 1, JSON.stringify(event)),
    )
    events.set(child.id, record)
    await service.tick()
    await service.tick()
    expect(submitted[0]!.from).not.toHaveProperty('checks')
    expect(submitted[0]!.from).not.toHaveProperty('unobserved')
    expect(submitted[0]!.text).not.toContain('checks')
    expect(submitted[0]!.text).not.toContain('pnpm typecheck')
  })

  /** The thread's agent finishes with `text` as its last message, as the host records it. */
  const finish = (sessionId: string, text: string) => {
    sessions.get(sessionId)!.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      sessionId,
      JSON.stringify({ kind: 'text', text }),
    )
  }

  it('moves a thread whose pushed work it reports to Done, with an Undo card where the report arrived', async () => {
    const remote = mkdtempSync(join(tmpdir(), 'ramu-agent-threads-remote-'))
    execFileSync('git', ['init', '-q', '--bare', remote])
    execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: apiRoot })
    execFileSync('git', ['push', '-q', 'origin', 'main'], { cwd: apiRoot })
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Write the migration', checkout: 'worktree', scope: ['db/**'] }],
    })
    const threadId = out.started[0].threadId as string
    await service.tick()
    const cwd = ws.listBindings(threadId)[0]!.cwd
    const git = (...args: string[]) => execFileSync('git', args, { cwd })
    writeFileSync(join(cwd, 'migration.ts'), 'export {}\n')
    git('add', 'migration.ts')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'migration')
    git('push', '-q', 'origin', 'HEAD:main')
    finish('started-1', 'Migration pushed to main.')
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
    // The report says the commit is on the remote's main already, so the chat need not check it with Git.
    expect(submitted[0]!.from).toMatchObject({ landed: 'origin/main', delivery: 'landed' })
    expect(submitted[0]!.text).toMatch(/commit [0-9a-f]{7} on main/)
    // A structured completion counts what it changed against the scope it declared; the files are read on demand.
    expect(submitted[0]!.text).toContain('1 file changed, 1 outside its declared scope')
    expect(submitted[0]!.text).not.toContain('migration.ts')
    const [status] = await tools('caller').call('thread_status', { threadId, files: true })
    expect(status.files).toEqual({ changed: ['migration.ts'], outsideScope: ['migration.ts'] })
    expect(ws.getTask(threadId).doneAt).toEqual(expect.any(Number))
    expect(ws.getTask(threadId).status).not.toBe('archived')
    // The thread itself says why it closed, too, with its own Undo.
    expect(doneCards).toEqual([
      { id: 'caller', taskId: threadId, title: 'Write the migration', reason: 'delivered' },
      { id: 'started-1', taskId: threadId, title: 'Write the migration', reason: 'delivered' },
    ])
  })

  it('closes a thread that changed nothing once its report reaches the starting thread', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Explain the schema', checkout: 'worktree' }],
    })
    await service.tick()
    finish('started-1', 'The schema has one table.')
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
    // A branch with no commits of its own says nothing was committed: never its base's commit, nor that it is on main.
    expect(submitted[0]!.from).toMatchObject({ delivery: 'none' })
    expect(submitted[0]!.from).not.toHaveProperty('commit')
    expect(submitted[0]!.from).not.toHaveProperty('landed')
    expect(submitted[0]!.text).toContain('nothing committed')
    const threadId = out.started[0].threadId as string
    expect(ws.getTask(threadId).doneAt).toEqual(expect.any(Number))
    expect(doneCards).toEqual([
      { id: 'caller', taskId: threadId, title: 'Explain the schema' },
      { id: 'started-1', taskId: threadId, title: 'Explain the schema', reason: 'reported' },
    ])
  })

  it('leaves a thread with committed work that was never pushed open after it reports', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Write the migration', checkout: 'worktree' }],
    })
    const threadId = out.started[0].threadId as string
    await service.tick()
    const cwd = ws.listBindings(threadId)[0]!.cwd
    writeFileSync(join(cwd, 'migration.ts'), 'export {}\n')
    execFileSync('git', ['add', 'migration.ts'], { cwd })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'migration'], { cwd })
    const session = [...sessions.values()].find((entry) => entry.taskId === threadId)!
    finish(session.id, 'Migration committed.')
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(ws.getTask(threadId).doneAt ?? null).toBeNull()
    expect(doneCards).toEqual([])
  })

  it('keeps a thread open while it follows an open pull request', async () => {
    await callerIn(api)
    service.followsPullRequest = () => true
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Explain the schema', checkout: 'worktree' }],
    })
    await service.tick()
    finish('started-1', 'Opened the pull request.')
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(ws.getTask(out.started[0].threadId as string).doneAt ?? null).toBeNull()
  })

  it('marks a read-only review done and archives it once its report reaches the starting thread', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Review the dueDate change for bugs', readOnly: true }],
    })
    const threadId = out.started[0].threadId as string
    finish('started-1', 'No bugs found.')
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(ws.getTask(threadId)).toMatchObject({ status: 'archived', doneAt: expect.any(Number) })
    expect(archiveCards).toEqual([{ id: 'caller', taskId: threadId, title: expect.any(String) }])
  })

  it('leaves a review a routine sends into in Done, where its next run opens it again', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Review the dueDate change for bugs', readOnly: true }],
    })
    const threadId = out.started[0].threadId as string
    service.routinesInto = (taskId) => (taskId === threadId ? ['Morning brief'] : [])
    finish('started-1', 'No bugs found.')
    await service.tick()
    await service.tick()
    expect(ws.getTask(threadId)).toMatchObject({ status: 'idle', doneAt: expect.any(Number) })
    expect(archiveCards).toEqual([])
  })

  it('closes a finished thread that left commands running, but not one the person pinned or wrote in', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Explain the auth change' }, { prompt: 'Explain the schema' }, { prompt: 'Explain the API' }],
    })
    const [left, pinned, written] = out.started.map((entry: { threadId: string }) => entry.threadId) as string[]
    doneImpact = { ...doneImpact, commands: 1, servers: 1 }
    await service.tick()
    ws.setPinned(pinned!, true)
    const session = (taskId: string) => [...sessions.values()].find((entry) => entry.taskId === taskId)!
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 2, ?)').run(
      session(written!).id,
      JSON.stringify({ kind: 'user', text: 'Keep going on this with me.' }),
    )
    for (const taskId of [left!, pinned!, written!]) finish(session(taskId).id, 'Explained.')
    await service.tick()
    await service.tick()
    expect(ws.getTask(left!).doneAt).toEqual(expect.any(Number))
    expect(ws.getTask(pinned!).doneAt ?? null).toBeNull()
    expect(ws.getTask(written!).doneAt ?? null).toBeNull()
  })

  /** The sweep runs once a minute; tests ask for it now. */
  const sweep = async () => {
    ;(service as unknown as { nextSweep: number }).nextSweep = 0
    await service.tick()
  }

  it('closes a thread once the starting thread merged its commits, and a later message reopens it', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Write the migration', checkout: 'worktree' }],
    })
    const threadId = out.started[0].threadId as string
    await service.tick()
    const cwd = ws.listBindings(threadId)[0]!.cwd
    writeFileSync(join(cwd, 'migration.ts'), 'export {}\n')
    execFileSync('git', ['add', 'migration.ts'], { cwd })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'migration'], { cwd })
    const session = [...sessions.values()].find((entry) => entry.taskId === threadId)!
    finish(session.id, 'Migration committed.')
    await service.tick()
    await service.tick()
    await sweep()
    // Only its own branch holds the commit, so it stays in view.
    expect(ws.getTask(threadId).doneAt ?? null).toBeNull()
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-ff', branch, '-m', 'merge'],
      {
        cwd: apiRoot,
      },
    )
    await sweep()
    expect(ws.getTask(threadId).doneAt).toEqual(expect.any(Number))

    await tools('caller').call('thread_message', { threadId, text: 'Add the index too.' })
    expect(ws.getTask(threadId).doneAt ?? null).toBeNull()
    // Reopened and nothing new finished: it does not close again on the old report.
    await sweep()
    expect(ws.getTask(threadId).doneAt ?? null).toBeNull()
  })

  it('leaves a thread with uncommitted files open, and one the person reopened', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Draft the migration', checkout: 'worktree' }, { prompt: 'Explain the schema' }],
    })
    const [dirty, reopened] = out.started.map((entry: { threadId: string }) => entry.threadId) as string[]
    await service.tick()
    writeFileSync(join(ws.listBindings(dirty!)[0]!.cwd, 'draft.ts'), 'export {}\n')
    const session = (taskId: string) => [...sessions.values()].find((entry) => entry.taskId === taskId)!
    finish(session(dirty!).id, 'Drafted.')
    finish(session(reopened!).id, 'Explained.')
    await service.tick()
    await service.tick()
    await sweep()
    expect(ws.getTask(dirty!).doneAt ?? null).toBeNull()
    expect(ws.getTask(reopened!).doneAt).toEqual(expect.any(Number))
    ws.setDone(reopened!, false)
    service.rejoin(reopened!)
    await sweep()
    expect(ws.getTask(reopened!).doneAt ?? null).toBeNull()
  })

  it('marks a started thread’s brief as the starting thread’s message, not the person’s', async () => {
    const { task } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    expect(startedWith).toEqual([
      [],
      [],
      { kind: 'thread-message', taskId: task.id, title: task.title, detail: 'Write the migration' },
    ])
    const brief = (events.get('started-1')![0] as { text: string }).text
    expect(brief).toContain('the person did not write it')
  })

  it('sends one final report when the thread finishes and is then stopped', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    events.set(child.id, [
      { kind: 'tool-use', toolUseId: 'c1', name: 'Bash', summary: '', input: JSON.stringify({ command: 'pnpm test' }) },
      { kind: 'tool-result', toolUseId: 'c1', isError: false, summary: '', content: [{ type: 'text', text: 'ok' }] },
    ] as AgentEvent[])
    child.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      child.id,
      JSON.stringify({ kind: 'text', text: 'Migration written and tested.' }),
    )
    await service.tick()
    expect(submitted).toHaveLength(1)
    // The runs along the way are not reported.
    expect(submitted[0]!.from).not.toHaveProperty('checks')
    expect(submitted[0]!.text).not.toContain('checks')
    // Marking it done ends it again as interrupted, with the same last words: that is not news.
    child.state = 'restored'
    await service.tick()
    child.state = 'stopped'
    await service.tick()
    expect(submitted).toHaveLength(1)
  })

  it('waits for the thread’s helpers, and reports again only when what it says changes', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Merge the QA docs' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    const record = (seq: number, event: object) =>
      db
        .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
        .run(child.id, seq, JSON.stringify(event))
    record(1, { kind: 'text', text: 'Merges started in the background.' })
    record(2, { kind: 'agent', agentId: 'a1', status: 'running', taskType: 'local_agent' })
    await service.tick()
    expect(submitted).toEqual([])
    db.prepare("UPDATE agent_events SET event = json_set(event, '$.status', 'completed') WHERE seq = 2").run()
    record(3, { kind: 'text', text: 'All five merges are done.' })
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.from).toMatchObject({ detail: 'All five merges are done.' })
    // A background command's output moves the thread on without changing what it would report.
    record(4, { kind: 'agent', agentId: 'b1', status: 'completed', taskType: 'local_bash' })
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
  })

  it('hands a stopped starting thread its reports to hold, and leaves the threads it started at work', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    sessions.get('caller')!.state = 'stopped'
    sessions.get('started-1')!.state = 'idle'
    says('started-1', 2, 'Migration written.')
    await service.tick()
    // The dispatcher keeps it in the paused queue; see the delivery and agent tests.
    expect(submitted).toEqual([expect.objectContaining({ id: 'caller', mode: 'queue' })])
    expect(interrupted).toEqual([])
  })

  it('keeps the started thread’s group when the starting thread is deleted', async () => {
    const { task } = await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    await ws.deleteTask(task.id, false)
    expect(ws.getTask(out.started[0].threadId).startedFrom).toMatchObject({ taskId: null, title: null })
  })
})

describe('a thread and threads it did not start', () => {
  const setup = async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat', chat.id)
    const other = await ws.createTask({ projectId: web.id, title: 'Revamp the sidebar', mode: 'current' })
    session('other', other.id).state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      'other',
      JSON.stringify({ kind: 'text', text: 'Sidebar plan drafted.' }),
    )
    db.exec('PRAGMA foreign_keys = ON')
    return { chat, other }
  }

  it('messages any thread on the host, follows it, and gets its next report', async () => {
    const { chat, other } = await setup()
    const status = await tools('chat').call('thread_status', { threadId: other.id })
    expect(status).toEqual([expect.objectContaining({ threadId: other.id, relation: 'unrelated', state: 'completed' })])
    const out = await tools('chat').call('thread_message', {
      threadId: other.id,
      text: 'Here is the brief.',
      mode: 'queue',
    })
    expect(out).toMatchObject({ sent: true, following: true })
    expect(submitted).toHaveLength(1)
    expect(submitted[0]).toMatchObject({ id: 'other', mode: 'queue' })
    expect(submitted[0]!.text).toContain('Message from the thread "Ramu"')
    expect(submitted[0]!.from).toMatchObject({ kind: 'thread-message', taskId: chat.id, detail: 'Here is the brief.' })
    expect(ws.getTask(other.id).followedBy).toEqual([{ taskId: chat.id, title: 'Ramu' }])
    expect(await tools('chat').call('thread_status', {})).toEqual([
      expect.objectContaining({ threadId: other.id, relation: 'following' }),
    ])
    // What the thread said before the message is not news; what it says after is.
    await service.tick()
    expect(submitted).toHaveLength(1)
    takes('other', 2)
    says('other', 3, 'Brief applied.')
    await service.tick()
    expect(submitted).toHaveLength(2)
    expect(submitted[1]).toMatchObject({ id: 'chat', from: { kind: 'thread-report', taskId: other.id } })
    expect(submitted[1]!.from).toMatchObject({ detail: 'Brief applied.' })
    // That was the reply: the link is gone, and what the thread does next is its own.
    expect(ws.getTask(other.id).followedBy).toBeUndefined()
    says('other', 4, 'Also tidied the header.')
    await service.tick()
    expect(submitted).toHaveLength(2)
    // Another message asks for another reply.
    const again = await tools('chat').call('thread_message', {
      threadId: other.id,
      text: 'One more thing.',
      mode: 'queue',
    })
    expect(again).toMatchObject({ sent: true, threadId: other.id, mode: 'queue', following: true })
  })

  it('still reports to a conversation’s thread after a restart left it restored, and to a stopped one', async () => {
    const { chat, other } = await setup()
    inConversation(chat.id)
    await tools('chat').call('thread_message', { threadId: other.id, text: 'Here is the brief.', mode: 'queue' })
    sessions.get('chat')!.state = 'restored'
    takes('other', 2)
    says('other', 3, 'Brief applied.')
    await service.tick()
    expect(submitted).toHaveLength(2)
    expect(submitted[1]).toMatchObject({ id: 'chat', from: { kind: 'thread-report', taskId: other.id } })
    await tools('chat').call('thread_message', { threadId: other.id, text: 'Now the header.', mode: 'queue' })
    sessions.get('chat')!.state = 'stopped'
    takes('other', 4)
    says('other', 5, 'Header done.')
    await service.tick()
    // Handed to the stopped thread, whose paused queue holds it until the person writes there.
    expect(submitted).toHaveLength(4)
    expect(submitted[3]).toMatchObject({ id: 'chat', from: { kind: 'thread-report', taskId: other.id } })
    expect(ws.getTask(other.id).followedBy).toBeUndefined()
  })

  it('stops following when the person unlinks it', async () => {
    const { other } = await setup()
    await tools('chat').call('thread_message', { threadId: other.id, text: 'Here is the brief.', mode: 'queue' })
    service.unfollow(other.id)
    expect(ws.getTask(other.id).followedBy).toBeUndefined()
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 2, ?)').run(
      'other',
      JSON.stringify({ kind: 'text', text: 'Brief applied.' }),
    )
    await service.tick()
    expect(submitted).toHaveLength(1)
    await expect(tools('chat').call('thread_status', {})).resolves.toEqual([])
  })

  it('reads several threads at once, briefly, and only those that changed since a time', async () => {
    const { other } = await setup()
    const quiet = await ws.createTask({ projectId: api.id, title: 'Quiet one', mode: 'current' })
    session('quiet', quiet.id).state = 'idle'
    const { call } = tools('chat')
    const both = await call('thread_status', { threadIds: [other.id, quiet.id] })
    expect(both.map((row: { threadId: string }) => row.threadId)).toEqual([other.id, quiet.id])
    expect(both[0]).toMatchObject({ latest: 'Sidebar plan drafted.' })
    const brief = await call('thread_status', { threadIds: [other.id], brief: true })
    expect(brief).toEqual([
      {
        threadId: other.id,
        title: 'Revamp the sidebar',
        repository: 'web',
        state: 'completed',
        relation: 'unrelated',
        lastActiveAt: expect.any(String),
      },
    ])
    await expect(
      call('thread_status', { threadIds: [other.id, '00000000-0000-4000-8000-000000000000'] }),
    ).rejects.toThrow(/deleted or never existed/)
    // The sidebar thread records something after the cut-off; the quiet one recorded nothing since it was made.
    const cutoff = Date.now() + 60_000
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 2, ?)').run(
      'other',
      JSON.stringify({ kind: 'text', text: 'Sidebar done.', at: cutoff + 1 }),
    )
    const changed = await call('thread_status', {
      threadIds: [other.id, quiet.id],
      changedSince: new Date(cutoff).toISOString(),
    })
    expect(changed).toEqual([expect.objectContaining({ threadId: other.id, latest: 'Sidebar done.' })])
    await expect(call('thread_status', { threadIds: [other.id], changedSince: 'yesterday' })).rejects.toThrow(
      /ISO time/,
    )
  })

  it('keeps thread_status without ids to the most recently active related threads when limited', async () => {
    const { other } = await setup()
    const { call } = tools('chat')
    await call('thread_message', { threadId: other.id, text: 'Here is the brief.', mode: 'queue' })
    const second = await ws.createTask({ projectId: api.id, title: 'Second', mode: 'current' })
    session('second', second.id).state = 'idle'
    await call('thread_message', { threadId: second.id, text: 'And this.', mode: 'queue' })
    expect(await call('thread_status', {})).toHaveLength(2)
    expect(await call('thread_status', { limit: 1 })).toHaveLength(1)
  })

  it('refuses archived and deleted threads with a clear error', async () => {
    const { other } = await setup()
    ws.setArchived(other.id, true)
    await expect(tools('chat').call('thread_message', { threadId: other.id, text: 'hi' })).rejects.toThrow(/archived/)
    await expect(
      tools('chat').call('thread_message', { threadId: '00000000-0000-4000-8000-000000000000', text: 'hi' }),
    ).rejects.toThrow(/deleted or never existed/)
    expect(submitted).toEqual([])
  })

  it('still refuses a thread another thread started messaging or checking a thread it is not related to', async () => {
    const { other } = await setup()
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    submitted.length = 0
    await expect(tools('started-1').call('thread_message', { threadId: other.id, text: 'hi' })).rejects.toThrow(
      /not related/,
    )
    await expect(tools('started-1').call('thread_status', { threadId: other.id })).rejects.toThrow(/not related/)
    expect(submitted).toEqual([])
    expect(ws.getTask(other.id).followedBy).toBeUndefined()
  })
})

describe('reports across a restart', () => {
  const record = (sessionId: string, seq: number, event: object) => {
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
      sessionId,
      seq,
      JSON.stringify(event),
    )
  }
  /** Ramu's chat following threads, each in the state given, with what it last said already reported. */
  const following = async (states: AgentSessionInfo['state'][]) => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat', chat.id).state = 'idle'
    inConversation(chat.id)
    const threads: string[] = []
    for (const [index, state] of states.entries()) {
      const task = await ws.createTask({ projectId: web.id, title: `Thread ${index}`, mode: 'current' })
      session(`t${index}`, task.id).state = state
      record(`t${index}`, 1, { kind: 'text', text: `Thread ${index} says where it is.` })
      service.followThread(task.id, chat.id)
      threads.push(task.id)
    }
    return threads
  }
  /**
   * The host stops and starts again: every session that was not stopped reads as restored, and only the turns that were
   * running then are recorded as interrupted, as restart recovery does.
   */
  const restart = (running: string[]) => {
    for (const info of sessions.values()) if (!['stopped', 'failed'].includes(info.state)) info.state = 'restored'
    for (const id of running)
      db.prepare('INSERT INTO agent_interrupted_turns (session_id, at) VALUES (?, ?)').run(id, Date.now())
    service = restartService()
  }

  it('sends nothing for threads that had finished before the restart', async () => {
    await following(['idle', 'idle', 'idle'])
    restart([])
    await service.tick()
    await service.tick()
    expect(submitted).toEqual([])
    expect(await tools('chat').call('thread_status', {})).toEqual(
      Array.from({ length: 3 }, () => expect.objectContaining({ state: 'completed' })),
    )
  })

  it('reports a turn the restart interrupted once, and nothing for one that resumes by itself', async () => {
    const [interruptedThread, finished, resuming] = await following(['running', 'idle', 'running'])
    restart(['t0', 't2'])
    recovering.add('t2')
    await service.tick()
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.text).toContain(`(threadId ${interruptedThread}): was interrupted`)
    expect(submitted[0]!.text).not.toContain(finished)
    expect(submitted[0]!.text).not.toContain(resuming)
    expect(submitted[0]!.from).toMatchObject({ kind: 'thread-report', outcome: 'interrupted' })
    // Its turn runs again, as recovery leaves it, and still nothing says it was interrupted.
    recovering.delete('t2')
    db.prepare('DELETE FROM agent_interrupted_turns WHERE session_id = ?').run('t2')
    sessions.get('t2')!.state = 'running'
    await service.tick()
    expect(submitted).toHaveLength(1)
  })

  it('says a first run interrupted before any output did nothing, never that it finished', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Speed up landing' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    record(child.id, 1, { kind: 'result', isError: false, text: 'interrupted', costUsd: null })
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.text).toContain(
      `(threadId ${out.started[0].threadId}): interrupted before it started, did nothing`,
    )
    expect(submitted[0]!.text).not.toContain(': finished')
    expect(submitted[0]!.from).toMatchObject({ outcome: 'interrupted' })
  })

  it('never says a thread that ended with no message finished', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Speed up landing' }] })
    sessions.get('started-1')!.state = 'idle'
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.text).not.toContain('it finished')
    expect(submitted[0]!.from).toMatchObject({ outcome: 'interrupted' })
  })

  it('delivers a report once to a thread that both started and follows the thread', async () => {
    const { task } = await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    db.prepare(
      'INSERT INTO thread_followers (follower_task_id, target_task_id, reported, created_at) VALUES (?, ?, NULL, ?)',
    ).run(task.id, out.started[0].threadId, Date.now())
    sessions.get('started-1')!.state = 'idle'
    record('started-1', 1, { kind: 'text', text: 'Migration written.' })
    await service.tick()
    await service.tick()
    service = restartService()
    await service.tick()
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.from).toMatchObject({ detail: 'Migration written.' })
  })
})

describe('thread_done and thread_unarchive', () => {
  const said = (sessionId: string, seq: number, kind: 'text' | 'user', text: string) => {
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
      sessionId,
      seq,
      JSON.stringify({ kind, text }),
    )
    db.exec('PRAGMA foreign_keys = ON')
  }
  const ramuChat = async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat', chat.id)
    const other = await ws.createTask({ projectId: api.id, title: 'Revamp the sidebar', mode: 'current' })
    session('other', other.id).state = 'idle'
    said('other', 1, 'text', 'Sidebar merged.')
    return { chat, other }
  }

  it('offers no tool that archives a thread', async () => {
    await ramuChat()
    await callerIn(web)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    for (const session of ['chat', 'caller', 'started-1'])
      expect(tools(session).registered.thread_archive).toBeUndefined()
  })

  it('brings back a thread the person archived', async () => {
    const { other } = await ramuChat()
    ws.setArchived(other.id, true)
    expect(await tools('chat').call('thread_unarchive', { threadId: other.id })).toMatchObject({ archived: false })
    expect(ws.getTask(other.id)).toMatchObject({ archivedAt: null, archivedBy: null })
    expect(ws.getTask(other.id).status).not.toBe('archived')
    expect(await tools('chat').call('thread_unarchive', { threadId: other.id })).toMatchObject({
      note: 'It was not archived.',
    })
  })

  it('marks a thread done itself once its turn ends, and the person writing to it keeps it open', async () => {
    await callerIn(api)
    approvals.push(true)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Write the migration' }, { prompt: 'Write the docs' }],
    })
    const [first, second] = out.started.map((entry: { threadId: string }) => entry.threadId) as string[]
    expect(await tools('started-1').call('thread_done', {})).toMatchObject({ marking: true, threadId: first })
    await tools('started-2').call('thread_done', {})
    expect(doneCards).toEqual([
      { id: 'started-1', taskId: first, title: 'Write the migration', afterTurn: true },
      { id: 'started-2', taskId: second, title: 'Write the docs', afterTurn: true },
    ])
    await service.tick()
    expect(ws.getTask(first!).doneAt).toBeFalsy()
    said('started-2', 5, 'user', 'Wait, one more thing.')
    for (const id of ['started-1', 'started-2']) sessions.get(id)!.state = 'idle'
    said('started-1', 1, 'text', 'Ready for review.')
    await service.tick()
    await service.tick()
    expect(ws.getTask(first!).doneAt).toBeTruthy()
    expect(ws.getTask(first!).status).not.toBe('archived')
    expect(ws.getTask(second!).doneAt).toBeFalsy()
  })

  it('lets a thread the person talks to mark a thread done and reopen it, refusing one that still runs things unless forced', async () => {
    const { other } = await ramuChat()
    doneImpact = { ...doneImpact, commands: 1, browserTabs: 2 }
    await expect(tools('chat').call('thread_done', { threadId: other.id })).rejects.toThrow(
      /1 background command, 2 browser tabs/,
    )
    expect(ws.getTask(other.id).doneAt).toBeFalsy()
    // The person's routines are named, never paused.
    service.routinesInto = (taskId) => (taskId === other.id ? ['Morning brief'] : [])
    expect(await tools('chat').call('thread_done', { threadId: other.id, force: true })).toMatchObject({
      done: true,
      routines: ['Morning brief'],
      routinesNote: expect.stringContaining('left as they are'),
    })
    service.routinesInto = () => []
    expect(ws.getTask(other.id).doneAt).toBeTruthy()
    expect(doneCards).toEqual([{ id: 'chat', taskId: other.id, title: 'Revamp the sidebar' }])
    expect(await tools('chat').call('thread_done', { threadId: other.id })).toMatchObject({
      note: 'It was already done.',
    })
    expect(await tools('chat').call('thread_reopen', { threadId: other.id })).toMatchObject({ done: false })
    expect(ws.getTask(other.id).doneAt).toBeFalsy()
  })

  it('asks the service again before it refuses for an open pull request', async () => {
    const { other } = await ramuChat()
    const read = vi.fn(async (_id: string, _fresh?: boolean) => 'open' as 'open' | 'merged')
    service.readPullRequest = read
    await expect(tools('chat').call('thread_done', { threadId: other.id })).rejects.toThrow('still open')
    expect(read.mock.calls.map(([, fresh]) => fresh)).toEqual([false, true])
    // Landed by a push to main: what was last seen still says open.
    read.mockImplementation(async (_id, fresh) => (fresh ? 'merged' : 'open'))
    expect(await tools('chat').call('thread_done', { threadId: other.id })).toMatchObject({ done: true })
    expect(ws.getTask(other.id).doneAt).toBeTruthy()
  })

  it('marks a running thread done once its turn ends, or now with force, as the person’s Mark done does', async () => {
    const { other } = await ramuChat()
    sessions.get('other')!.state = 'running'
    expect(await tools('chat').call('thread_done', { threadId: other.id })).toMatchObject({
      marking: true,
      queued: true,
      threadId: other.id,
    })
    expect(doneCards).toEqual([{ id: 'chat', taskId: other.id, title: 'Revamp the sidebar', afterTurn: true }])
    expect(await tools('chat').call('thread_update', { threadId: other.id, state: 'done' })).toMatchObject({
      changed: ['state'],
    })
    await service.tick()
    await service.tick()
    expect(ws.getTask(other.id).doneAt).toBeFalsy()
    sessions.get('other')!.state = 'idle'
    said('other', 2, 'text', 'Sidebar shipped.')
    await service.tick()
    await service.tick()
    expect(ws.getTask(other.id).doneAt).toBeTruthy()

    await tools('chat').call('thread_reopen', { threadId: other.id })
    sessions.get('other')!.state = 'running'
    expect(await tools('chat').call('thread_done', { threadId: other.id, force: true })).toMatchObject({ done: true })
    expect(ws.getTask(other.id).doneAt).toBeTruthy()
  })

  it('keeps a thread open whose message was edited, though the new one takes the old one’s number', async () => {
    const { other } = await ramuChat()
    sessions.get('other')!.state = 'running'
    said('other', 5, 'user', 'Add a footer.')
    await tools('chat').call('thread_done', { threadId: other.id })
    // The person edits that message: the conversation goes back to before it and the new one is number 5 too.
    service.conversationCut('other')
    sessions.get('other')!.state = 'idle'
    said('other', 6, 'text', 'Header done.')
    await service.tick()
    await service.tick()
    expect(ws.getTask(other.id).doneAt).toBeFalsy()
  })

  it('keeps a running thread open when the person writes to it before its turn ends', async () => {
    const { other } = await ramuChat()
    sessions.get('other')!.state = 'running'
    await tools('chat').call('thread_done', { threadId: other.id })
    said('other', 5, 'user', 'Keep going with the footer too.')
    sessions.get('other')!.state = 'idle'
    said('other', 6, 'text', 'Footer done.')
    await service.tick()
    await service.tick()
    expect(ws.getTask(other.id).doneAt).toBeFalsy()
  })

  it('marks a thread done at once with force when only a stuck wish or a blocked goal is left', async () => {
    const { other } = await ramuChat()
    sessions.get('other')!.state = 'running'
    await tools('chat').call('thread_done', { threadId: other.id })
    // Its turn ended but a goal check kept it "running": the wish does not stop a forced Mark done.
    sessions.get('other')!.state = 'idle'
    sessionGoals.set('other', { id: 'g', status: 'active', objective: 'Ship', createdAt: 1 })
    expect(await tools('chat').call('thread_done', { threadId: other.id })).toMatchObject({ marking: true })
    expect(await tools('chat').call('thread_done', { threadId: other.id, force: true })).toMatchObject({ done: true })
    expect(ws.getTask(other.id).doneAt).toBeTruthy()

    // A goal that is only blocked asks nothing of the person, so it is no reason to wait.
    await tools('chat').call('thread_reopen', { threadId: other.id })
    sessionGoals.set('other', { id: 'g', status: 'blocked', objective: 'Ship', createdAt: 1 })
    expect(await tools('chat').call('thread_done', { threadId: other.id, force: true })).toMatchObject({ done: true })
    expect(ws.getTask(other.id).doneAt).toBeTruthy()
  })

  it('closes the goal when a thread calls thread_done, so a goal check starts no turn and the thread lands in Done', async () => {
    await callerIn(api)
    approvals.push(true)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const started = out.started[0].threadId as string
    sessionGoals.set('started-1', { id: 'g', status: 'active', objective: 'Migrate', createdAt: 1 })
    sessions.get('started-1')!.state = 'running'
    await tools('started-1').call('thread_done', {})
    expect(sessionGoals.get('started-1')).toMatchObject({ status: 'paused', closed: expect.anything() })
    sessions.get('started-1')!.state = 'idle'
    said('started-1', 1, 'text', 'Migration written.')
    await service.tick()
    await service.tick()
    expect(ws.getTask(started).doneAt).toBeTruthy()
    expect(service.cancelDone(started)).toBe(false)
  })

  describe('a merged pull request', () => {
    const merged = { number: 12, title: 'Migrate', url: 'https://github.com/o/r/pull/12', baseBranch: 'main' }
    const finished = async () => {
      await callerIn(api)
      approvals.push(true)
      const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
      sessions.get('started-1')!.state = 'idle'
      said('started-1', 1, 'text', 'Migration written.')
      return out.started[0].threadId as string
    }

    it('marks an idle thread done and tells whoever started it, without waking the thread', async () => {
      const started = await finished()
      sessionGoals.set('started-1', { id: 'g', status: 'completed', objective: 'Migrate', createdAt: 1 })
      const before = submitted.length
      expect(await service.idleAfterMerge('started-1')).toBe(true)
      await service.doneAfterMerge('started-1', merged)
      expect(ws.getTask(started).doneAt).toBeTruthy()
      expect(doneCards.at(-1)).toMatchObject({ id: 'started-1', taskId: started, reason: 'pull-request' })
      await service.tick()
      await service.tick()
      expect(submitted.filter((entry) => entry.id === 'started-1')).toEqual([])
      const report = submitted.slice(before).find((entry) => entry.id === 'caller')
      expect(report?.text).toContain('Pull request #12')
      expect(report?.text).toContain('was merged into main')
    })

    it('leaves a thread open whose goal is not reached, also once the person clears that goal', async () => {
      const started = await finished()
      for (const status of ['active', 'paused', 'blocked']) {
        sessionGoals.set('started-1', { id: 'g', status, objective: 'Migrate', createdAt: 1 })
        expect(await service.idleAfterMerge('started-1')).toBe(false)
        expect(await service.staysOpen(started)).toBe(true)
      }
      // The order of events in a thread that landed in Done by itself: its goal paused, its work handed on, the goal
      // cleared, the thread opened. Nothing that looks at finished threads afterwards may close it.
      service.keepOpen(started)
      sessionGoals.delete('started-1')
      ws.markOpened([started])
      expect(await service.idleAfterMerge('started-1')).toBe(false)
      expect(await service.staysOpen(started)).toBe(true)
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        for (let pass = 0; pass < 3; pass++) {
          vi.setSystemTime(Date.now() + 120_000)
          await service.tick()
        }
      } finally {
        vi.useRealTimers()
      }
      expect(ws.getTask(started).doneAt).toBeFalsy()
      expect(doneCards).toEqual([])
      // Something new to do ends that: once it is finished the thread closes as any other.
      said('started-1', 2, 'user', 'Rename the column too.')
      said('started-1', 3, 'text', 'Renamed.')
      expect(await service.staysOpen(started)).toBe(false)
    })

    it('leaves a thread open that was reopened, or has messages waiting', async () => {
      const started = await finished()
      ws.setDone(started, true)
      ws.setDone(started, false)
      service.rejoin(started)
      expect(await service.idleAfterMerge('started-1')).toBe(false)
      said('started-1', 2, 'user', 'Go on.')
      said('started-1', 3, 'text', 'Done.')
      expect(await service.idleAfterMerge('started-1')).toBe(true)
      waiting.set('started-1', [{ id: 'm', text: 'And the docs' }] as never)
      expect(await service.staysOpen(started)).toBe(true)
    })

    it('leaves a thread open that went on to a next branch after the merge', async () => {
      await callerIn(api)
      approvals.push(true)
      const out = await tools('caller').call('thread_start', {
        threads: [{ prompt: 'Write the migration', checkout: 'worktree' }],
      })
      const started = out.started[0].threadId as string
      await service.tick()
      sessions.get('started-1')!.state = 'idle'
      said('started-1', 1, 'text', 'Migration written.')
      const cwd = ws.listBindings(started)[0]!.cwd
      const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
      const commit = (file: string) => {
        writeFileSync(join(cwd, file), 'export {}\n')
        git('add', file)
        git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', file)
        return git('rev-parse', 'HEAD')
      }
      // Merged as one squashed commit: its own commit never reaches the main branch.
      const head = commit('migration.ts')
      expect(await service.staysOpen(started)).toBe(true)
      service.mergedHeads = () => [head]
      expect(await service.idleAfterMerge('started-1')).toBe(true)
      writeFileSync(join(cwd, 'next.ts'), 'export {}\n')
      expect(await service.idleAfterMerge('started-1')).toBe(false)
      git('checkout', '-q', '-b', 'next')
      commit('next.ts')
      expect(await service.idleAfterMerge('started-1')).toBe(false)
    })

    it('leaves a thread with a queued message, a question or running work to be woken', async () => {
      await finished()
      waiting.set('started-1', [{ id: 'm', text: 'One more thing' }] as never)
      expect(await service.idleAfterMerge('started-1')).toBe(false)
      waiting.delete('started-1')
      openQuestions.set('started-1', [{ id: 'q', questions: [] }])
      expect(await service.idleAfterMerge('started-1')).toBe(false)
      openQuestions.delete('started-1')
      doneImpact = { ...doneImpact, servers: 1 }
      expect(await service.idleAfterMerge('started-1')).toBe(false)
      doneImpact = { ...doneImpact, servers: 0 }
      sessions.get('started-1')!.state = 'running'
      expect(await service.idleAfterMerge('started-1')).toBe(false)
      sessions.get('started-1')!.state = 'idle'
      expect(await service.idleAfterMerge('started-1')).toBe(true)
    })
  })

  it('leaves a thread waiting for the person open until it is answered, and refuses one this thread did not start', async () => {
    const { other } = await ramuChat()
    sessions.get('other')!.state = 'needs-input'
    openQuestions.set('other', [{ id: 'q', questions: [] }])
    // Even force does not take what the person was asked away from them.
    expect(await tools('chat').call('thread_done', { threadId: other.id, force: true })).toMatchObject({
      marking: true,
      queued: true,
      next: 'Tell the person it waits for them, then end your turn.',
    })
    expect(ws.getTask(other.id).doneAt).toBeFalsy()
    service.cancelDone(other.id)
    openQuestions.delete('other')
    sessions.get('other')!.state = 'idle'
    await callerIn(web)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    await expect(tools('started-1').call('thread_done', { threadId: other.id })).rejects.toThrow(
      /may mark done only itself and the threads it started/,
    )
    expect(ws.getTask(other.id).doneAt).toBeFalsy()
  })
})

describe('threads.startInProject', () => {
  it('starts one thread in a project here for a person on another host, with nothing to report back to', async () => {
    const out = await service.startInProject(
      { projectId: web.id, title: 'Show dueDate', prompt: 'Show dueDate at checkout' },
      DEFAULT_AGENT_SETTINGS,
    )
    expect(out.error).toBeUndefined()
    const task = ws.getTask(out.taskId)
    expect(task.projectId).toBe(web.id)
    expect(task.title).toBe('Show dueDate')
    // Nothing reports back, so the thread lists as the person's own.
    expect(task.startedFrom).toBeUndefined()
    expect((events.get('started-1')![0] as { text: string }).text).toBe('Show dueDate at checkout')
    await service.tick()
    expect(submitted).toEqual([])
  })
})

describe('threads the host starts for Ramu', () => {
  const failing = (requestId: string) => ({
    projectId: api.id,
    title: 'Fix checks: #7',
    prompt: 'The checks on pull request #7 failed.',
    subject: `checks:${api.id}/7`,
    requestId,
  })

  it('starts a thread Ramu owns, which reports to no thread', async () => {
    const out = await service.startForRamu(failing('checks-1'), DEFAULT_AGENT_SETTINGS)
    expect(out).toMatchObject({ sessionId: 'started-1', continued: false })
    const task = ws.getTask(out.taskId)
    expect(task.projectId).toBe(api.id)
    expect(task.title).toBe('Fix checks: #7')
    expect(threadStarter(task, (id) => ws.getTask(id))).toEqual({ kind: 'ramu' })
    expect(recorded).toEqual([])
    sessions.set('started-1', { ...sessions.get('started-1')!, state: 'idle' } as AgentSessionInfo)
    await service.tick()
    expect(submitted).toEqual([])
  })

  it('gives a thread Ramu starts its own worktree when that is the project default', async () => {
    checkoutDefault = 'worktree'
    const out = await service.startForRamu(failing('checks-w'), DEFAULT_AGENT_SETTINGS)
    expect(ws.getTask(out.taskId).mode).toBe('worktree')
  })

  it('continues the same thread on a repeat failure, and finds it again on a retry', async () => {
    const first = await service.startForRamu(failing('checks-1'), DEFAULT_AGENT_SETTINGS)
    const retry = await service.startForRamu(failing('checks-1'), DEFAULT_AGENT_SETTINGS)
    expect(retry.taskId).toBe(first.taskId)
    expect(submitted).toEqual([])
    const again = await service.startForRamu(failing('checks-2'), DEFAULT_AGENT_SETTINGS)
    expect(again).toEqual({ taskId: first.taskId, sessionId: first.sessionId, continued: true })
    expect(submitted.at(-1)).toMatchObject({
      id: first.sessionId,
      text: expect.stringContaining('checks on pull request'),
    })
    expect(ws.listTasks().filter((task) => task.projectId === api.id)).toHaveLength(1)
  })

  it('starts a new thread when the old one is archived', async () => {
    const first = await service.startForRamu(failing('checks-1'), DEFAULT_AGENT_SETTINGS)
    ws.setTaskStatus(first.taskId, 'archived')
    const again = await service.startForRamu(failing('checks-2'), DEFAULT_AGENT_SETTINGS)
    expect(again.continued).toBe(false)
    expect(again.taskId).not.toBe(first.taskId)
  })
})

describe('threads another host asks for', () => {
  const device = { id: 'dev1', name: 'studio', kind: 'host', maxAccess: 'edits', role: 'owner' } as DeviceInfo
  const request = (extra: Partial<RemoteRequest> = {}): RemoteRequest => ({
    thread: { prompt: 'Backfill dueDate', project: 'web' },
    depth: 1,
    access: 'full',
    settings: { ...DEFAULT_AGENT_SETTINGS, access: 'full' },
    from: { host: 'laptop', thread: 'Plan dueDate', request: 'Add dueDate everywhere' },
    ...extra,
  })

  it('starts the thread under this host’s ceiling, names the pairing as this host knows it, and keeps it off Home', async () => {
    const [started] = await service.startForHost(device, request())
    expect(started!.error).toBeUndefined()
    const task = ws.getTask(started!.taskId)
    expect(task.projectId).toBe(web.id)
    // The label is this host's own name for the pairing, not what the asking host claims to be.
    expect(task.startedFrom).toMatchObject({ taskId: null, title: 'Plan dueDate', host: 'studio' })
    expect(sessions.get('started-1')!.settings.access).toBe('edits')
    const brief = (events.get('started-1')![0] as { text: string }).text
    expect(brief).toContain('Started by an agent on the paired host "studio" (it calls itself "laptop")')
  })

  it('ignores the asking host’s account and tier, and spends nothing on a vague project name', async () => {
    await service.startForHost(
      device,
      request({ settings: { ...DEFAULT_AGENT_SETTINGS, accountId: 'work', serviceTier: 'fast' } }),
    )
    expect(sessions.get('started-1')!.settings.accountId).toBeUndefined()
    expect(sessions.get('started-1')!.settings.serviceTier).toBe('standard')
    await expect(
      service.startForHost(device, request({ thread: { prompt: 'x', project: 'the shop frontend' } })),
    ).rejects.toThrow(/No repository here/)
    expect(vi.mocked((service as unknown as { agents: AgentService }).agents.analyze)).not.toHaveBeenCalled()
  })

  it('uses this host’s default model when the asking host’s is not here', async () => {
    await service.startForHost(device, request({ settings: { ...DEFAULT_AGENT_SETTINGS, provider: 'cursor' } }))
    expect(sessions.get('started-1')!.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', access: 'edits' })
  })

  it('runs the model the asking agent picked by handle and effort from this host’s own', async () => {
    const [started] = await service.startForHost(device, request({ model: modelHandle(opus), effort: 'low' }))
    expect(started!.note).toBeUndefined()
    expect(sessions.get('started-1')!.settings).toMatchObject({ provider: 'claude-code', model: 'opus', effort: 'low' })
  })

  it('says what it runs instead when the picked model or effort is not here', async () => {
    const [missing] = await service.startForHost(
      device,
      request({ model: 'nope', settings: { ...DEFAULT_AGENT_SETTINGS, provider: 'cursor' } }),
    )
    expect(sessions.get('started-1')!.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5' })
    expect(missing!.note).toContain('"nope" is not a model on that host (it has gpt-5.5, opus-5.5)')
    expect(missing!.note).toContain('It runs gpt-5.5 at high effort instead.')
    const [effort] = await service.startForHost(device, request({ model: 'gpt-5.5', effort: 'max' }))
    expect(sessions.get('started-2')!.settings).toMatchObject({ model: 'gpt-5.5', effort: 'high' })
    expect(effort!.note).toContain('Effort max is not available')
  })

  it('lists its models to a paired host without any login detail', async () => {
    const listing = await service.modelsForHost(device)
    expect(listing.providers.map((entry) => entry.provider)).toEqual(['codex', 'claude-code'])
    expect(listing.providers[1]).toMatchObject({ unavailable: 'Not usable on that host now.' })
    expect(JSON.stringify(listing)).not.toContain('example.com')
    await expect(service.modelsForHost({ id: 'p', role: 'owner' } as DeviceInfo)).rejects.toThrow(/Only a paired host/)
  })

  it('refuses a request that is too deep, from a phone, or a runaway from the pairing', async () => {
    await expect(service.startForHost(device, request({ depth: MAX_DEPTH + 1 }))).rejects.toThrow(/deep/)
    await expect(service.startForHost({ id: 'p', role: 'owner' } as DeviceInfo, request())).rejects.toThrow(
      /Only a paired host/,
    )
    for (let i = 0; i < 10; i++)
      await service.startForHost(device, request({ thread: { prompt: `Part ${i}`, project: 'web' } }))
    await service.startForHost(device, request({ thread: { prompt: 'Again', project: 'web' } }))
    await service.startForHost(device, request({ thread: { prompt: 'Again', project: 'web' } }))
    await expect(
      service.startForHost(device, request({ thread: { prompt: 'Again', project: 'web' } })),
    ).rejects.toThrow(/looks like a loop/)
  })

  it('names projects and its platform to a paired host, without folders or hostnames', () => {
    expect(service.projectsForHost(device)).toEqual({
      platform: process.platform,
      arch: process.arch,
      projects: [
        { id: api.id, name: 'api' },
        { id: web.id, name: 'web' },
      ],
    })
    expect(() => service.projectsForHost({ id: 'p', role: 'owner' } as DeviceInfo)).toThrow(/Only a paired host/)
  })

  it('starts a retried request once, and shows and messages only that pairing’s threads', async () => {
    const [first] = await service.startForHost(device, request(), 'key-1')
    const [again] = await service.startForHost(device, request(), 'key-1')
    expect(again!.taskId).toBe(first!.taskId)
    expect(sessions.has('started-2')).toBe(false)
    expect(service.statusForHost(device).map((entry) => entry.threadId)).toEqual([first!.taskId])
    const other = { ...device, id: 'dev2' } as DeviceInfo
    expect(service.statusForHost(other)).toEqual([])
    await expect(service.messageForHost(other, first!.taskId, 'hi', 'queue')).rejects.toThrow(
      /not started by this host/,
    )
    await service.messageForHost(device, first!.taskId, 'The field is dueDate', 'queue')
    expect(submitted.at(-1)).toMatchObject({ id: 'started-1', text: 'The field is dueDate' })
  })
})

describe('threads this host’s agents start on another host', () => {
  it('starts there at once in Full access, and reports its outcome back once', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      host: 'vps',
      threads: [{ prompt: 'Backfill dueDate', title: 'Backfill', repository: 'jobs' }],
    })
    expect(permissionDetails).toEqual([])
    expect(out.started[0]).toMatchObject({ host: 'vps', title: 'Backfill', repository: 'jobs' })
    expect(out.started[0].threadId).toMatch(/^remote:/)
    const sent = hostCalls.find((call) => call.method === 'hostThreads.start')!
    expect(sent.args[0]).toMatchObject({ depth: 1, access: 'full', from: { thread: 'Plan the dueDate field' } })
    expect(sent.key).toBeTruthy()
    const now = Date.now()
    await remote.tick(now)
    expect(submitted).toEqual([])
    remoteStatus = { state: 'completed', threadId: 'far-1', title: 'Backfill', latest: 'Backfilled 120 rows.' }
    await remote.tick(now + REMOTE_POLL_MS)
    await remote.tick(now + 2 * REMOTE_POLL_MS)
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.text).toContain('on vps')
    expect(submitted[0]!.text).not.toContain('Backfilled 120 rows.')
    expect(submitted[0]!.text).toContain('finished · report 20 chars')
    expect(submitted[0]!.from).toMatchObject({
      kind: 'thread-report',
      title: 'Backfill',
      outcome: 'completed',
      host: 'vps',
      detail: 'Backfilled 120 rows.',
    })
    const status = await tools('caller').call('thread_status', { threadId: out.started[0].threadId })
    expect(status[0]).toMatchObject({ host: 'vps', state: 'completed' })
    // The link the person can open names the thread by its id on that host, and agents may pass it back.
    const link = status[0].link as string
    expect(link).toMatch(/^ramu-thread:/)
    const linked = await tools('caller').call('thread_status', { threadId: link })
    expect(linked[0]).toMatchObject({ threadId: out.started[0].threadId, host: 'vps' })
    remoteStatus = { state: 'running', threadId: 'far-1', title: 'Remote', project: 'jobs' }
  })

  it('sends the model the agent picked there, shows it on the approval outside Full access, and passes back what that host ran', async () => {
    await callerIn(api, 'auto')
    approvals.push(true, true)
    const out = await tools('caller').call('thread_start', {
      host: 'vps',
      model: 'nope',
      effort: 'high',
      threads: [{ prompt: 'Backfill dueDate', repository: 'jobs' }],
    })
    expect(permissionDetails[0]).toContain('Model on vps: nope (high)')
    expect(hostCalls.find((call) => call.method === 'hostThreads.start')!.args[0]).toMatchObject({
      model: 'nope',
      effort: 'high',
    })
    expect(out.started[0].note).toContain('It runs gpt-5.5 instead')
    // Without a host the model is one of this host's own.
    const here = await tools('caller').call('thread_start', { model: 'gpt-5.5', threads: [{ prompt: 'x' }] })
    expect(here.started[0].repository).toBeDefined()
  })

  it('lists another host’s models for agent_models with host', async () => {
    await expect(service.modelsOn('vps')).resolves.toMatchObject({
      host: 'vps',
      providers: [{ provider: 'codex', models: [{ handle: 'gpt-5.5' }] }],
    })
    await expect(service.modelsOn('nas')).rejects.toThrow(/not a host/)
  })

  it('keeps a start for a host that is offline, starts it when it returns, and gives up after a day', async () => {
    await callerIn(api)
    approvals.push(true, true)
    hostFails = Object.assign(new Error('Cannot connect to this host.'), { code: 'ECONNREFUSED' })
    const out = await tools('caller').call('thread_start', {
      host: 'vps',
      threads: [{ prompt: 'Backfill dueDate', repository: 'jobs' }],
    })
    expect(out.started[0]).toMatchObject({ pending: true })
    const now = Date.now()
    hostFails = null
    await remote.tick(now)
    const status = await tools('caller').call('thread_status', {})
    expect(status[0].state).toBe('running')
    hostFails = Object.assign(new Error('Cannot connect to this host.'), { code: 'ECONNREFUSED' })
    await tools('caller').call('thread_start', { host: 'vps', threads: [{ prompt: 'Second', repository: 'jobs' }] })
    await remote.tick(now + PENDING_MS + REMOTE_POLL_MS)
    expect(submitted.at(-1)!.text).toContain('could not be reached for a day')
  })

  it('tells the starting thread once when the pairing was revoked on the other host', async () => {
    await callerIn(api)
    approvals.push(true)
    const out = await tools('caller').call('thread_start', {
      host: 'vps',
      threads: [{ prompt: 'Backfill dueDate', repository: 'jobs' }],
    })
    hostFails = Object.assign(new Error('The server rejected the access token'), { status: 401 })
    const now = Date.now()
    await remote.tick(now)
    await remote.tick(now + REMOTE_POLL_MS)
    expect(submitted.filter((entry) => entry.text.includes('revoked'))).toHaveLength(1)
    const status = await tools('caller').call('thread_status', { threadId: out.started[0].threadId })
    expect(status[0]).toMatchObject({ state: 'failed' })
    hostFails = null
  })

  it('keeps reporting local threads while another host hangs', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    approvals.push(true)
    await tools('caller').call('thread_start', { host: 'vps', threads: [{ prompt: 'Backfill', repository: 'jobs' }] })
    // The other host never answers from now on.
    remote.tick = () => new Promise(() => {})
    sessions.get('started-1')!.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      'started-1',
      JSON.stringify({ kind: 'text', text: 'Migration written.' }),
    )
    await service.tick()
    expect(submitted.some((entry) => entry.id === 'caller' && entry.text.includes(': finished'))).toBe(true)
  })

  it('asks other hosts about their threads on the remote poll alone, without a pass over this host', async () => {
    let asked = 0
    remote.tick = async () => {
      asked++
    }
    const pass = vi.spyOn(service as unknown as { report: () => Promise<void> }, 'report')
    service.tickRemote()
    service.tickRemote()
    await Promise.resolve()
    expect(asked).toBe(1)
    expect(pass).not.toHaveBeenCalled()
  })

  it('asks the person to link a host it does not know, and keeps uncommitted changes here', async () => {
    await callerIn(api)
    await expect(
      tools('caller').call('thread_start', { host: 'mars', threads: [{ prompt: 'x', repository: 'jobs' }] }),
    ).rejects.toThrow(/chose not to link mars/)
    const agentsSeen = (service as unknown as { agents: AgentService }).agents
    const asked = vi.mocked(agentsSeen.requestPermission).mock.calls.at(-1)!
    expect(asked[1]).toBe('linking mars')
    expect(asked[4]).toMatchObject({ hostLink: { name: 'mars' } })
    // Shown as a card, the call does not wait: it says the person was asked, and their answer arrives as a message.
    cardsShow = true
    await expect(tools('caller').call('repository_list', { host: 'mars' })).rejects.toThrow(
      /asked to link it on a card.*card-1/,
    )
    cards[0]!.resolve(false)
    await vi.waitFor(() => expect(delivered[0]?.text).toContain('chose not to link mars'))
    cardsShow = false
    // Allowed, but the card could not link it: the agent hears it is still not linked rather than starting anything.
    approvals.push(true)
    await expect(tools('caller').call('repository_list', { host: 'mars' })).rejects.toThrow(/mars is still not linked/)
    // Without a thread to ask in, the error says how the person links it.
    await expect(service.modelsOn('mars')).rejects.toThrow(/Linked hosts.*Only the person can link a host/)
    await expect(
      tools('caller').call('thread_start', {
        host: 'vps',
        threads: [{ prompt: 'x', repository: 'jobs', bringChanges: true }],
      }),
    ).rejects.toThrow(/never leave it/)
    const projects = await tools('caller').call('repository_list', { host: 'vps' })
    expect(projects).toEqual({
      host: 'vps',
      platform: 'linux',
      arch: 'x64',
      repositories: [{ id: 'jobs', name: 'jobs' }],
    })
    // Filtered here, so a host that takes no arguments still answers.
    expect(await tools('caller').call('repository_list', { host: 'vps', query: 'nothing' })).toMatchObject({
      repositories: [],
    })
    expect(
      hostCalls.filter((entry) => entry.method === 'hostThreads.projects').every((entry) => !entry.args.length),
    ).toBe(true)
    expect(await tools('caller').call('repository_list', {})).toMatchObject({
      platform: process.platform,
      arch: process.arch,
      repositories: expect.arrayContaining([expect.objectContaining({ name: 'api', current: true })]),
    })
  })
})

it('leaves a brief without context unchanged', () => {
  expect(briefOf('Do it', undefined)).toBe('Do it')
  expect(briefOf('Do it', 'From X')).toBe('Do it\n\nFrom X')
})

describe('threads another host started here', () => {
  it('tells the starting host only a thread’s latest step, redacted, and stops only threads that pairing started', async () => {
    const device = { id: 'studio', kind: 'host', name: 'studio', role: 'owner', maxAccess: 'edits' } as DeviceInfo
    const [first] = await service.startForHost(device, {
      thread: { prompt: 'Backfill', project: 'api' },
      depth: 1,
      access: 'edits',
      settings: DEFAULT_AGENT_SETTINGS,
      from: { host: 'laptop', thread: 'Plan', request: 'r' },
    })
    const sessionId = sessions.get('started-1')!.id
    db.exec('PRAGMA foreign_keys = OFF')
    const insert = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
    insert.run(sessionId, 1, JSON.stringify({ kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'ls' }))
    insert.run(
      sessionId,
      2,
      JSON.stringify({
        kind: 'tool-use',
        toolUseId: 'b',
        name: 'Bash',
        summary: 'curl -H "Authorization: Bearer sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"',
        input: 'secret input',
      }),
    )
    const [status] = service.statusForHost(device, first!.taskId)
    expect(status).toMatchObject({ tools: 2 })
    expect(status!.step).toContain('curl')
    expect(status!.step).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789')
    expect(JSON.stringify(status)).not.toContain('secret input')

    await expect(service.stopForHost({ ...device, id: 'other' } as DeviceInfo, first!.taskId)).rejects.toThrow(
      /not started by this host/,
    )
    expect(await service.stopForHost(device, first!.taskId)).toEqual({ stopped: true })
    expect(interrupted).toEqual([sessionId])
  })
})

describe('work cards', () => {
  const ramuChat = async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat', chat.id, { access: 'full' })
    approvals.push(true)
    return chat
  }
  type Review = { state: 'ready'; undoneAt: null; files: { repoName: string; path: string; status: 'modified' }[] }
  let reviews: Record<string, Review[]>
  let configured: { id: string; settings: AgentSettings }[]
  let goal: unknown
  let cardReads: string[] = []
  const cards = () => {
    const agents = {
      list: (taskId: string) => [...sessions.values()].filter((s) => s.taskId === taskId),
      hasMain: (taskId: string) => [...sessions.values()].some((s) => s.taskId === taskId && !s.parentId),
      events: (id: string) => events.get(id) ?? [],
      eventsOfKinds: (id: string, kinds: readonly AgentEvent['kind'][]) => {
        cardReads.push(id)
        return (events.get(id) ?? []).filter((event) => kinds.includes(event.kind))
      },
      eventsStamp: (id: string) => JSON.stringify(events.get(id) ?? []),
      currentStep: (id: string, state: AgentSessionState) => currentStep(state, events.get(id) ?? []),
      getGoal: () => goal ?? null,
      goalPreferences: () => ({ maxTurns: 20 }),
      configure: async (id: string, settings: AgentSettings) => {
        configured.push({ id, settings })
        return sessions.get(id)!
      },
    }
    return new WorkCards({
      workspace: ws,
      agents: agents as never,
      reviews: { list: (sessionId?: string) => (reviews[sessionId ?? ''] ?? []) as never },
      threads: service,
      identity: () => ({ id: 'work', name: 'Work', color: 'blue' }) as never,
      routineName: () => '',
      pullRequest: () => null,
      hostName: () => 'studio',
      hold: () => null,
    })
  }
  beforeEach(() => {
    reviews = {}
    configured = []
    goal = null
    cardReads = []
  })

  it('a card polled while its thread works reads the transcript again only once it changed', async () => {
    await ramuChat()
    const out = await tools('chat').call('thread_start', {
      threads: [{ prompt: 'Run the tests', title: 'Tests', repository: 'api' }],
    })
    const taskId = out.started[0].threadId
    const sessionId = sessions.get('started-1')!.id
    const reader = cards()
    await reader.read(taskId)
    await reader.read(taskId)
    expect(cardReads.filter((id) => id === sessionId)).toHaveLength(1)
    events.get(sessionId)!.push({
      kind: 'tool-use',
      toolUseId: 'b',
      name: 'Bash',
      summary: '',
      input: '{"command":"pnpm test"}',
    } as AgentEvent)
    const answer = await reader.read(taskId)
    expect(cardReads.filter((id) => id === sessionId)).toHaveLength(2)
    // The checks it ran are not listed: the card sends the list empty, for devices that still read it.
    expect('card' in answer && answer.card.checks).toEqual([])
  })

  it('“CI is red on main in ramu, fix it” shows a card for a thread in the right project, from host state', async () => {
    await ramuChat()
    const out = await tools('chat').call('thread_start', {
      threads: [{ prompt: 'CI is red on main in api, fix it', title: 'Fix red CI on main', repository: 'api' }],
    })
    const taskId = out.started[0].threadId
    expect(recorded).toEqual([{ id: 'chat', threads: [expect.objectContaining({ taskId, projectName: 'api' })] }])
    const sessionId = sessions.get('started-1')!.id
    events
      .get(sessionId)!
      .push({ kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: '', input: '{"command":"pnpm test | tail"}' }, {
        kind: 'tool-result',
        toolUseId: 'a',
        isError: false,
        summary: 'ok',
      } as AgentEvent)
    goal = { evidence: { checks: [{ name: 'pnpm test', passed: true }], changedFiles: ['src/ci.ts'] } }
    const answer = await cards().read(taskId)
    if (!('card' in answer)) throw new Error('No card')
    expect(answer.card).toMatchObject({
      taskId,
      sessionId,
      job: 'Fix red CI on main',
      // Started from a thread the person talks to, so the work is theirs.
      owner: { kind: 'you' },
      project: { id: api.id, name: 'api' },
      identity: { name: 'Work' },
      host: 'studio',
      files: [],
      // Neither the checks it ran nor what its report claimed is listed.
      checks: [],
      changeable: true,
      unobserved: [],
    })
  })

  it('moves a thread to the right project with Change in one step, and its card follows', async () => {
    await ramuChat()
    const out = await tools('chat').call('thread_start', {
      threads: [{ prompt: 'CI is red on main, fix it', title: 'Fix CI', repository: 'api' }],
    })
    const oldId = out.started[0].threadId
    const moved = await cards().change(oldId, {
      projectId: web.id,
      settings: { ...DEFAULT_AGENT_SETTINGS, access: 'edits' },
    })
    expect(moved.taskId).not.toBe(oldId)
    expect(moved.project).toEqual({ id: web.id, name: 'web' })
    expect(moved.owner).toEqual({ kind: 'you' })
    expect(moved.settings?.access).toBe('edits')
    expect((events.get(moved.sessionId!)![0] as { text: string }).text).toContain('CI is red on main, fix it')
    expect(interrupted).toEqual(['started-1'])
    expect(ws.getTask(oldId).status).toBe('archived')
    // The chat's card still names the old thread; it now reads the moved one.
    const answer = await cards().read(oldId)
    expect('card' in answer && answer.card.taskId).toBe(moved.taskId)
    // Model and access alone apply to the thread's agent where it is.
    await cards().change(moved.taskId, { settings: { ...DEFAULT_AGENT_SETTINGS, access: 'full' } })
    expect(configured).toEqual([{ id: moved.sessionId, settings: expect.objectContaining({ access: 'full' }) }])
  })

  it('says what a thread will run with and the thread it waits for before its agent starts', async () => {
    checkoutDefault = 'worktree'
    await ramuChat()
    const first = (
      await tools('chat').call('thread_start', { threads: [{ prompt: 'Rename the field', repository: 'api' }] })
    ).started[0].threadId as string
    const second = (
      await tools('chat').call('thread_start', {
        threads: [{ prompt: 'Use the renamed field', repository: 'api', after: first, title: 'Use it' }],
      })
    ).started[0].threadId as string
    const answer = await cards().read(second)
    if (!('card' in answer)) throw new Error('No card')
    expect(answer.card.sessionId).toBeNull()
    expect(answer.card.settings).toMatchObject({ provider: expect.any(String), access: expect.any(String) })
    expect(answer.card.startsAfter).toEqual({ taskId: first, title: ws.getTask(first).title })
  })

  it('keeps a thread that changed files where it is', async () => {
    await ramuChat()
    const out = await tools('chat').call('thread_start', { threads: [{ prompt: 'Fix it', repository: 'api' }] })
    reviews['started-1'] = [
      { state: 'ready', undoneAt: null, files: [{ repoName: 'api', path: 'schema.ts', status: 'modified' }] },
    ]
    const answer = await cards().read(out.started[0].threadId)
    expect('card' in answer && answer.card).toMatchObject({
      changeable: false,
      files: [{ repoName: 'api', path: 'schema.ts', status: 'modified' }],
    })
    await expect(cards().change(out.started[0].threadId, { projectId: web.id })).rejects.toThrow(/changed files/)
    expect(ws.getTask(out.started[0].threadId).status).not.toBe('archived')
  })

  it('says where a thread started on another host lives', async () => {
    await callerIn(api)
    approvals.push(true)
    const out = await tools('caller').call('thread_start', {
      host: 'vps',
      threads: [{ prompt: 'Backfill dueDate', title: 'Backfill', repository: 'jobs' }],
    })
    expect(await cards().read(out.started[0].threadId)).toEqual({
      elsewhere: { host: 'vps', taskId: 'far-1', state: 'started' },
    })
  })
})

describe('threads started together', () => {
  const finish = (sessionId: string, text: string) => {
    sessions.get(sessionId)!.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      sessionId,
      JSON.stringify({ kind: 'text', text }),
    )
    db.exec('PRAGMA foreign_keys = ON')
  }
  const chatIn = async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat', chat.id, { access: 'full' })
    // Starting threads from the chat asks the person; these tests start a few, each approved.
    approvals.push(true, true, true)
    return chat
  }

  it('wakes the chat once, with every report, when the last one settles', async () => {
    await chatIn()
    const out = await tools('chat').call('thread_start', {
      threads: [
        { prompt: 'API part', repository: api.id },
        { prompt: 'Web part', repository: web.id },
      ],
    })
    const ids = out.started.map((entry: { threadId: string }) => entry.threadId)
    finish('started-1', 'API done.')
    await service.tick()
    expect(submitted.filter((entry) => entry.id === 'chat')).toHaveLength(0)
    // The person stopping the other one settles it too: the finished report does not stay held.
    sessions.get('started-2')!.state = 'stopped'
    await service.tick()
    await service.tick()
    const sent = submitted.filter((entry) => entry.id === 'chat')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      from: { kind: 'thread-report', taskId: ids[0], also: [expect.objectContaining({ taskId: ids[1] })] },
    })
    expect(sent[0]!.from).toHaveProperty('request.text', 'API part · Web part')
    expect(sent[0]!.text).toContain('Every thread you started for "API part · Web part" has settled (2)')
  })

  it('holds a request open while a settled thread works again, and puts what needs the person first', async () => {
    await chatIn()
    const out = await tools('chat').call('thread_start', {
      threads: [
        { prompt: 'API part', repository: api.id },
        { prompt: 'Web part', repository: web.id },
      ],
      request: 'Add dark mode',
    })
    const ids = out.started.map((entry: { threadId: string }) => entry.threadId)
    expect(out.note).toContain('one combined report')
    expect(recorded.at(-1)).toMatchObject({ id: 'chat' })
    finish('started-1', 'API done.')
    await service.tick()
    // The other thread works again after the first settled: nothing goes yet.
    sessions.get('started-2')!.state = 'running'
    await service.tick()
    expect(submitted.filter((entry) => entry.id === 'chat')).toHaveLength(0)
    sessions.get('started-2')!.state = 'failed'
    await service.tick()
    await service.tick()
    const sent = submitted.filter((entry) => entry.id === 'chat')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.from).toHaveProperty('request.text', 'Add dark mode')
    // The failure is listed under "Needs you", ahead of the finished thread.
    const text = sent[0]!.text
    expect(text.indexOf('Needs you:')).toBeGreaterThan(-1)
    expect(text.indexOf(ids[1])).toBeLessThan(text.indexOf(ids[0]))
    // Once sent, a later report from either thread goes on its own, as for a thread started alone.
    await service.tick()
    expect(submitted.filter((entry) => entry.id === 'chat')).toHaveLength(1)
  })

  it('counts a thread archived before it reported as settled', async () => {
    await chatIn()
    const out = await tools('chat').call('thread_start', {
      threads: [
        { prompt: 'API part', repository: api.id },
        { prompt: 'Web part', repository: web.id },
      ],
    })
    ws.setTaskStatus(out.started[1].threadId, 'archived')
    finish('started-1', 'API done.')
    await service.tick()
    expect(submitted.filter((entry) => entry.id === 'chat')).toHaveLength(1)
  })

  it('reports to a thread restored after a restart, once', async () => {
    const { session: caller } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Migrate the API' }] })
    caller.state = 'restored'
    finish('started-1', 'API done.')
    await service.tick()
    await service.tick()
    expect(submitted.filter((entry) => entry.id === 'caller')).toHaveLength(1)
  })

  it('keeps a finished thread open while a reply to its own message is still to come', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Ask the web thread' }] })
    const peer = await ws.createTask({ projectId: web.id, title: 'Peer', mode: 'current' })
    session('peer', peer.id).state = 'running'
    const id = sessions.get('started-1')!.taskId
    db.prepare(
      'INSERT INTO thread_followers (follower_task_id, target_task_id, created_at, once, asked_at) VALUES (?, ?, ?, 1, ?)',
    ).run(id, peer.id, Date.now(), Date.now())
    finish('started-1', 'Asked; waiting for the answer.')
    await service.tick()
    await service.tick()
    expect(ws.getTask(id).doneAt).toBeFalsy()
    expect(service.awaitsReports(id)).toBe(true)
  })

  /** A thread started from the chat with no session to report to, as a delivery or cost group starts one. */
  const unreported = async (chatTaskId: string) => {
    const task = await ws.createTask({ projectId: api.id, title: 'Deliver the batch', mode: 'current' })
    session('quiet', task.id)
    db.prepare(
      'INSERT INTO thread_links (id, group_id, source_task_id, source_session_id, target_task_id, target_session_id, depth, created_at) VALUES (?, ?, ?, NULL, ?, ?, 1, ?)',
    ).run('quiet-link', `${chatTaskId}:deliver`, chatTaskId, task.id, 'quiet', Date.now())
    return task.id
  }

  it('follows a thread it started with nowhere to report once it messages it', async () => {
    const chat = await chatIn()
    const id = await unreported(chat.id)
    sessions.get('quiet')!.state = 'idle'
    expect(await tools('chat').call('thread_message', { threadId: id, text: 'Is it in?' })).toMatchObject({
      following: true,
    })
    expect(service.related(chat.id)).toContainEqual({ taskId: id, relation: 'started' })
    expect(db.prepare('SELECT 1 FROM thread_followers WHERE follower_task_id = ?').get(chat.id)).toBeTruthy()
  })
})

describe('reports once per outcome', () => {
  const event = (sessionId: string, seq: number, body: object) => {
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
      sessionId,
      seq,
      JSON.stringify(body),
    )
    db.exec('PRAGMA foreign_keys = ON')
  }
  const toCaller = () => submitted.filter((entry) => entry.id === 'caller')

  it('wakes the starter again only for a turn someone it answers to started', async () => {
    const { task } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    event(child.id, 1, { kind: 'text', text: 'Migration written.' })
    await service.tick()
    expect(toCaller()).toHaveLength(1)
    // A note from Ramu starts a turn that changes nothing: the starter is not woken for it.
    const later = Date.now() + 2000
    event(child.id, 2, {
      kind: 'user',
      text: 'Ramu: another thread may change db/',
      from: { kind: 'ramu', title: 'x' },
      at: later,
    })
    event(child.id, 3, { kind: 'text', text: 'Nothing to change.' })
    await service.tick()
    expect(toCaller()).toHaveLength(1)
    // Nor for a message from another thread of the project.
    event(child.id, 4, {
      kind: 'user',
      text: 'Hi',
      from: { kind: 'thread-message', taskId: 'peer', title: 'Peer' },
      at: later,
    })
    event(child.id, 5, { kind: 'text', text: 'Noted, nothing to do.' })
    await service.tick()
    expect(toCaller()).toHaveLength(1)
    // The starter's own message is answered.
    event(child.id, 6, {
      kind: 'user',
      text: 'Add an index',
      from: { kind: 'thread-message', taskId: task.id, title: 'Plan' },
      at: later,
    })
    event(child.id, 7, { kind: 'text', text: 'Index added.' })
    await service.tick()
    expect(toCaller()).toHaveLength(2)
    expect(toCaller().at(-1)!.from).toMatchObject({ detail: 'Index added.' })
  })

  it('does not wake the starter for a turn the person started by writing in the thread', async () => {
    const { task } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    const brief = { kind: 'thread-message', taskId: task.id, title: 'Plan' }
    event(child.id, 1, { kind: 'user', text: 'Write the migration', from: brief, at: 1 })
    event(child.id, 2, { kind: 'text', text: 'Migration written.' })
    await service.tick()
    expect(toCaller()).toHaveLength(1)
    // The person writes in the thread themselves while it is idle: a turn of theirs.
    event(child.id, 3, { kind: 'user', text: 'Rename the table', at: Date.now() + 2000 })
    event(child.id, 4, { kind: 'text', text: 'Table renamed.' })
    await service.tick()
    expect(toCaller()).toHaveLength(1)
    // A failure still reaches the starter.
    event(child.id, 5, { kind: 'error', message: 'The agent crashed.' })
    child.state = 'failed'
    await service.tick()
    expect(toCaller()).toHaveLength(2)
    expect(toCaller().at(-1)!.text).toContain(': failed')
  })

  it('reports a turn the person only steered, and says so; a queued message after it is theirs', async () => {
    const { task } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    const brief = { kind: 'thread-message', taskId: task.id, title: 'Plan' }
    event(child.id, 1, { kind: 'user', text: 'Write the migration', from: brief, at: 1 })
    event(child.id, 2, { kind: 'user', text: 'Use Postgres', steered: true, at: 2 })
    event(child.id, 3, { kind: 'text', text: 'Migration written.' })
    await service.tick()
    expect(toCaller()).toHaveLength(1)
    expect(toCaller()[0]!.text).toContain('The person also wrote in this thread')
    event(child.id, 4, { kind: 'user', text: 'And add an index', at: Date.now() + 2000 })
    event(child.id, 5, { kind: 'text', text: 'Index added.' })
    await service.tick()
    expect(toCaller()).toHaveLength(1)
  })

  it('reports a goal continuation of the starter’s turn, not of the person’s', async () => {
    const { task } = await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    const brief = { kind: 'thread-message', taskId: task.id, title: 'Plan' }
    event(child.id, 1, { kind: 'user', text: 'Write the migration', from: brief, at: 1 })
    event(child.id, 2, { kind: 'text', text: 'Part one written.' })
    await service.tick()
    event(child.id, 3, { kind: 'user', text: 'Work toward this Ramu goal: {}', at: Date.now() + 2000 })
    event(child.id, 4, { kind: 'text', text: 'Part two written.' })
    await service.tick()
    expect(toCaller()).toHaveLength(2)
    event(child.id, 5, { kind: 'user', text: 'Also rename it', at: Date.now() + 3000 })
    event(child.id, 6, { kind: 'user', text: 'Work toward this Ramu goal: {}', at: Date.now() + 3500 })
    event(child.id, 7, { kind: 'text', text: 'Renamed.' })
    await service.tick()
    expect(toCaller()).toHaveLength(2)
  })

  it('does not send a reported thread’s report again for the turn Ramu resumed after a restart', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    event(child.id, 1, { kind: 'text', text: 'Migration written.' })
    await service.tick()
    expect(toCaller()).toHaveLength(1)
    // The service restarted and Ramu resumed the thread, which ended its turn again with nothing new committed.
    event(child.id, 2, { kind: 'recovery', state: 'resumed', at: Date.now() + 2000 })
    event(child.id, 3, { kind: 'text', text: 'Picked up after the restart: the migration is written.' })
    child.state = 'restored'
    await service.tick()
    await service.tick()
    expect(toCaller()).toHaveLength(1)
  })

  it('still reports a notice turn that ends differently', async () => {
    await callerIn(api)
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    event(child.id, 1, { kind: 'text', text: 'Migration written.' })
    await service.tick()
    event(child.id, 2, {
      kind: 'user',
      text: 'Checks failed',
      from: { kind: 'ramu', title: 'x' },
      at: Date.now() + 2000,
    })
    event(child.id, 3, { kind: 'error', message: 'The agent crashed.' })
    child.state = 'failed'
    await service.tick()
    expect(toCaller()).toHaveLength(2)
    expect(toCaller().at(-1)!.text).toContain(': failed')
  })

  it('wakes the starter with a pointer, and thread_status gives the whole report', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    const child = sessions.get('started-1')!
    child.state = 'idle'
    const report = `Done. ${'detail '.repeat(1500)}`
    event(child.id, 1, { kind: 'text', text: report })
    await service.tick()
    const text = toCaller()[0]!.text
    expect(text).not.toContain('detail detail')
    expect(text).toContain(`report ${report.length.toLocaleString('en-US')} chars`)
    expect(text.length).toBeLessThan(400)
    const [status] = await tools('caller').call('thread_status', { threadId: out.started[0].threadId })
    expect(status).toMatchObject({ latest: report, reportChars: report.length })
    // A list keeps each report short and says how long the whole one is.
    const [listed] = await tools('caller').call('thread_status', {})
    expect(listed.latest.length).toBeLessThanOrEqual(4000)
    expect(listed.reportChars).toBe(report.length)
  })
})

describe('the person takes over a started thread', () => {
  const finish = (sessionId: string, text: string) => {
    sessions.get(sessionId)!.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      sessionId,
      JSON.stringify({ kind: 'text', text }),
    )
    db.exec('PRAGMA foreign_keys = ON')
  }
  const startTwo = async () => {
    const { task } = await callerIn(api)
    approvals.push(true, true)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Migrate the API' }, { prompt: 'Migrate the web app' }],
    })
    const ids = out.started.map((entry: { threadId: string }) => entry.threadId) as [string, string]
    submitted = []
    return { caller: task, ids }
  }

  const hold = (sessionId: string, patch: Partial<ChatGoal> = {}) =>
    sessionGoals.set(sessionId, { status: 'paused', pausedBy: 'user', pausedAt: 5, updatedAt: 5, ...patch })

  it('lets only the direct starter resume held goals, several at once, when the person asks', async () => {
    const { caller, ids } = await startTwo()
    hold('started-1')
    hold('started-2')
    // A turn nobody wrote (a report, a goal continuation) resumes nothing the person stopped.
    personTurn = null
    const refused = await tools('caller').call('thread_update', { goal: 'resume', threadIds: ids })
    expect(refused.results).toEqual([
      expect.objectContaining({ resumed: false, error: expect.stringMatching(/The person paused or stopped/) }),
      expect.objectContaining({ resumed: false }),
    ])
    // Neither a sibling nor the thread itself is its starter.
    personTurn = { seq: 3, first: false }
    const sibling = await tools('started-2').call('thread_update', { goal: 'resume', threadId: ids[0] })
    expect(sibling.results[0].error).toMatch(/Only the thread that started/)
    const own = await tools('started-1').call('thread_update', { goal: 'resume', threadId: ids[0] })
    expect(own.results[0].error).toMatch(/Only the thread that started/)
    const out = await tools('caller').call('thread_update', { goal: 'resume', threadIds: ids })
    expect(out.results.map((entry: { resumed: boolean }) => entry.resumed)).toEqual([true, true])
    expect(sessionGoals.get('started-1')).toMatchObject({
      status: 'active',
      resumedBy: { taskId: caller.id, title: caller.title },
    })
  })

  it('never resumes past a limit, and leaves blocked or done threads to their own way back', async () => {
    const { ids } = await startTwo()
    personTurn = { seq: 3, first: false }
    const resume = async () =>
      (await tools('caller').call('thread_update', { goal: 'resume', threadId: ids[0] })).results[0]
    hold('started-1', { pausedBy: 'provider-limit' })
    expect((await resume()).error).toMatch(/usage limit/)
    hold('started-1', { status: 'turn-limit' })
    expect((await resume()).error).toMatch(/turn limit/)
    hold('started-1', { status: 'blocked' })
    expect((await resume()).error).toMatch(/thread_message/)
    hold('started-1')
    ws.setDone(ids[0], true)
    expect((await resume()).error).toMatch(/Reopen it first/)
    await expect(
      tools('caller').call('thread_update', { goal: 'resume', threadId: ids[0], title: 'x' }),
    ).rejects.toThrow(/on its own/)
  })

  it('makes it the person’s own: no longer under the starter, no report there, not stopped with it', async () => {
    const { caller, ids } = await startTwo()
    expect(ws.getTask(ids[0]).startedFrom?.taskId).toBe(caller.id)
    expect(await service.stopReporting(ids[0])).toEqual({ stopped: true })
    expect(ws.getTask(ids[0]).startedFrom).toBeUndefined()
    expect(ws.getTask(ids[0]).reportsTo).toBeUndefined()
    expect(service.related(caller.id).map((entry) => entry.taskId)).toEqual([ids[1]])
    // The starter is told once, as a note from Ramu, so it does not wait for the thread.
    expect(submitted).toEqual([
      expect.objectContaining({
        id: 'caller',
        mode: 'queue',
        from: expect.objectContaining({ kind: 'ramu', values: { 0: ws.getTask(ids[0]).title } }),
      }),
    ])
    expect(submitted[0]!.text).toContain(`took over the thread "${ws.getTask(ids[0]).title}" (threadId ${ids[0]})`)
    // Its outcome no longer reaches the starter; the other thread's still does.
    finish('started-1', 'API done.')
    finish('started-2', 'Web done.')
    await service.tick()
    expect(submitted.filter((entry) => entry.from?.kind === 'thread-report').map((entry) => entry.from)).toEqual([
      expect.objectContaining({ taskId: ids[1] }),
    ])
    // Stopping the starter for good stops only the thread that still reports to it.
    sessions.get('started-1')!.state = 'running'
    sessions.get('started-2')!.state = 'running'
    await service.stopChildren(caller.id)
    expect(interrupted).toEqual(['started-2'])
    // Once it is the person's own there is nothing left to stop.
    submitted = []
    expect(await service.stopReporting(ids[0])).toEqual({ stopped: false })
    expect(submitted).toEqual([])
  })

  it('lets the starting agent let one go with thread_update, exactly as the person can, and only its own', async () => {
    const { caller, ids } = await startTwo()
    // Neither the thread itself nor an unrelated one lets it go.
    await expect(tools('started-1').call('thread_update', { reportBack: false })).rejects.toThrow(
      /does not let itself go/,
    )
    await expect(
      tools('caller').call('thread_update', { threadId: ids[0], reportBack: false, reportTo: caller.id }),
    ).rejects.toThrow(/one of reportTo, reportBack false or follow/)
    const out = await tools('caller').call('thread_update', { threadId: ids[0], reportBack: false })
    expect(out).toMatchObject({ threadId: ids[0], changed: ['reportBack'] })
    expect(out.note).toMatch(/lists as the person's own thread/)
    expect(ws.getTask(ids[0]).startedFrom).toBeUndefined()
    // The agent asked for it in its own turn, so no note wakes it.
    expect(submitted).toEqual([])
    // Asked again, it changes nothing.
    expect(await tools('caller').call('thread_update', { threadId: ids[0], reportBack: false })).toMatchObject({
      changed: [],
      note: expect.stringMatching(/already the person's own/),
    })
    // A thread another thread started is refused.
    const other = await ws.createTask({ projectId: api.id, title: 'Other', mode: 'current' })
    session('other-chat', other.id, { access: 'full' })
    approvals.push(true)
    const theirs = (await tools('other-chat').call('thread_start', { threads: [{ prompt: 'Theirs' }] })).started[0]
      .threadId as string
    await expect(tools('caller').call('thread_update', { threadId: theirs, reportBack: false })).rejects.toThrow(
      /Only a thread it reports to/,
    )
    expect(ws.getTask(theirs).startedFrom?.taskId).toBe(other.id)
  })

  it('follows in a chat: its reports arrive there until the person stops it reporting back', async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat', chat.id, { access: 'full' }).state = 'idle'
    const own = await ws.createTask({ projectId: api.id, title: 'Mine', mode: 'current' })
    session('mine', own.id).state = 'running'
    expect(service.followThread(own.id, chat.id)).toEqual({ following: true })
    expect(service.followThread(own.id, chat.id)).toEqual({ following: false })
    expect(ws.getTask(own.id).followedBy).toEqual([{ taskId: chat.id, title: 'Ramu' }])
    // The chat cannot also report to a thread that reports to it.
    expect(() => service.followThread(chat.id, own.id)).toThrow(/already reports to this thread/)
    finish('mine', 'Mine is done.')
    await service.tick()
    expect(submitted.filter((entry) => entry.id === 'chat').map((entry) => entry.from)).toEqual([
      expect.objectContaining({ kind: 'thread-report', taskId: own.id }),
    ])
    expect(await service.stopReporting(own.id)).toEqual({ stopped: true })
    expect(ws.getTask(own.id).followedBy).toBeUndefined()
    submitted = []
    sessions.get('mine')!.state = 'running'
    await service.tick()
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 2, ?)').run(
      'mine',
      JSON.stringify({ kind: 'text', text: 'Done again.' }),
    )
    db.exec('PRAGMA foreign_keys = ON')
    sessions.get('mine')!.state = 'idle'
    await service.tick()
    expect(submitted.filter((entry) => entry.from?.kind === 'thread-report')).toEqual([])
  })

  it('lets an agent send a thread’s reports to itself with thread_update follow, and let it go again', async () => {
    const { caller } = await startTwo()
    const own = await ws.createTask({ projectId: api.id, title: 'Mine', mode: 'current' })
    session('mine', own.id).state = 'running'
    const out = await tools('caller').call('thread_update', { threadId: own.id, follow: caller.id })
    expect(out).toMatchObject({ changed: ['follow'] })
    expect(ws.getTask(own.id).followedBy).toEqual([{ taskId: caller.id, title: caller.title }])
    expect(await tools('caller').call('thread_update', { threadId: own.id, reportBack: false })).toMatchObject({
      changed: ['reportBack'],
    })
    expect(ws.getTask(own.id).followedBy).toBeUndefined()
  })

  it('changes nothing for a thread the person started', async () => {
    const own = await ws.createTask({ projectId: api.id, title: 'Mine', mode: 'current' })
    expect(await service.stopReporting(own.id)).toEqual({ stopped: false })
    await expect(service.stopReporting('missing')).rejects.toThrow()
  })
})

describe('thread_list', () => {
  it("lists the host's threads, newest first, by project and done state, for threads the person talks to", async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat-session', chat.id)
    const fix = await ws.createTask({ projectId: api.id, title: 'Fix login', mode: 'current' })
    await ws.createTask({ projectId: web.id, title: 'Pricing page', mode: 'current' })
    const old = await ws.createTask({ projectId: api.id, title: 'Old cleanup', mode: 'current' })
    ws.setDone(old.id, true)
    const { call } = tools('chat-session')
    const active = await call('thread_list', {})
    expect(active.threads.map((row: { title: string }) => row.title).sort()).toEqual(['Fix login', 'Pricing page'])
    expect(active.threads[0]).toMatchObject({ threadId: expect.any(String), state: 'not started' })
    expect(active.threads.every((row: object) => !('relation' in row))).toBe(true)
    expect((await call('thread_list', { repository: 'API' })).threads).toEqual([
      expect.objectContaining({ threadId: fix.id, repository: 'api' }),
    ])
    expect((await call('thread_list', { state: 'done' })).threads).toEqual([
      expect.objectContaining({ threadId: old.id, state: 'done' }),
    ])
    expect(await call('thread_list', { limit: 1 })).toMatchObject({ more: 1 })
    await expect(call('thread_list', { repository: 'nope' })).rejects.toThrow('No repository named')
    // Reading what runs starts nothing, so every thread lists them.
    await callerIn(api)
    expect(tools('caller').registered.thread_list).toBeDefined()
  })

  it('narrows the list by words, time and page, briefly or with shorter reports', async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat-session', chat.id)
    const hourAgo = Date.now() - 3_600_000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(hourAgo - 86_400_000)
    const old = await ws.createTask({ projectId: api.id, title: 'Old cleanup', mode: 'current' })
    clock.mockRestore()
    const fix = await ws.createTask({ projectId: api.id, title: 'Fix login', mode: 'current' })
    const pricing = await ws.createTask({ projectId: web.id, title: 'Pricing page', mode: 'current' })
    session('pricing-session', pricing.id).state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    const insert = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
    insert.run('pricing-session', 1, JSON.stringify({ kind: 'user', text: 'Redesign the checkout totals' }))
    insert.run('pricing-session', 2, JSON.stringify({ kind: 'text', text: 'x'.repeat(1000) }))
    const { call } = tools('chat-session')
    const titles = (out: { threads: { title: string }[] }) => out.threads.map((row) => row.title).sort()

    const full = await call('thread_list', {})
    expect(full.threads.find((row: { title: string }) => row.title === 'Pricing page').latest).toHaveLength(1000)
    const brief = await call('thread_list', { brief: true })
    expect(titles(brief)).toEqual(['Fix login', 'Old cleanup', 'Pricing page'])
    for (const row of brief.threads)
      expect(Object.keys(row).filter((key) => key !== 'lifecycle')).toEqual([
        'threadId',
        'title',
        'state',
        'lastActiveAt',
        'repository',
      ])
    expect(titles(await call('thread_list', { query: 'LOGIN' }))).toEqual(['Fix login'])
    // The brief is the thread's first message.
    expect(titles(await call('thread_list', { query: 'checkout' }))).toEqual(['Pricing page'])
    expect(titles(await call('thread_list', { since: new Date(hourAgo).toISOString() }))).toEqual([
      'Fix login',
      'Pricing page',
    ])
    expect(titles(await call('thread_list', { since: hourAgo }))).toEqual(['Fix login', 'Pricing page'])
    await expect(call('thread_list', { since: 'last week' })).rejects.toThrow(/ISO time/)
    const page = await call('thread_list', { limit: 1, offset: 1 })
    expect(page.threads).toHaveLength(1)
    expect(page.more).toBe(1)
    expect((await call('thread_list', { limit: 1, offset: 2 })).more).toBeUndefined()
    const pages = [0, 1, 2].map(async (offset) => (await call('thread_list', { limit: 1, offset })).threads[0].threadId)
    expect(new Set(await Promise.all(pages))).toEqual(new Set([old.id, fix.id, pricing.id]))
    const short = await call('thread_list', { query: 'pricing', reportChars: 200 })
    expect(short.threads[0].latest).toHaveLength(200)
  })

  it('says a thread waits for room on this host and its place in line', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat-session', chat.id, { access: 'full' })
    const { call } = tools('chat-session')
    approvals.push(true)
    const out = await call('thread_start', {
      threads: [
        { prompt: 'First waiting', repository: 'api' },
        { prompt: 'Second waiting', repository: 'web' },
      ],
    })
    const [first, second] = out.started.map((entry: { threadId: string }) => entry.threadId)
    const { threads } = await call('thread_list', {})
    const row = (id: string) => threads.find((entry: { threadId: string }) => entry.threadId === id)
    expect(row(first)).toMatchObject({ state: 'not started', waiting: { reason: 'admission', position: 1 } })
    expect(row(second)).toMatchObject({ waiting: { reason: 'admission', position: 2 } })
    admission.stop()
  })
})

describe("where Ramu's chat reads projects and threads", () => {
  const chatSession = async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat-session', chat.id)
    return tools('chat-session')
  }

  it('gives each project its folder, says when a folder is missing, and keeps paths from another host', async () => {
    const { call } = await chatSession()
    const listed = await call('repository_list', {})
    expect(listed.repositories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'api', path: api.root }),
        expect.objectContaining({ name: 'web', path: web.root }),
      ]),
    )
    expect(listed.repositories.every((project: object) => !('reachable' in project))).toBe(true)
    // A project on a drive that is not mounted: the chat hears the folder is missing rather than searching for it.
    rmSync(web.root!, { recursive: true })
    expect((await call('repository_list', {})).repositories).toContainEqual(
      expect.objectContaining({ name: 'web', path: web.root, reachable: false }),
    )
    expect(service.projectsForHost({ id: 'd', kind: 'host' } as DeviceInfo).projects.some((p) => 'path' in p)).toBe(
      false,
    )
  })

  it('narrows projects by name, alias, description or repository, and says how many more there are', async () => {
    const { call } = await chatSession()
    ws.setProjectRouting(web.id, ['storefront'], 'The public shop')
    const names = (out: { repositories: { name: string }[] }) => out.repositories.map((project) => project.name)
    expect(names(await call('repository_list', { query: 'API' }))).toEqual(['api'])
    expect(names(await call('repository_list', { query: 'storefront' }))).toEqual(['web'])
    expect(names(await call('repository_list', { query: 'shop' }))).toEqual(['web'])
    expect(names(await call('repository_list', { query: 'nothing like it' }))).toEqual([])
    const all = await call('repository_list', {})
    expect(all.more).toBeUndefined()
    const first = await call('repository_list', { limit: 1 })
    expect(first.repositories).toEqual([all.repositories[0]])
    expect(first.more).toBe(all.repositories.length - 1)
  })

  it('lists project folders even where threads may not start threads', async () => {
    ws.setAppState('app-preferences', { threadsStartThreads: false })
    const { call, registered } = await chatSession()
    expect(Object.keys(registered).sort()).toEqual([
      'advisor',
      'repository_list',
      'thread_done',
      'thread_list',
      'thread_reopen',
      'thread_unarchive',
      'thread_update',
    ])
    expect((await call('repository_list', {})).repositories).toContainEqual(expect.objectContaining({ path: api.root }))
  })

  it("gives each thread the folder it works in: its worktree and branch, or the project's checkout", async () => {
    const { call } = await chatSession()
    const shared = await ws.createTask({ projectId: api.id, title: 'Shared checkout', mode: 'current' })
    const own = await ws.createTask({ projectId: api.id, title: 'Own branch', mode: 'worktree' })
    await ws.setupTask(own.id)
    const [binding] = ws.listBindings(own.id)
    const rows = (await call('thread_list', {})).threads as { threadId: string }[]
    expect(rows.find((row) => row.threadId === shared.id)).toMatchObject({ path: ws.listRepositories(api.id)[0]!.root })
    expect(rows.find((row) => row.threadId === shared.id)).not.toHaveProperty('branch')
    expect(rows.find((row) => row.threadId === own.id)).toMatchObject({
      path: binding!.cwd,
      branch: binding!.taskBranch,
    })
    expect(binding!.cwd).not.toBe(ws.listRepositories(api.id)[0]!.root)
    // A thread with no project has no folder until it runs, and listing it does not make one.
    const chore = await ws.createTask({ projectId: NO_PROJECT, title: 'Tidy downloads', mode: 'current' })
    expect(
      (await call('thread_list', {})).threads.find((row: { threadId: string }) => row.threadId === chore.id),
    ).not.toHaveProperty('path')
    expect(ws.existingThreadFolder(chore.id)).toBeNull()
  })
})

describe('thread_start parts', () => {
  it('keeps parts by id to hosts that run cards and a host per thread to parts', async () => {
    await callerIn(api)
    const { call } = tools('caller')
    await expect(
      call('thread_start', {
        request: 'x',
        threads: [
          { id: 'a', prompt: 'A', repository: 'api' },
          { id: 'b', prompt: 'B', repository: 'web', needs: ['a'] },
        ],
      }),
    ).rejects.toThrow(/do not work on this host/)
    await expect(
      call('thread_start', { threads: [{ prompt: 'A', repository: 'api', host: 'other' }] }),
    ).rejects.toThrow(/only for parts with ids/)
  })
})

describe('thread_message picks how a message reaches a busy thread', () => {
  const step = (sessionId: string, summary: string) => {
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      sessionId,
      JSON.stringify({ kind: 'tool-use', toolUseId: 't1', name: 'Bash', summary }),
    )
    db.exec('PRAGMA foreign_keys = ON')
  }

  it('reads auto as steer from the starter and a thread that follows, and queue from a peer; an override wins', () => {
    expect(messageMode('auto', { follows: false, relation: 'started' })).toBe('steer')
    expect(messageMode('auto', { follows: false, relation: 'following' })).toBe('steer')
    expect(messageMode('auto', { follows: true })).toBe('steer')
    expect(messageMode('auto', { follows: false })).toBe('queue')
    expect(messageMode('auto', { follows: false, relation: 'starter' })).toBe('queue')
    expect(messageMode('queue', { follows: true })).toBe('queue')
    expect(messageMode('steer', { follows: false })).toBe('steer')
  })

  it('steers a correction from the starting thread into the running turn and says so, with its state and step', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    step('started-1', 'pnpm install')
    const sent = await tools('caller').call('thread_message', {
      threadId: out.started[0].threadId,
      text: 'Change of direction: do not push, wait for me.',
    })
    expect(submitted.at(-1)).toMatchObject({ id: 'started-1', mode: 'steer' })
    expect(sent).toMatchObject({
      sent: true,
      mode: 'steer',
      delivery: 'steered',
      state: 'running',
      step: 'pnpm install',
      note: expect.stringContaining('reached the turn'),
    })
  })

  it('queues a peer’s note behind the running turn, unless the peer asks to steer', async () => {
    await callerIn(api)
    const peer = await ws.createTask({ projectId: api.id, title: 'Orders API', mode: 'current' })
    session('peer', peer.id)
    const queued = await tools('caller').call('thread_message', { threadId: peer.id, text: 'The contract changed.' })
    expect(submitted.at(-1)).toMatchObject({ id: 'peer', mode: 'queue' })
    expect(queued).toMatchObject({ mode: 'queue', delivery: 'queued', state: 'running' })
    const urgent = await tools('caller').call('thread_message', {
      threadId: peer.id,
      text: 'Stop: that migration drops a column.',
      mode: 'steer',
    })
    expect(urgent).toMatchObject({ mode: 'steer', delivery: 'steered' })
  })

  it('steers Ramu’s chat into any running thread, and starts a turn on an idle one', async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat', chat.id)
    const busy = await ws.createTask({ projectId: web.id, title: 'Sidebar', mode: 'current' })
    session('busy', busy.id)
    expect(
      await tools('chat').call('thread_message', { threadId: busy.id, text: 'Work in the main checkout.' }),
    ).toMatchObject({ mode: 'steer', delivery: 'steered', following: true })
    const idle = await ws.createTask({ projectId: web.id, title: 'Footer', mode: 'current' })
    session('idle', idle.id).state = 'idle'
    expect(
      await tools('chat').call('thread_message', { threadId: idle.id, text: 'Please also fix the footer.' }),
    ).toMatchObject({ delivery: 'started', state: 'idle', note: expect.stringContaining('started a new turn') })
  })
})

describe('a thread with a goal that ends its turn mid-work', () => {
  const said = (sessionId: string, text: string) => {
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      sessionId,
      JSON.stringify({ kind: 'text', text }),
    )
    db.exec('PRAGMA foreign_keys = ON')
  }
  const ended = async (text: string, { goal = true, startedAt = Date.now() + 2000 } = {}) => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt: 'Upgrade the router' }] })
    const child = sessions.get('started-1')!
    // Its agent started after the checkout's last commit, unless a test says otherwise.
    child.createdAt = startedAt
    if (goal) sessionGoals.set(child.id, { status: 'completed', objective: 'Upgrade the router' })
    said(child.id, text)
    child.state = 'idle'
    await service.tick()
    return out.started[0].threadId as string
  }

  it('reads a message about work still underway, and not one that reports a result', () => {
    for (const text of [
      'Installing dependencies now…',
      'Running the full test suite...',
      'Installing dependencies now.',
      'Started `pnpm install` in the background. I will wait for it and report back.',
      'The build is still running',
      'Kicked off the migration; I will continue once it finishes.',
    ])
      expect(soundsMidWork(text), text).toBe(true)
    for (const text of [
      'Done. All 42 tests pass and the fix is committed as abc1234.',
      'I waited for the install, then ran the tests: all pass.',
      'Merged into main. Nothing left to do now.',
      'Installing dependencies now…\n\nInstalled, built and tested; committed as abc1234.',
      '',
    ])
      expect(soundsMidWork(text), text).toBe(false)
  })

  it('reports it as stopped mid-work when it committed nothing, never as finished', async () => {
    const threadId = await ended('Installing dependencies now…')
    expect(submitted).toHaveLength(1)
    expect(submitted[0]!.text).toContain(`(threadId ${threadId}): stopped mid-work, not finished`)
    expect(submitted[0]!.text).not.toContain(': finished')
    expect(submitted[0]!.text).not.toContain('Error:')
    expect(submitted[0]!.from).toMatchObject({ outcome: 'interrupted', midWork: true })
  })

  it('reports it as finished once it committed since it started, or when it had no goal', async () => {
    const startedAt = Date.now() - 5000
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'wip'], {
      cwd: apiRoot,
    })
    await ended('Pushed the branch. Running the full test suite...', { startedAt })
    expect(submitted.at(-1)!.text).toContain(': finished')
  })

  it('leaves a thread without a goal as it was', async () => {
    await ended('Installing dependencies now…', { goal: false })
    expect(submitted.at(-1)!.text).toContain(': finished')
    // A finished report is gathered with the others, and carries the one line a digest of them shows.
    expect(submitted.at(-1)!.brief).toMatch(/^".+" \(threadId .+\): finished/)
  })
})

describe('orchestrating threads', () => {
  const record = (sessionId: string, seq: number, event: object) => {
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
      sessionId,
      seq,
      JSON.stringify(event),
    )
    db.exec('PRAGMA foreign_keys = ON')
  }
  const startOne = async (prompt = 'Write the migration') => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', { threads: [{ prompt }] })
    return out.started[0].threadId as string
  }
  const mainChat = async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
    session('chat', chat.id).state = 'idle'
    return chat
  }

  it('finds a thread by a short id, its title or its session, and names the related ones for an id that matches none', async () => {
    const child = await startOne()
    const byPrefix = await tools('caller').call('thread_message', { threadId: child.slice(0, 8), text: 'hi' })
    expect(byPrefix).toMatchObject({ sent: true, threadId: child, title: ws.getTask(child).title })
    const byTitle = await tools('caller').call('thread_status', { threadId: 'Write the migration', brief: true })
    expect(byTitle[0]).toMatchObject({ threadId: child })
    expect(await tools('caller').call('thread_status', { threadId: 'started-1', brief: true })).toMatchObject([
      { threadId: child },
    ])
    // The link Copy link gives, bare or with its title, as a thread chip in a message sends it.
    for (const threadId of [threadLink(child), threadChipSource('Write the migration', child)])
      expect(await tools('caller').call('thread_status', { threadId, brief: true })).toMatchObject([
        { threadId: child },
      ])
    // An id an agent garbled names the threads it may have meant, instead of calling them unrelated.
    const garbled = `${child.slice(0, 9)}ffff-ffff-ffffffffffff`
    await expect(tools('caller').call('thread_message', { threadId: garbled, text: 'hi' })).rejects.toThrow(
      new RegExp(`no thread matches "${garbled}".*${child}`),
    )
    await expect(tools('caller').call('thread_done', { threadId: garbled })).rejects.toThrow(/no thread matches/)
  })

  it('reaches a thread started after another while it waits, by message and status', async () => {
    checkoutDefault = 'worktree'
    await callerIn(api)
    const first = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Rename the field' }] })).started[0]
      .threadId as string
    const second = (
      await tools('caller').call('thread_start', { threads: [{ prompt: 'Use the renamed field', after: first }] })
    ).started[0].threadId as string
    const status = await tools('caller').call('thread_status', { threadId: second })
    expect(status[0]).toMatchObject({ threadId: second, state: 'not started', waiting: { reason: 'after-thread' } })
    expect(
      await tools('caller').call('thread_message', { threadId: second, text: 'Also update the docs.' }),
    ).toMatchObject({ sent: true, queued: true })
  })

  // Two threads, the second set to start after the first, which never ran: it waits for room.
  const waitingPair = async () => {
    checkoutDefault = 'worktree'
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    await callerIn(api)
    sessions.get('caller')!.state = 'idle'
    const start = async (input: Record<string, unknown>) =>
      (await tools('caller').call('thread_start', { threads: [input] })).started[0].threadId as string
    const first = await start({ prompt: 'Rename the field' })
    const second = await start({ prompt: 'Use the renamed field', title: 'Use it', after: first })
    return { admission, first, second }
  }
  const markDone = (id: string) => {
    ws.setDone(id, true)
    service.admission?.leave(id)
  }
  const reopen = (id: string) => {
    ws.setDone(id, false)
    service.rejoin(id)
  }

  it('holds a thread set to start after one marked done unfinished, and tells the thread that asked', async () => {
    const { first, second } = await waitingPair()
    markDone(first)
    await service.tick()
    await service.tick()
    expect(sessions.has('started-1')).toBe(false)
    expect(service.parked(second)?.waiting).toEqual({
      kind: 'stopped',
      after: { taskId: first, title: expect.any(String) },
    })
    expect(service.waitsOn(second)).toBeNull()
    expect(delivered).toEqual([{ id: 'caller', text: expect.stringContaining('"Use it" (threadId') }])

    reopen(first)
    await service.tick()
    expect(service.parked(second)?.waiting).toMatchObject({ kind: 'thread', taskId: first })
    expect(service.parked(first)?.waiting).toMatchObject({ kind: 'room' })
  })

  it('takes a waiting thread marked done out of the line for good, keeping its brief for reopening', async () => {
    const { admission, first, second } = await waitingPair()
    markDone(second)
    markDone(first)
    await service.tick()
    // As after a restart, which puts every waiting start back in line.
    service.resumeWaitingStarts()
    await service.tick()
    expect(sessions.has('started-1')).toBe(false)
    expect(admission.startNow(second)).toBe(false)
    expect(service.waitsOn(second)).toBeNull()
    expect(delivered).toEqual([])

    reopen(first)
    reopen(second)
    expect(service.parked(second)).toMatchObject({
      prompt: expect.stringContaining('Use the renamed field'),
      waiting: { kind: 'thread' },
    })
    expect(service.parked(first)?.waiting).toMatchObject({ kind: 'room' })
  })

  it('starts a thread a person writes to after marking it done with the brief it waited with', async () => {
    const { first } = await waitingPair()
    markDone(first)
    await service.startParked(first, 'Go on')
    expect(ws.getTask(first).doneAt).toBeFalsy()
    expect((events.get('started-1')![0] as { text: string }).text).toMatch(/^Rename the field/)
  })

  it('keeps a message held for after a thread marked done unfinished, and tells its sender', async () => {
    const { first } = await waitingPair()
    service.admission = undefined
    const other = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Write the docs' }] })).started[0]
      .threadId as string
    await tools('caller').call('thread_message', { threadId: other, text: 'Now the field.', after: first })
    const before = submitted.length
    markDone(first)
    await service.tick()
    await service.tick()
    expect(submitted.slice(before).filter((entry) => entry.text.includes('Now the field.'))).toEqual([])
    expect(delivered.filter((entry) => entry.text.includes('was not sent'))).toHaveLength(1)
    expect(service.waitsOn(other)).toBeNull()

    reopen(first)
    expect(service.waitsOn(other)).toMatchObject({ threadId: first })
  })

  it('starts a waiting thread once the thread it starts after is deleted', async () => {
    checkoutDefault = 'worktree'
    await callerIn(api)
    const first = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Rename the field' }] })).started[0]
      .threadId as string
    await tools('caller').call('thread_start', { threads: [{ prompt: 'Use the renamed field', after: first }] })
    expect(sessions.has('started-2')).toBe(false)
    await ws.deleteTask(first, false)
    await service.tick()
    await vi.waitFor(() => expect(sessions.has('started-2')).toBe(true))
  })

  it('keeps the brief of a start that fails, says why, and tries again with Start now', async () => {
    checkoutDefault = 'worktree'
    await callerIn(api)
    const first = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Rename the field' }] })).started[0]
      .threadId as string
    const second = (
      await tools('caller').call('thread_start', { threads: [{ prompt: 'Use the renamed field', after: first }] })
    ).started[0].threadId as string
    const listBindings = ws.listBindings.bind(ws)
    const broken = vi.spyOn(ws, 'listBindings').mockImplementation((id) => {
      if (id === second) throw new Error('worktree is not ready')
      return listBindings(id)
    })
    await ws.deleteTask(first, false)
    await service.tick()
    await vi.waitFor(() =>
      expect(service.parked(second)?.waiting).toEqual({ kind: 'stopped', reason: 'worktree is not ready' }),
    )
    expect(
      await tools('caller').call('thread_message', { threadId: second, text: 'Also update the docs.' }),
    ).toMatchObject({ sent: true })
    broken.mockRestore()
    expect(service.requeue(second)).toBe(true)
    await vi.waitFor(() => expect(sessions.has('started-2')).toBe(true))
  })

  it('starts after a thread that works in the project’s own checkout, on the branch that checkout has out', async () => {
    await callerIn(api)
    const shared = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Change the schema here' }] }))
      .started[0].threadId as string
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Build on the schema', after: shared }],
    })
    expect(out.started[0].error).toBeUndefined()
    expect(out.started[0].note).toMatch(/after|deliver|starts/i)
    // Once the shared thread stops, its commits are on that branch, so the waiting one starts.
    sessions.get('started-1')!.state = 'idle'
    record('started-1', 2, { kind: 'text', text: 'Schema changed.' })
    await service.tick()
    await service.tick()
    expect(sessions.has('started-2')).toBe(true)
  })

  it('shows a started thread’s question in the thread that started it without waking that thread', async () => {
    const child = await startOne()
    sessions.get('caller')!.state = 'idle'
    sessions.get('started-1')!.state = 'needs-input'
    const question = {
      kind: 'question',
      requestId: 'q1',
      responseMode: 'ramu',
      questions: [{ question: 'Which layout?', header: 'Layout', multiSelect: false, options: [] }],
    }
    record('started-1', 2, question)
    openQuestions.set('started-1', [question])
    await service.tick()
    expect(questionCards).toEqual([
      {
        id: 'caller',
        taskId: child,
        title: expect.any(String),
        sessionId: 'started-1',
        request: { requestId: 'q1', questions: question.questions, responseMode: 'ramu' },
        open: true,
      },
    ])
    // The question is the person's: the starting thread's agent is not woken to repeat it.
    expect(submitted.filter((entry) => entry.id === 'caller')).toEqual([])
    // Answered in either place, the card there says so; a thread waiting for an approval still reports.
    openQuestions.set('started-1', [])
    events.set('started-1', [{ kind: 'request-resolved', requestId: 'q1', outcome: 'answered' }])
    sessions.get('started-1')!.state = 'running'
    record('started-1', 3, { kind: 'request-resolved', requestId: 'q1', outcome: 'answered' })
    await service.tick()
    expect(questionCards.at(-1)).toMatchObject({ id: 'caller', open: false, outcome: 'answered' })
    expect(questionCards).toHaveLength(2)
    await service.tick()
    expect(questionCards).toHaveLength(2)
    expect(submitted.filter((entry) => entry.id === 'caller')).toEqual([])
  })

  it('shows what a thread waits for the person to approve, and who can answer it', async () => {
    const child = await startOne()
    sessions.get('started-1')!.state = 'needs-input'
    record('started-1', 2, {
      kind: 'permission-request',
      requestId: 'r1',
      toolName: 'Bash',
      title: 'Install a package',
      detail: 'pnpm add left-pad',
    })
    const [status] = await tools('caller').call('thread_status', { threadId: child })
    expect(status.waitingOn).toEqual([
      {
        kind: 'approval',
        requestId: 'r1',
        asks: 'Install a package',
        detail: 'pnpm add left-pad',
        answeredBy: 'the person, on the approval card in that thread',
      },
    ])
    expect(status.next).toMatch(/only they can give/)
    record('started-1', 3, { kind: 'request-resolved', requestId: 'r1', outcome: 'allow' })
    const [after] = await tools('caller').call('thread_status', { threadId: child })
    expect(after.waitingOn).toBeUndefined()
  })

  it('marks done a thread waiting for the person once they answer and its turn ends', async () => {
    const child = await startOne()
    sessions.get('started-1')!.state = 'needs-input'
    record('started-1', 2, {
      kind: 'permission-request',
      requestId: 'r1',
      toolName: 'Bash',
      title: 'Install',
      detail: '',
    })
    const out = await tools('caller').call('thread_done', { threadId: child })
    expect(out).toMatchObject({ marking: true, queued: true, waitingOn: [{ kind: 'approval', asks: 'Install' }] })
    expect(out.next).toMatch(/Only the person can answer/)
    await service.tick()
    await service.tick()
    expect(ws.getTask(child).doneAt).toBeFalsy()
    record('started-1', 3, { kind: 'request-resolved', requestId: 'r1', outcome: 'allow' })
    sessions.get('started-1')!.state = 'idle'
    record('started-1', 4, { kind: 'text', text: 'Installed and done.' })
    await service.tick()
    await service.tick()
    expect(ws.getTask(child).doneAt).toBeTruthy()
  })

  it('passes the person’s commit and push approval to a thread it started, and only one the person gave', async () => {
    const child = await startOne()
    await expect(
      tools('caller').call('thread_message', { threadId: child, text: 'Commit your work.', approval: ['commit'] }),
    ).rejects.toThrow(/has not approved commit/)
    record('caller', 2, { kind: 'user', text: 'Looks good, commit and push it all.' })
    const out = await tools('caller').call('thread_message', {
      threadId: child,
      text: 'Finish up.',
      approval: ['commit', 'push'],
    })
    expect(out).toMatchObject({ sent: true })
    expect(submitted.at(-1)!.text).toContain("The person approved: commit and push this thread's work.")
    // The thread it reached may pass it on to the threads it starts in turn.
    const grandchild = (
      await tools('started-1').call('thread_start', { threads: [{ prompt: 'Write the down migration' }] })
    ).started[0].threadId as string
    expect(
      await tools('started-1').call('thread_message', { threadId: grandchild, text: 'Go.', approval: ['push'] }),
    ).toMatchObject({ sent: true })
    // A message another agent sent, or one that says not to, is no approval.
    const other = (await tools('caller').call('thread_start', { threads: [{ prompt: 'Second part' }] })).started[0]
      .threadId as string
    record('caller', 3, { kind: 'user', text: 'Please do not commit yet.' })
    db.prepare("DELETE FROM agent_events WHERE session_id = 'caller' AND seq = 2").run()
    await expect(
      tools('caller').call('thread_message', { threadId: other, text: 'Go.', approval: ['commit'] }),
    ).rejects.toThrow(/has not approved/)
    // Only to a thread it started.
    await expect(
      tools('started-1').call('thread_message', {
        threadId: ws.getTask(child).startedFrom!.taskId!,
        text: 'x',
        approval: ['commit'],
      }),
    ).rejects.toThrow(/only to the threads it started/)
  })

  it('moves a thread’s reports to another thread', async () => {
    const child = await startOne()
    const caller = ws.getTask(child).startedFrom!.taskId!
    // The thread itself cannot move its reports, nor can an unrelated one.
    await expect(tools('started-1').call('thread_update', { reportTo: caller })).rejects.toThrow(
      /does not move its own/,
    )
    const chat = await mainChat()
    // A thread cannot report to one that reports, through its starters, to it.
    await expect(tools('chat').call('thread_update', { threadId: caller, reportTo: child })).rejects.toThrow(
      /already reports to this one/,
    )
    const out = await tools('caller').call('thread_update', { threadId: child, reportTo: chat.id })
    expect(out).toMatchObject({
      changed: ['reportTo'],
      reportTo: { threadId: chat.id },
    })
    const link = db.prepare('SELECT * FROM thread_links WHERE target_task_id = ?').get(child) as Record<string, unknown>
    expect(link).toMatchObject({ source_task_id: chat.id, source_session_id: 'chat', reported: null })
    expect(ws.getTask(child).startedFrom?.taskId).toBe(chat.id)
    expect(service.related(chat.id)).toContainEqual({ taskId: child, relation: 'started' })
    expect(service.related(caller).some((entry) => entry.taskId === child)).toBe(false)
    // Its next report goes to the new thread.
    sessions.get('started-1')!.state = 'idle'
    record('started-1', 2, { kind: 'text', text: 'Migration written.' })
    await service.tick()
    await service.tick()
    expect(submitted.some((entry) => entry.id === 'chat' && entry.text.includes(child))).toBe(true)
    // That thread may move it on again, here back to the thread that started it.
    expect(await tools('chat').call('thread_update', { threadId: child, reportTo: caller })).toMatchObject({
      reportTo: { threadId: caller },
    })
  })
})

describe('Helpers on a named model', () => {
  const helperOf = (out: { started: { threadId: string }[] }) => ws.getTask(out.started[0]!.threadId)
  const agentOf = (taskId: string) => [...sessions.values()].find((entry) => entry.taskId === taskId)!

  it("reads the asking thread's checkout in place, with no worktree or setup, even where the project defaults to worktrees", async () => {
    checkoutDefault = 'worktree'
    const { task } = await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Second opinion on the dueDate column' }],
      model: 'gpt-5.5',
    })
    const helper = helperOf(out)
    expect(helper.mode).toBe(task.mode)
    expect(helper.workspaceId).toBe(task.workspaceId)
    expect(isHelperThread(db, helper.id)).toBe(true)
    expect(isReadOnlyThread(db, helper.id)).toBe(true)
    expect(agentOf(helper.id).settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5' })
    expect(calls).not.toContain('tasks.setup')
    // A thread on a model nobody named keeps the project's own checkout and is no helper.
    const plain = helperOf(await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the column' }] }))
    expect(plain.mode).toBe('worktree')
    expect(isHelperThread(db, plain.id)).toBe(false)
  })

  it('gets its own worktree only when it must write code beside the asking thread', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Write the dueDate migration', writes: true }],
      model: 'gpt-5.5',
    })
    const helper = helperOf(out)
    expect(helper.mode).toBe('worktree')
    expect(isHelperThread(db, helper.id)).toBe(true)
    expect(isReadOnlyThread(db, helper.id)).toBe(false)
    expect(calls).toContain('tasks.setup')
  })

  it("runs as the asking agent's own sub-agent on the same provider, and as a thread otherwise", async () => {
    await callerIn(api)
    const { call } = tools('caller')
    // The caller runs on Claude Code, and so does Opus: nothing starts in Ramu.
    const native = await call('thread_start', { threads: [{ prompt: 'Review the dueDate change' }], model: 'opus' })
    expect(native).toMatchObject({
      started: [],
      subagents: [{ model: 'opus', prompt: 'Review the dueDate change' }],
      subagentsNext: expect.stringContaining('sub-agent tool'),
    })
    expect(calls).not.toContain('tasks.create')
    expect(await call('advisor', { model: 'opus', focus: 'Nullable?' })).toMatchObject({
      subagents: [{ model: 'opus', prompt: expect.stringContaining('Nullable?') }],
    })
    expect(calls).not.toContain('tasks.create')
    // Asked to keep it a thread, or to write code in its own worktree, it starts as a thread on that model.
    const kept = await call('thread_start', { threads: [{ prompt: 'Review it' }], model: 'opus', subagent: false })
    expect(agentOf(kept.started[0].threadId).settings).toMatchObject({ provider: 'claude-code', model: 'opus' })
    const writer = await call('thread_start', { threads: [{ prompt: 'Fix it', writes: true }], model: 'opus' })
    expect(helperOf(writer).mode).toBe('worktree')
    // Another provider's model is always a thread.
    expect((await call('thread_start', { threads: [{ prompt: 'Review' }], model: 'gpt-5.5' })).started).toHaveLength(1)
  })

  it("names the model each runtime's sub-agent tool takes, and none it cannot run", () => {
    const claude = providerAdapter('claude-code').native!.subagentModel!
    expect(claude('claude-sonnet-4-5')).toBe('sonnet')
    expect(claude('opus[1m]')).toBe('opus')
    expect(claude('haiku')).toBe('haiku')
    expect(claude('default')).toBeNull()
    expect(providerAdapter('codex').native!.subagentModel!('gpt-5.5')).toBe('gpt-5.5')
    expect(providerAdapter('opencode').native?.subagentModel).toBeUndefined()
  })

  it('sends its final answer into the asking turn as soon as it settles, without waiting for the next pass', async () => {
    await callerIn(api)
    const out = await tools('caller').call('thread_start', {
      threads: [{ prompt: 'Second opinion on the column' }],
      model: 'gpt-5.5',
    })
    const helper = agentOf(out.started[0].threadId)
    helper.state = 'idle'
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      helper.id,
      JSON.stringify({ kind: 'text', text: 'Make it non-null with a default.' }),
    )
    service.settled(helper.id)
    await vi.waitFor(() => expect(submitted).toHaveLength(1))
    expect(submitted[0]).toMatchObject({ id: 'caller', mode: 'steer', from: { kind: 'thread-report' } })
    expect(submitted[0]!.text).toContain('Make it non-null with a default.')
    // A thread that is no helper reports with the next pass, queued for the asking turn's end as before.
    const plain = await tools('caller').call('thread_start', { threads: [{ prompt: 'Add the column' }] })
    const worker = agentOf(plain.started[0].threadId)
    worker.state = 'idle'
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, 1, ?)').run(
      worker.id,
      JSON.stringify({ kind: 'text', text: 'Column added.' }),
    )
    service.settled(worker.id)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(submitted).toHaveLength(1)
    await service.tick()
    expect(submitted.at(-1)).toMatchObject({ id: 'caller', mode: 'queue' })
  })

  describe('a skill named with @', () => {
    const briefOfThread = (threadId: string) =>
      (events.get(agentOf(threadId).id)![0] as { text: string }).text as string
    beforeEach(() => {
      const skills: Record<string, HelperSkill> = {
        reviewer: {
          name: 'reviewer',
          content: 'Check each changed line.',
          model: 'gpt-5.5',
          effort: 'low',
          readOnly: true,
        },
        tidy: { name: 'tidy', content: 'Tidy the imports.' },
        'opus-5.5': { name: 'opus-5.5', content: 'A skill named like a model.' },
        stale: { name: 'stale', content: 'Old model.', model: 'gemini-9', effort: 'max' },
      }
      service.skillNamed = (_taskId, name) => skills[name] ?? null
    })

    it("starts a read-only helper on the skill's model and effort, briefed with its instructions", async () => {
      await callerIn(api)
      const out = await tools('caller').call('thread_start', {
        threads: [{ prompt: '@reviewer check the dueDate change' }],
      })
      const helper = helperOf(out)
      expect(isHelperThread(db, helper.id)).toBe(true)
      expect(isReadOnlyThread(db, helper.id)).toBe(true)
      expect(agentOf(helper.id).settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', effort: 'low' })
      expect(helper.title).toBe('reviewer: check the dueDate change')
      const brief = briefOfThread(helper.id)
      expect(brief).toContain('Check each changed line.')
      expect(brief).toContain('check the dueDate change')
      expect(brief).not.toContain('@reviewer')
      expect(out.skills).toEqual([
        expect.objectContaining({ skill: 'reviewer', effort: 'low', readOnly: true, model: 'Codex gpt-5.5' }),
      ])
      // A read-only skill's helper never writes.
      await expect(
        tools('caller').call('thread_start', { threads: [{ prompt: 'Fix it', skill: 'reviewer', writes: true }] }),
      ).rejects.toThrow('only reads')
    })

    it("inherits the asking thread's model where the skill names none, and falls back from one not signed in", async () => {
      const { session: caller } = await callerIn(api)
      caller.settings = { ...caller.settings, provider: 'codex', model: 'gpt-5.5', effort: 'high' }
      // On the asking thread's own model it is that runtime's sub-agent, briefed with the skill.
      const native = await tools('caller').call('thread_start', { threads: [{ prompt: 'Tidy up', skill: 'tidy' }] })
      expect(native).toMatchObject({
        started: [],
        subagents: [{ model: 'gpt-5.5', prompt: expect.stringContaining('Tidy the imports.') }],
      })
      const tidy = await tools('caller').call('thread_start', {
        threads: [{ prompt: 'Tidy up', skill: 'tidy' }],
        subagent: false,
      })
      // Inherited, not sized to the task: no routing.
      expect(agentOf(helperOf(tidy).id).settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', effort: 'high' })
      expect(tidy.started[0].routing).toBeUndefined()
      expect(isReadOnlyThread(db, helperOf(tidy).id)).toBe(true)
      const stale = await tools('caller').call('thread_start', {
        threads: [{ prompt: '@stale\nLook again' }],
        subagent: false,
      })
      expect(agentOf(helperOf(stale).id).settings).toMatchObject({
        provider: 'codex',
        model: 'gpt-5.5',
        effort: 'high',
      })
      expect(stale.skills[0].note).toContain('gemini-9 is not signed in')
      expect(stale.skills[0].note).toContain('no max effort')
    })

    it('lets a model handle win over a skill of the same name, and refuses a skill that is not here', async () => {
      await callerIn(api)
      const out = await tools('caller').call('thread_start', {
        threads: [{ prompt: `@${modelHandle(opus)}\nReview the migration` }],
        subagent: false,
      })
      expect(out.skills).toBeUndefined()
      expect(briefOfThread(out.started[0].threadId)).not.toContain('A skill named like a model.')
      expect(agentOf(out.started[0].threadId).settings.model).toBe('opus')
      await expect(
        tools('caller').call('thread_start', { threads: [{ prompt: 'Go', skill: 'missing' }] }),
      ).rejects.toThrow('No active skill here is named missing')
      // An @ that is neither a model nor a skill stays text.
      const plain = await tools('caller').call('thread_start', { threads: [{ prompt: '@nobody look at it' }] })
      expect(plain.skills).toBeUndefined()
    })
  })
})

describe('briefProblem', () => {
  it('refuses an empty brief or one with a placeholder left in, and lets ordinary text and markup through', () => {
    expect(briefProblem('   \n')).toContain('empty')
    expect(briefProblem('Fix {{ file }} so the build passes')).toContain('{{ file }}')
    expect(briefProblem('Update <insert component name> to the new API')).toContain('<insert component name>')
    expect(briefProblem('Port [TBD] to the worker')).toContain('[TBD]')
    expect(briefProblem('Wrap the list in <div className="row"> and clear the TODO in api.ts')).toBeNull()
    expect(briefProblem('Make <Settings> render your saved choice')).toBeNull()
  })
})

it('reads a message from the thread that started this one as more of its brief, and any other as a peer’s request', () => {
  const fromStarter = threadMessageText('Plan release', 'Also bump the version.', true)
  expect(fromStarter).toContain('More of your brief')
  expect(fromStarter).toContain('Also bump the version.')
  expect(fromStarter).not.toContain('not from the person')
  const fromPeer = threadMessageText('Docs', 'The API changed.', false)
  expect(fromPeer).toContain('Message from the thread "Docs"')
  expect(fromPeer).toContain('ask the person before anything they have not approved')
})

describe('one reply to a message, and no loops', () => {
  /** Three threads that did not start each other: a chat, one in web and one in api. */
  const three = async () => {
    const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'WhatsApp', mode: 'current' })
    session('a', chat.id).state = 'idle'
    const web1 = await ws.createTask({ projectId: web.id, title: 'Overview', mode: 'current' })
    session('b', web1.id).state = 'idle'
    const api1 = await ws.createTask({ projectId: api.id, title: 'Schema', mode: 'current' })
    session('c', api1.id).state = 'idle'
    return { a: chat.id, b: web1.id, c: api1.id }
  }
  const send = (from: string, threadId: string, text: string) =>
    tools(from).call('thread_message', { threadId, text, mode: 'queue' })
  const reports = () => submitted.filter((entry) => entry.from?.kind === 'thread-report')
  /** A message from another agent that has passed through `hops` of them, as a thread's transcript records it. */
  const heard = (sessionId: string, seq: number, taskId: string, hops: number) =>
    says(sessionId, seq, { kind: 'user', text: 'hi', from: { kind: 'thread-message', taskId, title: 'T', hops } })

  it('waits for the message to be read, and answers with that turn rather than what came after', async () => {
    const { a, b } = await three()
    await send('a', b, 'What is left?')
    // An earlier turn ends while the message still waits: it is not the answer.
    says('b', 1, 'Finished what I was on.')
    await service.tick()
    expect(reports()).toEqual([])
    takes('b', 2)
    says('b', 3, 'Two screens are left.')
    says('b', 4, { kind: 'user', text: 'Now something else' })
    says('b', 5, 'Doing something else.')
    sessions.get('b')!.state = 'running'
    await service.tick()
    expect(reports()).toEqual([expect.objectContaining({ id: 'a' })])
    expect(reports()[0]!.from).toMatchObject({ taskId: b, detail: 'Two screens are left.', hops: 1 })
    expect(ws.getTask(b).followedBy).toBeUndefined()
    expect(ws.getTask(a).followedBy).toBeUndefined()
  })

  it('holds the reply until the threads started for the request have reported', async () => {
    const { b } = await three()
    await send('a', b, 'Ship the schema')
    takes('b', 1)
    await tools('b').call('thread_start', { threads: [{ prompt: 'Write the migration' }] })
    // The brief carries how far the request had travelled, so starting a thread never resets it.
    expect(startedWith).toContainEqual(expect.objectContaining({ kind: 'thread-message', hops: 1 }))
    says('b', 2, 'Started a thread for it.')
    sessions.get('started-1')!.state = 'running'
    await service.tick()
    expect(reports()).toEqual([])
    sessions.get('started-1')!.state = 'idle'
    says('started-1', 1, 'Migration written.')
    // As the host holds it: the report waits in the queue of the thread that asked for the work.
    waiting.set('b', [{ from: { kind: 'thread-report', taskId: 'x', title: 'Migration', outcome: 'completed' } }])
    await service.tick()
    // The thread it started wakes it, and only its answer after that is the reply.
    expect(reports().map((entry) => entry.id)).toEqual(['b'])
    const report = reports()[0]!
    waiting.clear()
    says('b', 3, { kind: 'user', text: report.text, from: report.from, at: Date.now() })
    says('b', 4, 'The schema is shipped.')
    await service.tick()
    await service.tick()
    expect(reports().map((entry) => entry.id)).toEqual(['b', 'a'])
    expect(reports()[1]!.from).toMatchObject({ detail: 'The schema is shipped.' })
  })

  it('sends a reply that repeats what the thread last said', async () => {
    const { b } = await three()
    says('b', 1, 'Yes.')
    await send('a', b, 'Still passing?')
    await service.tick()
    // As the host does: the thread is running from the moment it reads the message.
    takes('b', 2)
    sessions.get('b')!.state = 'running'
    await service.tick()
    says('b', 3, 'Yes.')
    sessions.get('b')!.state = 'idle'
    await service.tick()
    expect(reports().at(-1)!.from).toMatchObject({ detail: 'Yes.' })
  })

  it('creates no link back for a reply, and a new request after one asks again', async () => {
    const { a, b } = await three()
    await send('a', b, 'What is left?')
    takes('b', 1)
    const back = await send('b', a, 'Two screens.')
    expect(back).not.toHaveProperty('following')
    expect(ws.getTask(a).followedBy).toBeUndefined()
    says('b', 2, 'Told them.')
    await service.tick()
    // Still a reply after its own link ended: it may answer, and asks for nothing back.
    expect(await send('b', a, 'Correction: three.')).not.toHaveProperty('following')
    expect(ws.getTask(a).followedBy).toBeUndefined()
    takes('a', 1)
    expect(await send('a', b, 'Then do the third.')).toMatchObject({ following: true })
  })

  it('refuses a link that would close a loop of reports', async () => {
    const { a, b, c } = await three()
    await send('a', b, 'Ask the schema thread')
    await send('b', c, 'Which fields?')
    const last = await send('c', a, 'Which release?')
    expect(last).not.toHaveProperty('following')
    expect(last.note).toContain('would loop')
    expect(ws.getTask(a).followedBy).toBeUndefined()
  })

  it('keeps a follow the person asked for standing', async () => {
    const { a, b } = await three()
    await send('a', b, 'What is left?')
    expect(service.followThread(b, a)).toEqual({ following: true })
    says('b', 1, 'First.')
    await service.tick()
    says('b', 2, 'Second.')
    await service.tick()
    expect(reports()).toHaveLength(2)
    expect(ws.getTask(b).followedBy).toEqual([{ taskId: a, title: 'WhatsApp' }])
  })

  it('stops a message that has passed between agents too often, until the person writes', async () => {
    const { a } = await three()
    heard('b', 1, a, MAX_HOPS)
    await expect(send('b', a, 'And again')).rejects.toThrow(/looks like a loop/)
    expect(submitted).toEqual([])
    says('b', 2, { kind: 'user', text: 'Tell them once more' })
    await expect(send('b', a, 'And again')).resolves.toMatchObject({ sent: true })
    expect(submitted[0]!.from).toMatchObject({ hops: 1 })
  })

  it('caps how often two threads wake each other on their own, not what the person asks for', async () => {
    const { a, b } = await three()
    for (let index = 0; index <= PAIR_WAKES; index++) await send('a', b, `Asked ${index}`)
    heard('b', 1, a, 1)
    for (let index = 0; index < PAIR_WAKES; index++) await send('b', a, `Answer ${index}`)
    await expect(send('b', a, 'One too many')).rejects.toThrow(/woken each other/)
  })

  it('stops waking a follower past the limit, and tells it once', async () => {
    const { a, b } = await three()
    await send('a', b, 'What is left?')
    takes('b', 1)
    heard('b', 2, a, MAX_HOPS)
    says('b', 3, 'Again.')
    submitted = []
    await service.tick()
    expect(reports()).toEqual([])
    expect(submitted).toEqual([expect.objectContaining({ id: 'a', from: expect.objectContaining({ kind: 'ramu' }) })])
    expect(ws.getTask(b).followedBy).toBeUndefined()
    service.followThread(b, a)
    says('b', 4, 'And again.')
    await service.tick()
    expect(submitted).toHaveLength(1)
  })
})

describe('thread_start login selection', () => {
  const providerBinaries = {
    'claude-code': {
      binary: '',
      defaultAccountName: 'Personal',
      accounts: [
        { id: 'work', name: 'Work' },
        { id: 'off', name: 'Disabled', enabled: false },
      ],
      accountOrder: ['default', 'work', 'off'],
    },
    codex: {
      binary: '',
      defaultAccountName: 'Codex Main',
      accounts: [{ id: 'codex-work', name: 'Codex Work' }],
      accountOrder: ['default', 'codex-work'],
    },
  }

  it('starts threads on the chosen login by name or id (whole-call and per-thread) and keeps helpers on another login as threads', async () => {
    await callerIn(api)
    ws.setAppState('app-preferences', { providerBinaries })
    const { call } = tools('caller')

    // Whole-call login with explicit model
    const whole = await call('thread_start', {
      model: 'opus',
      login: 'Work',
      threads: [{ prompt: 'Review auth', checkout: 'worktree' }],
    })
    expect(whole.started[0]).toMatchObject({ provider: 'claude-code', model: 'opus', accountId: 'work' })
    expect(sessions.get('started-1')!.settings).toMatchObject({
      provider: 'claude-code',
      model: 'opus',
      accountId: 'work',
    })

    // Per-thread login overriding whole-call login, and a helper on a different login than the caller runs as a thread (not native subagent)
    const perThread = await call('thread_start', {
      model: 'opus',
      login: 'Personal',
      threads: [
        { prompt: 'Check billing', login: 'work' },
        { prompt: 'Check ui', checkout: 'worktree' },
      ],
    })
    expect(perThread.subagents).toBeUndefined()
    expect(perThread.started).toHaveLength(2)
    expect(sessions.get('started-2')!.settings.accountId).toBe('work')
    expect(sessions.get('started-3')!.settings.accountId).toBe('default')
  })

  it('refuses disabled, unknown, or wrong-provider logins without falling back', async () => {
    await callerIn(api)
    ws.setAppState('app-preferences', { providerBinaries })
    const { call } = tools('caller')

    await expect(
      call('thread_start', { model: 'opus', login: 'Disabled', threads: [{ prompt: 'Test', checkout: 'worktree' }] }),
    ).rejects.toThrow(/turned off/)

    await expect(
      call('thread_start', { model: 'opus', login: 'Codex Work', threads: [{ prompt: 'Test', checkout: 'worktree' }] }),
    ).rejects.toThrow(/login for Codex, not Claude/)

    await expect(
      call('thread_start', { model: 'opus', login: 'Nope', threads: [{ prompt: 'Test', checkout: 'worktree' }] }),
    ).rejects.toThrow(/not an enabled Claude login/)
  })

  it('keeps Models for started threads rules winning over an agent login choice, and sizes on the login provider when no rule overrides', async () => {
    await callerIn(api)
    const resetsAt = Date.now() + 2 * 3_600_000
    usageReadings = [
      { provider: 'claude-code', window: 'five_hour', usedPercent: 90, resetsAt, status: 'warning', updatedAt: 1 },
      { provider: 'codex', window: 'five_hour', usedPercent: 5, resetsAt, status: 'ok', updatedAt: 1 },
    ]
    const rules = { providers: [], strong: null, mid: null, small: null, switchProviders: 'room' as const }

    // No person rule for mid: agent chose login 'Work' on Claude without model -> stays on Claude (does not switch to Codex)
    ws.setAppState('app-preferences', { providerBinaries, startedThreads: rules })
    await tools('caller').call('thread_start', {
      login: 'Work',
      threads: [{ prompt: 'Add the dueDate column' }],
    })
    expect(sessions.get('started-1')!.settings).toMatchObject({ provider: 'claude-code', accountId: 'work' })

    // Person rule sets mid to Codex with accountId 'codex-work': person's rule wins over agent's login
    ws.setAppState('app-preferences', {
      providerBinaries,
      startedThreads: {
        ...rules,
        mid: { provider: 'codex', model: 'gpt-5.5', effort: 'low', accountId: 'codex-work' },
      },
    })
    await tools('caller').call('thread_start', {
      login: 'Work',
      threads: [{ prompt: 'Add the dueDate index' }],
    })
    expect(sessions.get('started-2')!.settings).toMatchObject({
      provider: 'codex',
      model: 'gpt-5.5',
      accountId: 'codex-work',
    })

    // Person allows only Codex: agent's Claude login without model is refused
    ws.setAppState('app-preferences', {
      providerBinaries,
      startedThreads: { ...rules, providers: ['codex'] },
    })
    await expect(
      tools('caller').call('thread_start', {
        login: 'Work',
        threads: [{ prompt: 'Add the dueDate filter' }],
      }),
    ).rejects.toThrow(/not allowed for threads agents start/)
  })

  const login = (accountId?: string) => {
    const caller = sessions.get('caller')!
    const { accountId: _old, ...settings } = caller.settings
    sessions.set('caller', { ...caller, settings: { ...settings, ...(accountId ? { accountId } : {}) } })
  }
  const start = async (prompt: string, input: Record<string, unknown> = {}) =>
    (await tools('caller').call('thread_start', { threads: [{ prompt, checkout: 'worktree' }], ...input })).started[0]

  it('starts on the login the chat is on now when none is named, also after it changes and when the model is routed', async () => {
    await callerIn(api)
    // The provider's selected login is another one than the chat's.
    const selected = {
      ...providerBinaries,
      'claude-code': { ...providerBinaries['claude-code'], accountId: 'work' },
    }
    ws.setAppState('app-preferences', { providerBinaries: selected })
    // Settings that name no login run on the default one, so the started thread names it.
    expect(await start('Add the dueDate column')).toMatchObject({ provider: 'claude-code', accountId: 'default' })
    expect(sessions.get('started-1')!.settings.accountId).toBe('default')

    login('work')
    const routed = await start('Add the dueDate index')
    expect(routed).toMatchObject({ provider: 'claude-code', accountId: 'work' })
    expect(routed.namedLogin).toBeUndefined()
    expect(await start('Add the dueDate filter', { model: 'opus' })).toMatchObject({ accountId: 'work' })
    expect(await start('@opus\nAdd the dueDate sort')).toMatchObject({ accountId: 'work' })
    // Another provider keeps a login of its own.
    expect((await start('Add the dueDate label', { model: 'gpt-5.5' })).accountId).toBeUndefined()

    // Picked while the chat's turn runs: it counts at once, though that turn ends on the earlier login.
    heldSettings.set('caller', { ...sessions.get('caller')!.settings, accountId: 'default' })
    expect(await start('Add the dueDate badge')).toMatchObject({ accountId: 'default' })
  })

  it.each([
    ['account', { accountId: 'work' }],
    ['model', { model: 'sonnet', effort: 'medium' }],
    ['provider', { provider: 'codex', model: 'gpt-5.5', effort: 'low', accountId: 'codex-work' }],
  ] as const)('later threads follow a change of %s, made at rest or while a turn runs', async (_kind, change) => {
    await callerIn(api)
    ws.setAppState('app-preferences', { providerBinaries })
    const now = service.currentSettings(sessions.get('caller')!)
    const next = { ...now, ...change } as AgentSettings
    // Waiting for the turn to end.
    heldSettings.set('caller', next)
    expect(service.currentSettings(sessions.get('caller')!)).toEqual({ ...next, serviceTier: 'standard' })
    // Applied, by the person or by a limit.
    heldSettings.delete('caller')
    sessions.set('caller', { ...sessions.get('caller')!, provider: next.provider, settings: next })
    expect(service.currentSettings(sessions.get('caller')!)).toEqual(next)
    const started = await start('Add the dueDate column', { model: next.provider === 'codex' ? 'gpt-5.5' : 'opus' })
    expect(started).toMatchObject({ provider: next.provider, accountId: next.accountId })
  })

  it('marks a login the agent named that is not the chat’s own, so the card shows it', async () => {
    await callerIn(api)
    ws.setAppState('app-preferences', { providerBinaries })
    expect(await start('Review auth', { model: 'opus', login: 'Work' })).toMatchObject({
      accountId: 'work',
      namedLogin: { provider: 'claude-code', accountId: 'work' },
    })
    login('work')
    expect((await start('Review billing', { model: 'opus', login: 'Work' })).namedLogin).toBeUndefined()
    expect(await start('Review search', { login: 'Personal' })).toMatchObject({
      namedLogin: { provider: 'claude-code', accountId: 'default' },
    })
  })

  it('gives a waiting thread moved back to the chat’s provider the login the chat is on now', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    await callerIn(api)
    ws.setAppState('app-preferences', { providerBinaries })
    const { threadId } = await start('Wait for room', { model: 'gpt-5.5' })
    expect(service.parked(threadId)!.settings).toMatchObject({ provider: 'codex' })
    login('work')
    await tools('caller').call('thread_update', { threadId, model: 'opus' })
    expect(service.parked(threadId)!.settings).toMatchObject({ provider: 'claude-code', accountId: 'work' })
    admission.stop()
  })
})

describe('a chat’s standing instructions', () => {
  const chat = async () => {
    const task = await ws.createTask({ projectId: NO_PROJECT, title: 'Trip planning', mode: 'current' })
    markInAppChat(db, task.id, 'Chat')
    session('chat', task.id, { access: 'full' })
    return task
  }

  it('go to every thread it starts, and theirs, as they were then', async () => {
    const task = await chat()
    saveChatInstructions(db, task.id, 'Always write the test first.', 'person')
    const out = await tools('chat').call('thread_start', { threads: [{ prompt: 'Add the field', repository: 'api' }] })
    const started = out.started[0].threadId as string
    saveChatInstructions(db, task.id, 'Something newer.', 'person')
    expect(instructionsView(db, started)).toEqual({
      text: 'Always write the test first.',
      from: { chat: 'Trip planning' },
    })
    expect(instructionsBlock(db, started)).toContain('Always write the test first.')
    expect(instructionsToInherit(db, started)).toMatchObject({ text: 'Always write the test first.' })
    expect(ws.getTask(started).instructions).toBe('started')
    expect(ws.getTask(task.id).instructions).toBe('set')
  })

  it('come with a paired host’s request, naming that host', async () => {
    const [started] = await service.startForHost(
      { id: 'dev1', name: 'studio', kind: 'host', maxAccess: 'edits', role: 'owner' } as DeviceInfo,
      {
        thread: { prompt: 'Backfill', project: 'web' },
        depth: 1,
        access: 'edits',
        settings: DEFAULT_AGENT_SETTINGS,
        from: { host: 'laptop', thread: 'Chat', request: '' },
        instructions: { text: 'Keep it small.', chat: 'Trip planning' },
      },
    )
    expect(instructionsView(db, started!.taskId)).toEqual({
      text: 'Keep it small.',
      from: { chat: 'Trip planning', host: 'studio' },
    })
  })

  it('change through the chat’s agent only when the person asked in this turn', async () => {
    const task = await chat()
    const change = () => tools('chat').call('project_instructions', { instructions: 'Reply in Indonesian.' })
    await expect(change()).rejects.toThrow(/Only the person/)
    personTurn = { seq: 1, first: false }
    await expect(change()).resolves.toEqual({ saved: true, characters: 20 })
    expect(instructionsView(db, task.id)).toMatchObject({ text: 'Reply in Indonesian.', by: 'agent' })
  })

  it('are offered to a chat only', async () => {
    const task = await ws.createTask({ projectId: api.id, title: 'Plain', mode: 'current' })
    session('plain', task.id)
    expect(tools('plain').registered.project_instructions).toBeUndefined()
    expect(ws.getTask(task.id).instructions).toBeUndefined()
  })
})

describe('starting another project', () => {
  const project = async () => {
    const task = await ws.createTask({ projectId: NO_PROJECT, title: 'Shop work', mode: 'current' })
    markInAppChat(db, task.id, 'Project')
    session('chat', task.id, { access: 'auto' })
    return task
  }
  const make = (input: object = {}) =>
    tools('chat').call('project_start', { name: 'Trip planning', message: 'Plan the trip to Lombok', ...input })
  const sessionOf = (taskId: string) => [...sessions.values()].find((entry) => entry.taskId === taskId)!
  const starterOf = (taskId: string) =>
    (
      db.prepare('SELECT source_task_id AS id FROM thread_links WHERE target_task_id = ?').get(taskId) as {
        id: unknown
      }
    ).id

  it('makes a project of the person’s own, with its Context and instructions and no more access', async () => {
    const from = await project()
    personTurn = { seq: 4, first: false }
    const out = await make({ repositories: ['API'], instructions: 'Answer in Indonesian.' })
    const task = ws.getTask(out.threadId)
    expect(isInAppChat(db, task.id)).toBe(true)
    expect(task).toMatchObject({ title: 'Trip planning', projectId: NO_PROJECT })
    expect(contextEntries(db, task.id).map(({ name }) => name)).toEqual(['api'])
    expect(instructionsView(db, task.id)).toMatchObject({ text: 'Answer in Indonesian.' })
    expect(sessionOf(task.id).settings.access).toBe('auto')
    // Its first message says where it is from, and it reports nowhere and stops with nobody.
    expect(startedWith!.at(-1)).toMatchObject({ kind: 'thread-message', taskId: from.id, title: 'Shop work' })
    expect(starterOf(task.id)).toBeNull()
    expect(projectLines).toEqual([{ id: 'chat', taskId: task.id, title: 'Trip planning' }])
  })

  it('starts only when the person asks, and a project an agent started starts none by itself', async () => {
    await project()
    await expect(make()).rejects.toThrow(/Only the person.*ask_user/)
    personTurn = { seq: 4, first: false }
    const { threadId } = await make()
    personTurn = { seq: 1, first: true }
    await expect(
      tools(sessionOf(threadId).id).call('project_start', { name: 'Another', message: 'And another one' }),
    ).rejects.toThrow(/Only the person/)
    expect(projectLines).toHaveLength(1)
  })

  it('hands over the threads the person chose, and none that is not this project’s', async () => {
    await project()
    const started = await tools('chat').call('thread_start', {
      threads: [{ prompt: 'Add the field', repository: 'api' }],
    })
    const moving = started.started[0].threadId as string
    personTurn = { seq: 4, first: false }
    const other = await ws.createTask({ projectId: api.id, title: 'Someone else’s', mode: 'current' })
    await expect(make({ threadIds: [other.id] })).rejects.toThrow(/does not report to this project/)
    const out = await make({ threadIds: [moving] })
    expect(out).toMatchObject({ movedThreads: 1 })
    expect(starterOf(moving)).toBe(out.threadId)
    expect(projectLines.at(-1)).toMatchObject({ moved: 1 })
  })

  it('takes nothing to another client unless the person says so, and leaves nothing behind when it fails', async () => {
    await project()
    personTurn = { seq: 4, first: false }
    const unused = () => {
      throw new Error('unused')
    }
    service.reach = () => ({
      own: null,
      usual: [],
      apart: (id) => (id === api.id ? { id: 'client', name: 'Client' } : null),
      named: unused,
      one: unused,
    })
    await expect(make({ repositories: ['api'] })).rejects.toThrow(/belongs to Client/)
    await expect(make({ repositories: ['api'], otherIdentity: true })).resolves.toHaveProperty('threadId')
    const before = ws.listTasks().length
    failStart = true
    await expect(make()).rejects.toThrow(/No login/)
    failStart = false
    expect(ws.listTasks()).toHaveLength(before)
    await expect(make({ repositories: ['nowhere'] })).rejects.toThrow(/No repository is named/)
  })
})
