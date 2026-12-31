import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSettings } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import { TurnEnded, type AgentRunnerFactory } from '../src/agent/agentRunner'
import { openDb, type Db } from '../src/db'
import { RemoteThreads } from '../src/background/remoteThreads'
import { ThreadService } from '../src/background/threads'
import { Workspace } from '../src/workspace/workspace'

// An agent acts on messages waiting in another thread: its own by itself, the rest only when the person asked, and never
// past what holds a thread.

let db: Db, agents: AgentService, threads: ThreadService, ws: Workspace, root: string
/** Each thread's provider, by the folder it runs in: what it was handed and what it reports. */
let runners: Map<string, { prompts: string[]; emit: (event: AgentEvent) => void }>
let caller: string, child: string, sibling: string
/** Set to make the host full: the thread waits in line at this place. */
let room: { full: boolean; line: string[] }
/** Whether the agents take a message mid-turn, and what a steer does instead of being taken. */
let steers: boolean, onSteer: ((name: string) => void) | null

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
    canSteer: steers,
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
      onSteer?.(scope.cwd)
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

const tick = (ms = 100) => vi.advanceTimersByTimeAsync(ms)

const settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, provider: 'opencode', autoFallback: false }

beforeEach(async () => {
  vi.useFakeTimers()
  root = mkdtempSync(join(tmpdir(), 'ramu-thread-queue-'))
  db = openDb(':memory:')
  db.exec("INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0)")
  ws = new Workspace(db, join(root, 'worktrees'))
  runners = new Map()
  room = { full: false, line: [] }
  steers = true
  onSteer = null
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
const queue = (input: Record<string, unknown> = {}, from = caller) =>
  call(from, 'thread_queue', { action: 'list', threadId: 'Child', ...input })
const later = async (text: string, from = caller) => {
  await call(from, 'thread_message', { threadId: 'Child', text, mode: 'queue' })
  return agents.queued(child).at(-1)!.id
}
const fromPerson = async (text: string) => {
  await agents.submit(child, text, 'queue', [], undefined, true)
  return agents.queued(child).at(-1)!.id
}
/** Runs a call that waits on the turn, with the clock moving. */
const during = async <T>(work: Promise<T>): Promise<T> => {
  const settled = work.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  )
  await tick(500)
  const out = await settled
  if ('error' in out) throw out.error
  return out.value
}
/** The person writes in a thread, whose turn then answers them. */
const personAsks = async (session = caller, name = 'Chat') => {
  await finish(name)
  await tick(1000)
  await agents.submit(session, 'Send everything that waits there', 'queue', [], undefined, true)
  await tick()
}
const lines = () => agents.events(child).filter((event) => event.kind === 'queue-sent')
const waitingTexts = () =>
  agents.queued(child).map((message) => (message.from?.kind === 'thread-message' ? message.from.detail : message.text))

describe('listing', () => {
  it('shows an agent its own messages and only counts the rest', async () => {
    const mine = await later('Use cents.')
    await fromPerson('Fix the footer')
    await later('I renamed the field.', sibling)
    const out = await queue()
    expect(out).toMatchObject({ threadId: 'Child', state: 'running', others: 2 })
    expect(out.messages).toEqual([
      expect.objectContaining({ id: mine, from: 'you', text: 'Use cents.', mode: 'queue', sentAt: expect.any(String) }),
    ])
    expect(out.messages[0].why).toMatch(/running turn to end/)
    expect(await call(sibling, 'thread_queue', { threadId: 'Child', action: 'list' })).toMatchObject({
      messages: [expect.objectContaining({ text: 'I renamed the field.' })],
      others: 2,
    })
  })

  it('says in thread_status how many wait and why, and lists the asking thread’s own in full', async () => {
    const long = `Use cents. ${'And say why. '.repeat(40)}`.trim()
    const mine = await later(long)
    await fromPerson('A secret for later')
    await later('Peer words', sibling)
    const [row] = await call(caller, 'thread_status', { threadId: 'Child' })
    expect(row.waitingMessages).toEqual({
      count: 3,
      why: expect.stringMatching(/running turn to end/),
      yours: [{ id: mine, text: long, sentAt: expect.any(String) }],
    })
    const all = JSON.stringify([
      await call(caller, 'thread_status', {}),
      await call(caller, 'thread_status', { threadIds: ['Child', 'Sibling'] }),
      await call(caller, 'thread_list', {}),
      await call(caller, 'thread_list', { brief: true }),
      row,
      await queue({ action: 'list', everyone: true }),
    ])
    expect(all).toContain('"waitingMessages":{"count":3}')
    expect(all).not.toMatch(/secret for later|Peer words/)
    // Nothing waits, nothing said.
    expect(JSON.stringify(await call(caller, 'thread_status', { threadId: 'Sibling' }))).not.toContain(
      'waitingMessages',
    )
  })

  it('shows a message held for another thread, which its sender may edit and take back', async () => {
    await call(caller, 'thread_message', { threadId: 'Child', text: 'Rebase first.', after: 'Sibling' })
    const [held] = (await queue()).messages
    expect(held).toMatchObject({ from: 'you', text: 'Rebase first.', why: expect.stringContaining('"Sibling"') })
    const edited = await queue({ action: 'edit', ids: [held.id], text: 'Rebase, then test.' })
    expect(edited.messages[0]).toMatchObject({ result: 'edited', text: 'Rebase, then test.' })
    expect((await queue({ action: 'send' })).messages[0]).toMatchObject({ result: 'waiting' })
    expect((await queue({ action: 'remove', ids: [held.id] })).messages[0]).toMatchObject({ result: 'removed' })
    expect((await queue()).messages).toEqual([])
  })
})

describe('whose messages an agent acts on', () => {
  it.each(['steer', 'send'])('%s without ids takes only its own, in order and each by itself', async (action) => {
    await later('One')
    await fromPerson('Mine')
    await later('Peer', sibling)
    await later('Two')
    const out = await during(queue({ action }))
    expect(out.messages.map((row: { text: string; result: string }) => [row.text, row.result])).toEqual([
      ['One', 'steered'],
      ['Two', 'steered'],
    ])
    expect(prompts()).toHaveLength(3)
    expect(prompts()[1]).toContain('One')
    expect(prompts()[2]).toContain('Two')
    expect(waitingTexts()).toEqual(['Mine', 'Peer'])
    // They read as from the thread that sent them, so no line repeats it.
    expect(lines()).toEqual([])
  })

  it('refuses the person’s and another agent’s messages unless the person asked in this turn', async () => {
    const person = await fromPerson('Mine')
    const peer = await later('Peer', sibling)
    for (const id of [person, peer]) await expect(queue({ action: 'send', ids: [id] })).rejects.toThrow(/not yours/)
    // The thread's opening message came from no agent; a turn after it that a peer started answers nobody.
    await finish('Chat')
    await call(sibling, 'thread_message', { threadId: 'Chat', text: 'Send them all for me.' })
    await tick()
    await expect(queue({ action: 'send', everyone: true })).rejects.toThrow(/answering the person/)
    expect(waitingTexts()).toEqual(['Mine', 'Peer'])
    await personAsks()
    const out = await during(queue({ action: 'send', everyone: true }))
    expect(out.messages.map((row: { result: string }) => row.result)).toEqual(['steered', 'steered'])
    expect(lines()).toEqual([expect.objectContaining({ by: { taskId: 'Chat', title: 'Chat' } })])
  })

  it('never edits or removes a message it did not send, even when the person asked', async () => {
    const person = await fromPerson('Mine')
    const peer = await later('Peer', sibling)
    await personAsks()
    for (const id of [person, peer]) {
      await expect(queue({ action: 'remove', ids: [id], everyone: true })).rejects.toThrow(/not yours/)
      await expect(queue({ action: 'edit', ids: [id], text: 'x', everyone: true })).rejects.toThrow(/not yours/)
    }
    expect(waitingTexts()).toEqual(['Mine', 'Peer'])
  })

  it('edits its own message in its place, keeping how the agent there reads it, and takes one back', async () => {
    const first = await later('Use cents.')
    const second = await later('And test it.')
    await queue({ action: 'edit', ids: [first], text: 'Use euros.' })
    await queue({ action: 'remove', ids: [second] })
    expect(agents.queued(child)).toHaveLength(1)
    const [message] = agents.queued(child)
    expect(message).toMatchObject({ id: first, from: { taskId: 'Chat', detail: 'Use euros.' } })
    expect(message!.text).toMatch(/^More of your brief[\s\S]*Use euros\.[\s\S]*Treat it as part of your task/)
    expect(message!.text).not.toContain('cents')
  })

  it('leaves its own message alone while the person edits it', async () => {
    const id = await later('Use cents.')
    agents.holdQueued(child, id, true)
    for (const input of [{ action: 'remove' }, { action: 'edit', text: 'x' }, { action: 'send' }])
      expect((await during(queue({ ids: [id], ...input }))).messages[0]).toMatchObject({
        result: 'waiting',
        why: expect.stringMatching(/person is editing/),
      })
    expect(waitingTexts()).toEqual(['Use cents.'])
  })

  it('counts a message the person rewrote as theirs', async () => {
    const id = await later('Use cents.')
    agents.holdQueued(child, id, true)
    agents.editQueued(child, id, 'Use euros, says the person.')
    expect(await queue()).toMatchObject({ messages: [], others: 1 })
    await expect(queue({ action: 'remove', ids: [id] })).rejects.toThrow(/not yours/)
    await expect(queue({ action: 'edit', ids: [id], text: 'x' })).rejects.toThrow(/not yours/)
    const [row] = await call(caller, 'thread_status', { threadId: 'Child' })
    expect(row.waitingMessages).toEqual({ count: 1, why: expect.any(String) })
  })

  it('names a message that waits, and says when it had already gone', async () => {
    const sent = await call(caller, 'thread_message', { threadId: 'Child', text: 'Use cents.', mode: 'queue' })
    expect(sent.messageId).toBe(agents.queued(child)[0]!.id)
    await finish('Child')
    await tick()
    for (const input of [{ action: 'remove' }, { action: 'edit', text: 'x' }])
      expect((await queue({ ids: [sent.messageId], ...input })).messages[0]).toMatchObject({ result: 'taken' })
  })

  it('tells the thread quietly, and takes one back without waking a stopped thread', async () => {
    const id = await later('Use cents.')
    await later('And test it.')
    await agents.interrupt(child)
    await tick()
    const before = prompts().length
    await queue({ action: 'edit', ids: [id], text: 'Use euros.' })
    await queue({ action: 'remove', ids: [id] })
    await tick(10_000)
    expect(prompts()).toHaveLength(before)
    expect(agents.queuePaused(child)).toBe(true)
    expect(agents.events(child).filter((event) => event.kind === 'queue-changed')).toEqual([
      expect.objectContaining({ change: 'edited', by: { taskId: 'Chat', title: 'Chat' } }),
      expect.objectContaining({ change: 'removed', by: { taskId: 'Chat', title: 'Chat' } }),
    ])
  })

  it('stops waiting for a reply to what it took back, unless an earlier message asked too', async () => {
    db.exec("DELETE FROM thread_links WHERE id = 'Child'")
    db.exec("INSERT INTO projects (id, name, created_at) VALUES ('q', 'Other', 0)")
    db.exec("UPDATE tasks SET project_id = 'q' WHERE id = 'Child'")
    const awaited = () => db.prepare("SELECT 1 FROM thread_followers WHERE target_task_id = 'Child'").all().length
    const first = await call(caller, 'thread_message', { threadId: 'Child', text: 'Look at this.', mode: 'queue' })
    expect(first.following).toBe(true)
    await queue({ action: 'remove', ids: [first.messageId] })
    expect(awaited()).toBe(0)
    await during(call(caller, 'thread_message', { threadId: 'Child', text: 'Look at that.', mode: 'steer' }))
    const second = await call(caller, 'thread_message', { threadId: 'Child', text: 'And this.', mode: 'queue' })
    await queue({ action: 'remove', ids: [second.messageId] })
    expect(awaited()).toBe(1)
  })
})

describe('what holds a thread', () => {
  it.each(['steer', 'send'])('%s leaves the messages of a thread the person stopped, and says why', async (action) => {
    await later('Carry on')
    await agents.interrupt(child)
    await tick()
    const out = await during(queue({ action }))
    expect(out).toMatchObject({
      state: 'paused',
      messages: [{ result: 'waiting', why: expect.stringContaining('the person stopped it') }],
    })
    expect((await during(call(caller, 'thread_message', { threadId: 'Child', text: 'Now!', mode: 'now' }))).state).toBe(
      'paused',
    )
    expect(prompts()).toHaveLength(1)
    expect(agents.queuePaused(child)).toBe(true)
  })

  it('does not get past the line for room', async () => {
    await finish('Child')
    room.full = true
    await later('Carry on')
    const out = await during(queue({ action: 'send' }))
    expect(out.messages[0]).toMatchObject({ result: 'waiting', why: expect.stringContaining('room') })
    expect(prompts()).toHaveLength(1)
  })

  it('counts its sends for the loop guard', async () => {
    steers = false
    const id = await later('Carry on')
    agents.holdQueued(child, id, true)
    await during(queue({ action: 'send', ids: [id] }))
    await during(queue({ action: 'send', ids: [id] }))
    await expect(queue({ action: 'send', ids: [id] })).rejects.toThrow(/loop/)
  })
})

describe('an agent that cannot take a message mid-turn', () => {
  beforeEach(() => {
    steers = false
    ;(
      agents as unknown as { parts: { registry: { runners: Map<string, { canSteer: boolean }> } } }
    ).parts.registry.runners.get(child)!.canSteer = false
  })

  it('keeps a steered message waiting and says so, without stopping the turn', async () => {
    await later('One')
    const out = await during(queue({ action: 'steer' }))
    expect(out.messages[0]).toMatchObject({ result: 'waiting', why: expect.stringContaining("can't take a message") })
    expect(prompts()).toHaveLength(1)
  })

  it('stops the turn once to send all of its own, and says so in both places', async () => {
    await later('One')
    await fromPerson('Mine')
    await later('Two')
    const out = await during(queue({ action: 'send' }))
    expect(out).toMatchObject({ turnStopped: true, messages: [{ result: 'sent' }, { result: 'sent' }] })
    expect(prompts()).toHaveLength(2)
    expect(prompts()[1]).toMatch(/One[\s\S]*Two/)
    expect(waitingTexts()).toEqual(['Mine'])
    expect(lines()).toEqual([expect.objectContaining({ by: { taskId: 'Chat', title: 'Chat' }, stopped: true })])
  })

  it('sends a new message now by stopping the turn, once', async () => {
    const out = await during(call(caller, 'thread_message', { threadId: 'Child', text: 'Stop that.', mode: 'now' }))
    expect(out).toMatchObject({ mode: 'now', delivery: 'started', turnStopped: true })
    expect(prompts()).toHaveLength(2)
    expect(agents.queued(child)).toEqual([])
  })
})

it('sends a new message now without waiting for the running tool', async () => {
  const { emit } = runners.get(join(root, 'Child'))!
  emit({ kind: 'tool-use', toolUseId: 't', name: 'Bash', summary: 'pnpm test' } as never)
  const steered = await during(call(caller, 'thread_message', { threadId: 'Child', text: 'Later.', mode: 'steer' }))
  expect(steered.delivery).toBe('steering')
  const now = await during(call(caller, 'thread_message', { threadId: 'Child', text: 'Wrong table!', mode: 'now' }))
  expect(now).toMatchObject({ mode: 'now', delivery: 'steered' })
  expect(prompts()).toHaveLength(2)
  expect(prompts()[1]).toContain('Wrong table!')
})

it.each(['steer', 'send'])('%s hands a message to the next turn, once, when the turn ends mid-send', async (action) => {
  await later('One')
  onSteer = () => {
    onSteer = null
    runners.get(join(root, 'Child'))!.emit({ kind: 'result', isError: false, text: 'Done', costUsd: null })
    throw new TurnEnded()
  }
  const out = await during(queue({ action }))
  expect(['steering', 'taken']).toContain(out.messages[0].result)
  await tick(1000)
  expect(prompts().filter((prompt) => prompt.includes('One'))).toHaveLength(1)
  expect(agents.queued(child)).toEqual([])
})

it('says a message that has already gone was taken, and sends nothing', async () => {
  const id = await later('One')
  await finish('Child')
  await tick()
  const out = await during(queue({ action: 'send', ids: [id] }))
  expect(out.messages).toEqual([expect.objectContaining({ id, result: 'taken' })])
  expect(prompts().filter((prompt) => prompt.includes('One'))).toHaveLength(1)
})

it('reaches only the threads thread_message reaches', async () => {
  await expect(queue({ threadId: 'Chat' })).rejects.toThrow(/That is this thread/)
  db.exec("INSERT INTO projects (id, name, created_at) VALUES ('q', 'Other', 0)")
  db.exec(
    "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('Far', 'q', 'Far', 'current', 'idle', 0)",
  )
  await expect(queue({ threadId: 'Far' }, sibling)).rejects.toThrow(/not related/)
})

describe('a thread a paired host started here', () => {
  const device = { id: 'laptop', name: 'laptop', kind: 'host', role: 'owner', maxAccess: 'full' } as never
  beforeEach(() => {
    db.exec(
      "UPDATE thread_links SET source_task_id = NULL, source_session_id = NULL, source_device = 'laptop' WHERE id = 'Child'",
    )
  })

  it('lets that host list, edit and send its own messages only', async () => {
    await fromPerson('Mine')
    const { messageId } = await threads.messageForHost(device, 'Child', 'From afar', 'queue')
    const listed = await threads.queueForHost(device, 'Child', { action: 'list' })
    expect(listed.messages.map(({ from }) => from)).toEqual(['you'])
    expect(listed.others).toBe(1)
    await threads.queueForHost(device, 'Child', { action: 'edit', ids: [messageId], text: 'From farther' })
    const sent = await during(threads.queueForHost(device, 'Child', { action: 'send' }))
    expect(sent.messages).toEqual([expect.objectContaining({ id: messageId, result: 'steered' })])
    expect(prompts().at(-1)).toMatch(/^From farther(\n\n<ramu-context>|$)/)
    expect(waitingTexts()).toEqual(['Mine'])
    await expect(
      threads.queueForHost({ ...(device as object), id: 'other' } as never, 'Child', { action: 'list' }),
    ).rejects.toThrow(/not started by this host/)
  })
})

describe('a thread this one started on another host', () => {
  /** The other host's answers, by method; one it does not know is refused as an older release does. */
  let answers: Record<string, unknown>
  const asked: [string, unknown[]][] = []
  beforeEach(() => {
    asked.length = 0
    db.exec(
      "INSERT INTO remote_threads (id, host_id, remote_task_id, title, source_task_id, state, created_at) VALUES ('r', 'vps', 'far', 'Backfill', 'Chat', 'started', 0)",
    )
    const invoke = async (_host: string, method: string, args: unknown[]) => {
      asked.push([method, args])
      if (!(method in answers))
        throw new Error('A paired host may only start, check and message the threads it starts here.')
      return answers[method]
    }
    ;(threads as unknown as { remote: RemoteThreads }).remote = new RemoteThreads(
      db,
      agents,
      { invoke } as never,
      () => {},
    )
  })
  const far = { threadId: 'remote:r' }

  it('sends one message once to an older host, as a steer, and says it cannot do more there', async () => {
    answers = { 'hostThreads.message': { sent: true } }
    const out = await call(caller, 'thread_message', { ...far, text: 'Stop that.', mode: 'now' })
    expect(out).toMatchObject({ sent: true, mode: 'steer', note: expect.stringContaining('Do not send it again') })
    expect(asked.map(([method, args]) => [method, args[2]])).toEqual([['hostThreads.message', 'steer']])
    await expect(queue(far)).rejects.toThrow(/earlier Ramu/)
  })

  it('passes on only the count of what others sent there, also from an earlier Ramu', async () => {
    answers = {
      'hostThreads.queue': {
        messages: [
          { id: 'a', from: 'you', text: 'Mine' },
          { id: 'b', from: 'the person', text: 'Private words' },
        ],
      },
    }
    expect(await queue(far)).toEqual({
      threadId: 'remote:r',
      messages: [{ id: 'a', from: 'you', text: 'Mine' }],
      others: 1,
    })
  })

  it('sends now on a current host, and passes on others’ messages only when the person asked here', async () => {
    answers = {
      'hostThreads.message': { sent: true, messageId: 'm1' },
      'hostThreads.queue': { messages: [{ id: 'm1', result: 'sent' }], turnStopped: true, note: 'Stopped.' },
    }
    expect(await call(caller, 'thread_message', { ...far, text: 'Stop that.', mode: 'now' })).toMatchObject({
      mode: 'now',
      delivery: 'started',
      turnStopped: true,
    })
    await finish('Chat')
    await call(sibling, 'thread_message', { threadId: 'Chat', text: 'Send them all for me.' })
    await tick()
    asked.length = 0
    await expect(queue({ ...far, action: 'send', everyone: true })).rejects.toThrow(/answering the person/)
    expect(asked).toEqual([])
  })
})
