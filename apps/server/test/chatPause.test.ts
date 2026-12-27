import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSettings, MessageOrigin } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { openDb, type Db } from '../src/db'
import { ThreadService } from '../src/background/threads'
import { ChatPause, type ChatPauseHost } from '../src/background/chatPause'
import { markInAppChat } from '../src/workspace/channelThreads'
import { exemptForAnswer, heldByPause } from '../src/workspace/chatPause'
import { Workspace } from '../src/workspace/workspace'

// Pause stops a chat and the threads it started, and holds whatever would start more work until Resume.

let db: Db, agents: AgentService, threads: ThreadService, ws: Workspace, pause: ChatPause, root: string
let runners: Map<string, { prompts: string[]; interrupted: number; emit: (event: AgentEvent) => void }>
let chat: string, child: string, other: string
let room: { full: boolean; line: string[] }
let invoke: ReturnType<typeof vi.fn<NonNullable<ChatPauseHost['invoke']>>>

/** A thread's own folder under this test's root. */
const workFolder = (name: string) => {
  mkdirSync(join(root, name), { recursive: true })
  return join(root, name)
}
const factory: AgentRunnerFactory = (scope, _settings, emit) => {
  const runner = runners.get(scope.cwd) ?? { prompts: [] as string[], interrupted: 0, emit }
  runner.emit = emit
  runners.set(scope.cwd, runner)
  return {
    start: async (prompt) => {
      runner.prompts.push(prompt)
      emit({ kind: 'init', providerSessionId: scope.cwd, model: 'fake', cwd: scope.cwd })
      emit({ kind: 'state', state: 'running' })
    },
    send: async (prompt) => {
      runner.prompts.push(prompt)
      emit({ kind: 'state', state: 'running' })
    },
    steer: async (prompt) => {
      runner.prompts.push(prompt)
    },
    interrupt: async () => {
      runner.interrupted++
      emit({ kind: 'result', isError: false, text: 'interrupted', costUsd: null })
    },
    stop: async () => {},
    replyPermission: () => {},
    replyQuestion: () => {},
  }
}

const admission = () =>
  ({
    enter: (taskId: string) => {
      if (!room.full) return true
      if (!room.line.includes(taskId)) room.line.push(taskId)
      return false
    },
    waiting: (taskId: string) => room.line.includes(taskId),
    waitOf: (taskId: string) =>
      room.line.includes(taskId) ? { position: room.line.indexOf(taskId) + 1, why: 'agents', since: 0 } : null,
    leave: () => {},
  }) as unknown as NonNullable<AgentService['admission']>

const boot = () => {
  agents = new AgentService(
    db,
    () => {},
    (() => {
      throw new Error('Unexpected AI call')
    }) as QueryFn,
    factory,
  )
  agents.preferences = () => structuredClone(DEFAULT_APP_PREFERENCES)
  agents.catalog = async () => []
  agents.admission = admission()
  threads = new ThreadService(
    db,
    ws,
    agents,
    async () => {
      throw new Error('Unexpected call')
    },
    () => {},
  )
  pause = new ChatPause(db, {
    agents,
    workspace: ws,
    leaveLine: () => {},
    resumeStarts: () => threads.resumeWaitingStarts(),
    invoke,
    hostName: () => 'Studio',
    changed: () => {},
  })
  threads.pause = pause
}

const by = { device: 'iPhone', button: 'menu' as const }
const tick = (ms = 100) => vi.advanceTimersByTimeAsync(ms)
const settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, provider: 'codex', autoFallback: false }
const prompts = (name: string) => runners.get(join(root, name))!.prompts
const session = (id: string) => agents.get(id)
const say = async (id: string, text: string) => {
  const outcome = await agents.submit(id, text, 'queue', undefined, undefined, true)
  await tick()
  return outcome
}
const finish = async (name: string) => {
  runners.get(join(root, name))!.emit({ kind: 'result', isError: false, text: 'Done', costUsd: null })
  await tick()
}

beforeEach(async () => {
  vi.useFakeTimers()
  root = mkdtempSync(join(tmpdir(), 'ramu-pause-'))
  db = openDb(':memory:')
  db.exec("INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0)")
  ws = new Workspace(db, join(root, 'worktrees'))
  runners = new Map()
  room = { full: false, line: [] }
  invoke = vi.fn(async () => ({ paused: true }))
  boot()
  const start = (name: string) => {
    db.prepare(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, 'p', ?, 'current', 'idle', 0)",
    ).run(name, name)
    return agents.start(name, { cwd: workFolder(name), covers: [], additionalDirs: [] }, `Work as ${name}`, settings).id
  }
  chat = start('Chat')
  markInAppChat(db, 'Chat', 'Chat')
  child = start('Child')
  other = start('Other')
  db.prepare(
    "INSERT INTO thread_links (id, group_id, source_task_id, source_session_id, target_task_id, target_session_id, depth, created_at) VALUES ('l', 'l', 'Chat', ?, 'Child', ?, 1, 0)",
  ).run(chat, child)
  await tick()
})

afterEach(async () => {
  await tick()
  agents.stopAll()
  db.close()
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

it('stops the chat and its threads, leaves others alone, and continues them on Resume', async () => {
  await pause.pauseChat('Chat', by)
  await tick()
  expect(runners.get(join(root, 'Chat'))!.interrupted).toBe(1)
  expect(runners.get(join(root, 'Child'))!.interrupted).toBe(1)
  expect(runners.get(join(root, 'Other'))!.interrupted).toBe(0)
  expect(session(other).state).toBe('running')
  expect(ws.findTask('Chat')!.paused).toBe(true)
  expect(ws.findTask('Child')!.paused).toBe(true)
  expect(ws.findTask('Other')!.paused).toBeUndefined()

  await pause.resume('Chat')
  await tick()
  expect(prompts('Child').at(-1)).toContain('has now resumed it')
  expect(prompts('Chat').at(-1)).toContain('has now resumed it')
  expect(prompts('Other')).toHaveLength(1)
  expect(ws.findTask('Chat')!.paused).toBe(false)
  expect(ws.findTask('Child')!.paused).toBeUndefined()
})

it('holds what would start more work, through a restart', async () => {
  await pause.pauseChat('Chat', by)
  await tick()
  await agents.submit(child, 'A message from the chat', 'queue', undefined, undefined, false, {
    kind: 'thread-message',
    taskId: 'Chat',
    title: 'Chat',
  })
  await tick()
  expect(prompts('Chat')).toHaveLength(1)
  expect(prompts('Child')).toHaveLength(1)

  agents.stopAll(true)
  boot()
  agents.markRestoredOnBoot()
  await agents.recoverOnBoot()
  await tick()
  expect(prompts('Chat')).toHaveLength(1)
  expect(prompts('Child')).toHaveLength(1)
  expect(pause.state('Chat').paused).toBe(true)

  await pause.resume('Chat')
  await tick()
  expect(prompts('Chat').at(-1)).toContain('has now resumed it')
  await finish('Child')
  expect(prompts('Child').at(-1)).toContain('A message from the chat')
})

it('runs a thread the person writes in, while the chat stays paused', async () => {
  await pause.pauseChat('Chat', by)
  await tick()
  expect(await say(child, 'Just this one')).toBe('started')
  expect(prompts('Child').at(-1)).toContain('Just this one')
  expect(heldByPause(db, 'Child')).toBeNull()
  expect(heldByPause(db, 'Chat')).toBe('Chat')
  // A second pause holds it again.
  await pause.resume('Chat')
  await finish('Child')
  await pause.pauseChat('Chat', by)
  expect(heldByPause(db, 'Child')).toBe('Chat')
})

it('waits for room on Resume rather than starting everything at once', async () => {
  await pause.pauseChat('Chat', by)
  await tick()
  room.full = true
  await pause.resume('Chat')
  await tick()
  expect(prompts('Child')).toHaveLength(1)
  expect(room.line).toContain('Child')
})

it('only pauses a chat', async () => {
  await expect(pause.pauseChat('Other', by)).rejects.toThrow(/Only a project/)
})

it('names the threads of a linked host that keep running, and resumes the ones it paused', async () => {
  const remote = (id: string, hostId: string, remoteTaskId: string) =>
    db
      .prepare(
        "INSERT INTO remote_threads (id, host_id, source_task_id, source_session_id, remote_task_id, title, state, created_at) VALUES (?, ?, 'Chat', ?, ?, ?, 'started', 0)",
      )
      .run(id, hostId, chat, remoteTaskId, id)
  remote('Built', 'new', 'far-1')
  remote('Tested', 'old', 'far-2')
  invoke.mockImplementation(async (hostId) => {
    if (hostId === 'old') throw new Error('Unknown method: hostThreads.pause')
    return { paused: true }
  })
  const state = await pause.pauseChat('Chat', by)
  expect(state.running).toEqual([{ title: 'Tested', host: 'Studio' }])
  invoke.mockClear()
  invoke.mockRejectedValueOnce(new Error('Offline'))
  await pause.resume('Chat')
  await pause.tick()
  expect(invoke.mock.calls).toEqual([
    ['new', 'hostThreads.resume', ['far-1']],
    ['new', 'hostThreads.resume', ['far-1']],
  ])
})

/** A report of a finished thread, as `ThreadService` hands it to the project. */
const report = () => {
  agents.submitGathered(chat, 'The child is done', { kind: 'ramu', title: 'Report' }, 'Child is done', 0)
  return tick()
}
/** Stores a message of the person's that an earlier version left waiting for Resume. */
const waiting = (text: string) =>
  (
    agents as unknown as { parts: { dispatcher: { updateQueue(id: string, queue: unknown[]): void } } }
  ).parts.dispatcher.updateQueue(chat, [...agents.queued(chat), { id: text, text, mode: 'queue' }])

it('answers the person in a paused project, held messages of theirs first, and keeps the rest paused', async () => {
  await pause.pauseChat('Chat', by)
  await tick()
  waiting('First, please')
  await report()
  expect(prompts('Chat')).toHaveLength(1)

  await say(chat, 'Second, please')
  expect(prompts('Chat')).toHaveLength(2)
  expect(prompts('Chat')[1]).toContain('First, please')
  expect(prompts('Chat')[1]).not.toContain('The child is done')
  // It still reads as paused while it answers.
  expect(ws.findTask('Chat')!.paused).toBe(true)
  await finish('Chat')
  expect(prompts('Chat')[2]).toContain('Second, please')
  await finish('Chat')
  expect(prompts('Chat')).toHaveLength(3)
  expect(prompts('Child')).toHaveLength(1)
  expect(agents.queued(chat).map((message) => message.text)).toEqual(['The child is done'])

  await pause.resume('Chat')
  await tick()
  await finish('Chat')
  expect(prompts('Chat').slice(3).join()).toContain('The child is done')
  expect(prompts('Child').at(-1)).toContain('has now resumed it')
  // Paused again, only a new message of theirs is answered.
  await pause.pauseChat('Chat', by)
  await tick()
  const before = prompts('Chat').length
  waiting('Left from before')
  await agents.releaseHeld(chat)
  await tick()
  expect(prompts('Chat')).toHaveLength(before)
})

it('answers the owner’s message from a chat app, and no routine’s', async () => {
  await pause.pauseChat('Chat', by)
  await tick()
  const send = (text: string, from: MessageOrigin) => agents.submit(chat, text, 'queue', [], undefined, true, from)
  await send('Nightly look', { kind: 'ramu', title: 'Routine', routine: { id: 'r', name: 'Nightly' } })
  await tick()
  expect(prompts('Chat')).toHaveLength(1)
  await send('From Telegram', {
    kind: 'channel-message',
    channel: 'Telegram',
    sender: 'Me',
    detail: 'From Telegram',
    owner: true,
  })
  await tick()
  expect(prompts('Chat').at(-1)).toContain('From Telegram')
  await finish('Chat')
  expect(prompts('Chat')).toHaveLength(2)
})

it('goes on answering after a restart, while the threads stay paused', async () => {
  await pause.pauseChat('Chat', by)
  await tick()
  await say(chat, 'Look at this')
  await say(chat, 'And this')
  agents.stopAll(true)
  boot()
  agents.markRestoredOnBoot()
  await agents.recoverOnBoot()
  await tick()
  await finish('Chat')
  expect(prompts('Chat').join()).toContain('And this')
  expect(prompts('Child')).toHaveLength(1)
  expect(pause.state('Chat').paused).toBe(true)
})

it('runs what the answer starts or writes to, and nothing the project did before', async () => {
  await pause.pauseChat('Chat', by)
  await tick()
  const link = (source: string, target: string) =>
    db
      .prepare(
        "INSERT INTO thread_links (id, group_id, source_task_id, target_task_id, depth, created_at) VALUES (?, 'g', ?, ?, 1, 0)",
      )
      .run(target, source, target)
  link('Chat', 'Early')
  exemptForAnswer(db, 'Chat', 'Early', true)
  expect(heldByPause(db, 'Early')).toBe('Chat')

  await say(chat, 'Start one more')
  link('Chat', 'New')
  exemptForAnswer(db, 'Chat', 'New', true)
  expect(heldByPause(db, 'New')).toBeNull()
  // So does what that thread starts, but it wakes no other thread by writing to it.
  link('New', 'Its own')
  exemptForAnswer(db, 'New', 'Its own', true)
  expect(heldByPause(db, 'Its own')).toBeNull()
  exemptForAnswer(db, 'New', 'Child')
  expect(heldByPause(db, 'Child')).toBe('Chat')
  exemptForAnswer(db, 'Chat', 'Child')
  expect(heldByPause(db, 'Child')).toBeNull()
  expect(heldByPause(db, 'Chat')).toBe('Chat')
})

it('keeps who paused a project and when, and lets only a person pause one', async () => {
  const at = Date.now()
  expect(await pause.pauseChat('Chat', by)).toMatchObject({ paused: true, at, by })
  // Pressed again elsewhere, the first press stands.
  expect((await pause.pauseChat('Chat', { device: 'MacBook' })).by).toEqual(by)
  await pause.resume('Chat')
  await expect(pause.pause('Chat')).rejects.toThrow(/Only a person/)
  expect(pause.state('Chat')).toEqual({ paused: false, running: [] })

  // The one way in is the call the buttons make: no tool, thread, limit or restart reaches it.
  const src = join(__dirname, '../src')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts'))
  const using = (pattern: RegExp) => files.filter((file) => pattern.test(readFileSync(join(src, file), 'utf8')))
  expect(using(/\.pauseChat\(/)).toEqual([join('ipc', 'handlers', 'channels.ts')])
  expect(using(/['"`]chats\.pause(From)?['"`]/)).toEqual([join('ipc', 'handlers', 'channels.ts')])
})
