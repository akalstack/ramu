import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSettings } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { openDb, type Db } from '../src/db'
import { ThreadService } from '../src/background/threads'
import { Workspace } from '../src/workspace/workspace'

// A Stop by the person holds a thread's messages. Whatever reports the thread says so, and only the thread that
// started it resumes them, when the person asks.

let db: Db, agents: AgentService, threads: ThreadService, ws: Workspace, root: string
/** Each thread's provider, by the folder it runs in: what it was handed and what it reports. */
let runners: Map<string, { prompts: string[]; emit: (event: AgentEvent) => void }>
let caller: string, child: string, sibling: string
/** The task id of each session. */
const task = (session: string) => agents.get(session).taskId
/** Set to make the host full: the thread waits in line at this place. */
let room: { full: boolean; line: string[] }

/** A thread's own folder under this test's root. */
const workFolder = (name: string) => {
  mkdirSync(join(root, name), { recursive: true })
  return join(root, name)
}
const factory: AgentRunnerFactory = (scope, _settings, emit) => {
  const runner = runners.get(scope.cwd) ?? { prompts: [] as string[], emit }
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
  threads.admission = admission() as unknown as NonNullable<ThreadService['admission']>
}

/** The host goes down and comes back on the same database. */
const restart = async () => {
  agents.stopAll(true)
  boot()
  agents.markRestoredOnBoot()
  await agents.recoverOnBoot()
  await tick()
}

const tick = (ms = 100) => vi.advanceTimersByTimeAsync(ms)

const settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, provider: 'codex', autoFallback: false }

beforeEach(async () => {
  vi.useFakeTimers()
  root = mkdtempSync(join(tmpdir(), 'ramu-paused-queue-'))
  db = openDb(':memory:')
  db.exec("INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0)")
  ws = new Workspace(db, join(root, 'worktrees'))
  runners = new Map()
  room = { full: false, line: [] }
  boot()
  const start = (name: string) => {
    db.prepare(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, 'p', ?, 'current', 'idle', 0)",
    ).run(name, name)
    return agents.start(name, { cwd: workFolder(name), covers: [], additionalDirs: [] }, `Work as ${name}`, settings).id
  }
  caller = start('Chat')
  child = start('Child')
  sibling = start('Sibling')
  for (const name of ['Child', 'Sibling'])
    db.prepare(
      'INSERT INTO thread_links (id, group_id, source_task_id, source_session_id, target_task_id, target_session_id, depth, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 0)',
    ).run(name, name, 'Chat', caller, name, name === 'Child' ? child : sibling)
  await tick()
})

afterEach(async () => {
  await tick()
  agents.stopAll()
  db.close()
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

const call = async (session: string, name: string, input: Record<string, unknown>) => {
  const registered: Record<string, (input: unknown, extra: unknown) => Promise<any>> = {}
  threads.register(
    { registerTool: (tool: string, _def: unknown, handler: never) => (registered[tool] = handler) } as never,
    session,
  )
  const out = await registered[name]!(input, { signal: new AbortController().signal })
  if (out.isError) throw new Error(out.content[0]!.text)
  return JSON.parse(out.content[0]!.text)
}

const finish = async (name: string) => {
  runners.get(join(root, name))!.emit({ kind: 'result', isError: false, text: 'Done', costUsd: null })
  await tick()
}
const prompts = () => runners.get(join(root, 'Child'))!.prompts
const message = (text: string, from = caller) => call(from, 'thread_message', { threadId: task(child), text })
const resume = async (from = caller) =>
  (await call(from, 'thread_update', { messages: 'resume', threadId: 'Child' })).results[0]
/** The person writes in the chat, after whatever happened before. */
const asks = async (text = 'Start them all again') => {
  await finish('Chat')
  await tick(1000)
  await agents.submit(caller, text, 'queue', [], undefined, true)
  await tick()
}
/** The person presses Stop on the child while it works. */
const stop = async (how: 'interrupt' | 'close' = 'interrupt') => {
  await (how === 'interrupt' ? agents.interrupt(child) : agents.stopAndWait(child))
  await tick()
}
const status = async () => (await call(caller, 'thread_status', { threadId: 'Child' }))[0]

describe.each(['interrupt', 'close'] as const)('a thread the person stopped (%s)', (how) => {
  beforeEach(() => stop(how))

  it('tells the sender its messages are paused, and why', async () => {
    const sent = await message('Carry on')
    expect(sent).toMatchObject({ state: 'paused', paused: { messages: 1, why: 'stopped' } })
    expect(sent.note).toMatch(/paused because the person stopped/i)
    expect(sent.note).not.toMatch(/current turn to end|waits for room/i)
    expect(prompts()).toHaveLength(1)
  })

  it('reads as paused in thread_status and thread_list, never as running', async () => {
    await message('Carry on')
    expect(await status()).toMatchObject({ state: 'paused', paused: { messages: 1, why: 'stopped' } })
    const listed = await call(caller, 'thread_list', {})
    expect(listed.threads.find((row: { threadId: string }) => row.threadId === 'Child')).toMatchObject({
      state: 'paused',
      paused: { why: 'stopped' },
    })
  })

  it('stays held through a restart, further messages and reports', async () => {
    await restart()
    await message('Carry on')
    await restart()
    await message('And this')
    agents.enqueueBackground(child, 'Checks failed', { cwd: join(root, 'Child'), branch: 'x' }, {
      kind: 'ramu',
    } as never)
    await tick(60_000)
    expect(prompts()).toHaveLength(1)
    expect(await status()).toMatchObject({ state: 'paused', paused: { messages: 3, why: 'stopped' } })
  })

  it('is resumed by the thread that started it, when the person asks, and says who did', async () => {
    await message('Carry on')
    await asks()
    expect(await resume()).toMatchObject({ threadId: 'Child', resumed: true })
    await tick()
    expect(prompts().at(-1)).toContain('Carry on')
    expect(agents.events(child)).toContainEqual(
      expect.objectContaining({ kind: 'queue-resumed', by: { taskId: 'Chat', title: 'Chat' } }),
    )
    // The person can stop it again.
    await stop(how)
    await message('More')
    expect(await status()).toMatchObject({ state: 'paused' })
  })

  it('resumes when the message came after the person asked', async () => {
    await asks()
    await message('Carry on')
    expect(await resume()).toMatchObject({ resumed: true })
    await tick()
    expect(prompts().at(-1)).toContain('Carry on')
  })

  it('is not resumed without the person asking after the Stop', async () => {
    await message('Carry on')
    expect((await resume()).error).toMatch(/person stopped/i)
    await finish('Chat')
    agents.submitGathered(caller, 'A report', { kind: 'thread-report' } as never, 'A report', 0)
    await tick()
    expect((await resume()).error).toMatch(/person stopped/i)
    expect(prompts()).toHaveLength(1)
  })

  it('is not resumed by a thread that did not start it', async () => {
    await message('Carry on')
    await asks()
    await agents.submit(sibling, 'Resume the child', 'queue', [], undefined, true)
    expect((await resume(sibling)).error).toMatch(/Only the thread that started/)
    expect((await resume(child)).error).toMatch(/Only the thread that started/)
    expect(prompts()).toHaveLength(1)
  })

  it('takes a place in line when the host has no room, and says which', async () => {
    await message('Carry on')
    await asks()
    room = { full: true, line: ['Other'] }
    const out = await resume()
    expect(out).toMatchObject({ resumed: true, position: 2 })
    expect(out.note).toContain('2nd in line')
    // Neither another message nor a restart takes the resume back.
    await message('And this')
    expect(agents.queuePaused(child)).toBe(false)
    expect(prompts()).toHaveLength(1)
    room.full = false
    await restart()
    expect(prompts().at(-1)).toContain('Carry on')
  })

  it('says its messages are still paused when a goal resume does not reach them', async () => {
    await message('Carry on')
    await asks()
    const out = await call(caller, 'thread_update', { goal: 'resume', threadId: 'Child' })
    expect(out.results[0]).toMatchObject({ resumed: false, paused: { why: 'stopped' } })
  })
})

it('reads what waits again for a list only when the thread moved on', async () => {
  const listed = () => agents.pausedMessages(child, agents.listByTask('Child').get('Child')![0]!.cursor)
  expect(listed()).toBeNull()
  await stop()
  await message('Carry on')
  expect(listed()).toMatchObject({ messages: 1, why: 'stopped' })
  const read = vi.spyOn(agents['parts'].store, 'latestEvent')
  expect(listed()).toMatchObject({ messages: 1 })
  expect(read.mock.calls.filter(([, kind]) => kind === 'queue')).toEqual([])
  await message('And this')
  expect(listed()).toMatchObject({ messages: 2 })
})

it('leaves the database alone when the host closes during a look at a waiting branch', async () => {
  await stop()
  agents.enqueueBackground(child, 'Checks failed', { cwd: join(root, 'Child'), branch: 'x' }, { kind: 'ramu' } as never)
  await tick()
  // The next look starts, and the host goes down before it ends.
  vi.advanceTimersByTime(15_000)
  agents.stopAll()
  db.close()
  await tick()
  db = openDb(':memory:')
  boot()
})
