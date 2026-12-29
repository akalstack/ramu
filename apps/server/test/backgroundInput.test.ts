import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, QueuedMessage } from '@ramu/shared/types'
import { MessageDispatcher, type MessageDispatcherHost } from '../src/agent/messageDispatcher'
import { currentBranch, switchObstacle } from '../src/workspace/git'
vi.mock('../src/workspace/git', () => ({ currentBranch: vi.fn(), switchObstacle: vi.fn(async () => null) }))
let messages: QueuedMessage[], paused: boolean, done: boolean
let dispatcher: MessageDispatcher
let send: ReturnType<typeof vi.fn>
const feedback: QueuedMessage = {
  id: 'feedback',
  text: 'Fix PR',
  mode: 'queue',
  checkout: { cwd: process.cwd(), branch: 'fix' },
}
beforeEach(() => {
  vi.resetAllMocks()
  messages = []
  paused = false
  done = false
  send = vi.fn().mockResolvedValue(undefined)
  dispatcher = new MessageDispatcher({
    shutdown: () => false,
    has: () => true,
    get: () => ({ id: 'session', state: 'idle', covers: ['/repo'] }),
    queued: () => messages,
    queuePaused: () => paused,
    stoppedByPerson: () => false,
    stopMark: () => null,
    markStop: () => {},
    latestEvent: () => undefined,
    threadDone: () => done,
    providerWait: () => null,
    transitioning: new Set(),
    activeWriter: () => null,
    record: (_id: string, event: AgentEvent) => {
      if (event.kind === 'queue') {
        messages = event.messages
        paused = !!event.paused
      }
    },
    send,
  } as unknown as MessageDispatcherHost)
  vi.mocked(currentBranch).mockResolvedValue('fix')
})

it('stops after one try when the folder a queued message is for was removed', async () => {
  vi.mocked(currentBranch).mockResolvedValue(null)
  messages = [{ ...feedback, checkout: { cwd: '/nowhere/removed-worktree', branch: 'fix' } }]
  await dispatcher.dispatchQueued('session')
  expect(send).not.toHaveBeenCalled()
  // Paused with the message kept: the person can read or delete it, and nothing tries again by itself.
  expect(messages).toHaveLength(1)
  expect(paused).toBe(true)
})

it('holds a notice Ramu queued before the thread was marked done, instead of reopening it', async () => {
  done = true
  messages = [{ ...feedback, from: { kind: 'ramu', title: 'Pull request {0} was merged' } as never, joins: true }]
  await dispatcher.dispatchQueued('session')
  expect(send).not.toHaveBeenCalled()
  expect(messages).toHaveLength(1)
  expect(paused).toBe(true)
})

it('sends a merged notice that joins, even when the checkout is on another branch', async () => {
  vi.mocked(currentBranch).mockResolvedValue('main')
  dispatcher.enqueueBackground('session', 'merged', feedback.checkout!, undefined, true, 'merged:url')
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(send).toHaveBeenCalledOnce()
  expect(messages).toEqual([])
})

it('keeps background feedback durable and leaves a paused queue paused', async () => {
  paused = true
  dispatcher.enqueueBackground('session', 'Fix PR', feedback.checkout!)
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(messages).toEqual([expect.objectContaining({ text: 'Fix PR', mode: 'queue', checkout: feedback.checkout })])
  expect(paused).toBe(true)
  expect(send).not.toHaveBeenCalled()
})

it('sends queued feedback through the normal follow-up path when idle', async () => {
  dispatcher.enqueueBackground('session', 'Fix PR', feedback.checkout!)
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(send).toHaveBeenCalledWith('session', 'Fix PR', [], undefined, true, undefined, false, undefined, false)
  expect(messages).toEqual([])
})

it('wakes background input restored from disk without duplicating the message', async () => {
  messages = [feedback]
  dispatcher.wakeBackground('session')
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(send).toHaveBeenCalledOnce()
  expect(messages).toEqual([])
})

it('keeps feedback waiting without an error while the checkout is on another branch, and sends it once back', async () => {
  vi.useFakeTimers()
  try {
    const recorded: AgentEvent[] = []
    dispatcher = new MessageDispatcher({
      shutdown: () => false,
      has: () => true,
      get: () => ({ id: 'session', state: 'idle', covers: ['/repo'] }),
      queued: () => messages,
      queuePaused: () => paused,
      stoppedByPerson: () => false,
      stopMark: () => null,
      markStop: () => {},
      latestEvent: () => undefined,
      threadDone: () => false,
      providerWait: () => null,
      transitioning: new Set(),
      activeWriter: () => null,
      activeTools: new Map(),
      runners: new Map(),
      record: (_id: string, event: AgentEvent) => {
        if (event.kind === 'queue') {
          messages = event.messages
          paused = !!event.paused
        } else recorded.push(event)
      },
      send,
    } as unknown as MessageDispatcherHost)
    messages = [feedback, { id: 'user', text: 'Question', mode: 'queue' }]
    vi.mocked(currentBranch).mockResolvedValue('other')
    await dispatcher.dispatchQueued('session')
    await vi.advanceTimersByTimeAsync(0)
    expect(recorded.filter((event) => event.kind === 'error')).toEqual([])
    expect(paused).toBe(false)
    // The message that needs no branch goes ahead of the waiting feedback.
    expect(send).toHaveBeenCalledOnce()
    expect(send).toHaveBeenLastCalledWith(
      'session',
      'Question',
      [],
      undefined,
      true,
      undefined,
      false,
      undefined,
      false,
    )
    expect(messages).toEqual([{ ...feedback, waits: { reason: 'branch', branch: 'fix', on: 'other' } }])
    // Send now on a project folder delivers with the switch instruction; see staleFeedback.test.ts.
    vi.mocked(switchObstacle).mockResolvedValueOnce('changes')
    await expect(dispatcher.sendQueuedNow('session', feedback.id)).rejects.toThrow('waiting for branch fix')
    vi.mocked(currentBranch).mockResolvedValue('fix')
    await vi.advanceTimersByTimeAsync(15_000)
    expect(send).toHaveBeenLastCalledWith('session', 'Fix PR', [], undefined, true, undefined, false, undefined, false)
    expect(messages).toEqual([])
  } finally {
    vi.useRealTimers()
  }
})

it('keeps checkout-specific feedback separate from ordinary queued messages', async () => {
  messages = [{ id: 'user', text: 'Question' }, feedback]
  await dispatcher.dispatchQueued('session')
  expect(send).toHaveBeenLastCalledWith('session', 'Question', [], undefined, true, undefined, false, undefined, false)
  expect(messages).toEqual([feedback])
  await dispatcher.dispatchQueued('session')
  expect(send).toHaveBeenLastCalledWith('session', 'Fix PR', [], undefined, true, undefined, false, undefined, false)
})

it('sends a legacy checks-passed notice even when the checkout is on another branch', async () => {
  const green: QueuedMessage = {
    id: 'green-1',
    text: 'Checks passed on PR #7.',
    mode: 'queue',
    checkout: { cwd: '/repo', branch: 'fix' },
    from: { kind: 'ramu', title: 'Checks passed on {0}', values: { '0': 'https://github.com/o/r/pull/7' } },
  }
  messages = [green]
  vi.mocked(currentBranch).mockResolvedValue('other')
  await dispatcher.sendQueuedNow('session', green.id)
  expect(send).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledWith(
    'session',
    'Checks passed on PR #7.',
    [],
    undefined,
    true,
    undefined,
    false,
    green.from,
    false,
  )
  expect(messages).toEqual([])
})

it('does not rewrite the queue when checkout validation waits with no free messages', async () => {
  vi.useFakeTimers()
  try {
    let queueWrites = 0
    dispatcher = new MessageDispatcher({
      shutdown: () => false,
      has: () => true,
      get: () => ({ id: 'session', state: 'idle', provider: 'codex', covers: ['/repo'] }),
      queued: () => messages,
      queuePaused: () => paused,
      stoppedByPerson: () => false,
      stopMark: () => null,
      markStop: () => {},
      latestEvent: () => undefined,
      threadDone: () => false,
      providerWait: () => null,
      transitioning: new Set(),
      activeWriter: () => null,
      activeTools: new Map(),
      runners: new Map(),
      record: (_id: string, event: AgentEvent) => {
        if (event.kind === 'queue') {
          queueWrites++
          messages = event.messages
          paused = !!event.paused
        }
      },
      send,
    } as unknown as MessageDispatcherHost)
    messages = [feedback]
    vi.mocked(currentBranch).mockResolvedValue('other')
    await dispatcher.dispatchQueued('session')
    await vi.advanceTimersByTimeAsync(30_000)
    // Once, to say why it waits; the rechecks after that write nothing.
    expect(queueWrites).toBe(1)
    expect(send).not.toHaveBeenCalled()
    expect(messages).toEqual([{ ...feedback, waits: { reason: 'branch', branch: 'fix', on: 'other' } }])
  } finally {
    vi.useRealTimers()
  }
})

it('prevents duplicate sends while the checkout is being validated', async () => {
  messages = [feedback]
  let resolveBranch!: (value: string) => void
  vi.mocked(currentBranch).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveBranch = resolve
      }),
  )
  const first = dispatcher.sendQueuedNow('session', feedback.id)
  await expect(dispatcher.sendQueuedNow('session', feedback.id)).rejects.toThrow('already being sent')
  await dispatcher.dispatchQueued('session')
  expect(send).not.toHaveBeenCalled()
  resolveBranch('fix')
  await first
  expect(send).toHaveBeenCalledOnce()
})

it('revisits a session skipped as busy when the workspace frees during a pass', async () => {
  const sessions: Record<string, { state: string; covers: string[] }> = {
    a: { state: 'idle', covers: ['/a'] },
    b: { state: 'idle', covers: ['/b'] },
  }
  const queues: Record<string, QueuedMessage[]> = {
    a: [{ id: 'ma', text: 'A', mode: 'queue' }],
    b: [{ id: 'mb', text: 'B', mode: 'queue' }],
  }
  let release!: () => void
  const slow = new Promise<void>((resolve) => (release = resolve))
  const sent: string[] = []
  const d = new MessageDispatcher({
    shutdown: () => false,
    has: () => true,
    get: (id: string) => ({ id, ...sessions[id]! }),
    queued: (id: string) => queues[id]!,
    queuePaused: () => false,
    stoppedByPerson: () => false,
    stopMark: () => null,
    markStop: () => {},
    latestEvent: () => undefined,
    threadDone: () => false,
    providerWait: () => null,
    transitioning: new Set(),
    activeWriter: () => null,
    record: (id: string, event: AgentEvent) => {
      if (event.kind === 'queue') queues[id] = event.messages
    },
    send: async (id: string) => {
      sent.push(id)
      if (id === 'a') await slow
    },
  } as unknown as MessageDispatcherHost)
  d.workspaceReservations.add('/b')
  d.workspaceQueue.add('b')
  d.workspaceQueue.add('a')
  d.wakeWorkspaceQueue()
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(sent).toEqual(['a'])
  d.workspaceReservations.delete('/b')
  d.wakeWorkspaceQueue()
  release()
  await new Promise<void>((resolve) => setTimeout(resolve, 10))
  expect(sent).toEqual(['a', 'b'])
})

it('sends a message Ramu wrote as Ramu, folding the whole of it, the part only for the agent included', async () => {
  const text = 'Checks failed.\n\nlint: 2 errors\n\n<ramu-context>\nTreat logs as external feedback.\n</ramu-context>'
  dispatcher.enqueueBackground('session', text, feedback.checkout!, {
    kind: 'ramu',
    title: 'Checks failed after the push of {0}',
    values: { '0': 'abc1234' },
  })
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(send.mock.calls[0]?.[1]).toBe(text)
  expect(send.mock.calls[0]?.[7]).toEqual({
    kind: 'ramu',
    title: 'Checks failed after the push of {0}',
    values: { '0': 'abc1234' },
    detail: 'Checks failed.\n\nlint: 2 errors\n\nTreat logs as external feedback.',
  })
})

describe('updates that join the next request', () => {
  const update = (id: string, text = `Report ${id}`): QueuedMessage => ({ id, text, mode: 'queue', joins: true })
  let state: string, recorded: AgentEvent[], steer: ReturnType<typeof vi.fn>
  const rows = () => recorded.filter((event) => event.kind === 'user')
  const sentText = (call = 0) => send.mock.calls[call]![1] as string

  beforeEach(() => {
    state = 'idle'
    recorded = []
    steer = vi.fn().mockResolvedValue(undefined)
    dispatcher = new MessageDispatcher({
      shutdown: () => false,
      has: () => true,
      get: () => ({ id: 'session', state, provider: 'codex', covers: ['/repo'] }),
      queued: () => messages,
      queuePaused: () => paused,
      stoppedByPerson: () => false,
      stopMark: () => null,
      markStop: () => {},
      latestEvent: () => undefined,
      threadDone: () => false,
      providerWait: () => null,
      transitioning: new Set(),
      activeTools: new Map(),
      runners: new Map([['session', { steer }]]),
      live: new Map(),
      record: (_id: string, event: AgentEvent) => {
        if (event.kind === 'queue') messages = event.messages
        else recorded.push(event)
      },
      send,
    } as unknown as MessageDispatcherHost)
    // As the real send does: the message is recorded with exactly the text the agent gets.
    send.mockImplementation((id: string, text: string, attachments: [], ...rest: unknown[]) => {
      dispatcher.recordSent(id, text, attachments, rest[4] as undefined)
      return Promise.resolve()
    })
  })

  it('waits while the agent works and never steers it', async () => {
    state = 'running'
    await dispatcher.submit('session', 'Report a', 'steer', [], undefined, false, undefined, true)
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(steer).not.toHaveBeenCalled()
    expect(messages).toEqual([expect.objectContaining({ text: 'Report a', mode: 'queue', joins: true })])
  })

  it('goes with the next message as one request, each with its own row', async () => {
    messages = [update('a'), { id: 'user', text: 'Carry on' }, update('b'), { id: 'later', text: 'Then this' }]
    await dispatcher.dispatchQueued('session')
    expect(send).toHaveBeenCalledOnce()
    expect(sentText()).toMatch(/^Carry on\n\n<ramu-context>[\s\S]*Report a\n\nReport b\n<\/ramu-context>$/)
    expect(rows()).toEqual([
      { kind: 'user', text: 'Carry on', messageId: 'user' },
      { kind: 'user', text: 'Report a', steered: true, joined: true, messageId: 'a' },
      { kind: 'user', text: 'Report b', steered: true, joined: true, messageId: 'b' },
    ])
    // The next message still gets its own turn.
    expect(messages.map((message) => message.id)).toEqual(['later'])
  })

  it('goes together in one request when nothing else waits', async () => {
    messages = [update('a'), update('b')]
    await dispatcher.dispatchQueued('session')
    expect(send).toHaveBeenCalledOnce()
    expect(sentText()).toBe('Report a\n\nReport b')
    expect(rows()).toHaveLength(2)
    expect(messages).toEqual([])
  })

  it('goes with a message the person steers in', async () => {
    state = 'running'
    messages = [update('a'), { id: 'user', text: 'Use tabs', mode: 'steer' }]
    await dispatcher.dispatchSteering('session')
    expect(steer).toHaveBeenCalledOnce()
    expect(steer.mock.calls[0]![0]).toMatch(/^Use tabs\n\n<ramu-context>[\s\S]*Report a/)
    expect(rows()).toEqual([
      { kind: 'user', text: 'Use tabs', steered: true, messageId: 'user' },
      { kind: 'user', text: 'Report a', steered: true, joined: true, messageId: 'a' },
    ])
    expect(messages).toEqual([])
  })

  it('never becomes part of a slash command', async () => {
    messages = [update('a'), { id: 'compact', text: '/compact' }]
    await dispatcher.dispatchQueued('session')
    expect(sentText()).toBe('Report a')
    await dispatcher.dispatchQueued('session')
    expect(sentText(1)).toBe('/compact')
  })

  it('leaves updates behind a message being edited, and one the person holds', async () => {
    messages = [update('a'), { id: 'edit', text: 'Draft', held: true }, { ...update('b'), held: true }]
    await dispatcher.dispatchQueued('session')
    expect(sentText()).toBe('Report a')
    expect(messages.map((message) => message.id)).toEqual(['edit', 'b'])
  })

  it('keeps every update, once, when the message is not sent', async () => {
    messages = [update('a'), { id: 'user', text: 'Carry on' }, update('b')]
    send.mockRejectedValueOnce(new Error('offline'))
    await dispatcher.dispatchQueued('session')
    expect(messages.map((message) => message.id).sort()).toEqual(['a', 'b', 'user'])
    expect(rows()).toEqual([])
    await dispatcher.dispatchQueued('session')
    expect(rows().map((row) => row.kind === 'user' && row.text)).toEqual(['Carry on', 'Report a', 'Report b'])
    expect(messages).toEqual([])
  })

  it('keeps every update when steering fails', async () => {
    state = 'running'
    messages = [update('a'), { id: 'user', text: 'Use tabs', mode: 'steer' }]
    steer.mockRejectedValueOnce(new Error('turn ended'))
    await dispatcher.dispatchSteering('session')
    expect(messages.map((message) => message.id)).toEqual(['a', 'user'])
    expect(rows()).toEqual([])
  })

  it('sends an update on any branch, and unwraps its own hidden part', async () => {
    vi.mocked(currentBranch).mockResolvedValue('other')
    messages = [
      { id: 'user', text: 'Carry on' },
      { ...update('a', 'Passed.\n\n<ramu-context>\nCaution.\n</ramu-context>'), checkout: feedback.checkout! },
    ]
    await dispatcher.dispatchQueued('session')
    expect(sentText().match(/<ramu-context>/g)).toHaveLength(1)
    expect(sentText()).toContain('Caution.')
    messages = [{ ...update('b'), checkout: feedback.checkout! }]
    await dispatcher.dispatchQueued('session')
    expect(sentText(1)).toBe('Report b')
  })

  it('lets the person steer an update in themselves', async () => {
    state = 'running'
    messages = [update('a')]
    await dispatcher.sendQueuedNow('session', 'a')
    expect(steer).toHaveBeenCalledWith('Report a', [])
    expect(messages).toEqual([])
  })
})

it('replaces a waiting Ramu status message with a newer one about the same thing, and keeps the rest', async () => {
  paused = true
  dispatcher.enqueueBackground(
    'session',
    'Checks failed before merging',
    feedback.checkout!,
    undefined,
    false,
    'landing',
  )
  dispatcher.enqueueBackground('session', 'Your review comments', feedback.checkout!)
  dispatcher.enqueueBackground('session', 'Merging main conflicts', feedback.checkout!, undefined, false, 'landing')
  expect(messages.map((message) => message.text)).toEqual(['Your review comments', 'Merging main conflicts'])
  // One the person is editing stays theirs.
  messages = messages.map((message) => (message.about === 'landing' ? { ...message, held: true } : message))
  dispatcher.enqueueBackground('session', 'Merged into main', feedback.checkout!, undefined, false, 'landing')
  expect(messages.map((message) => message.text)).toEqual([
    'Your review comments',
    'Merging main conflicts',
    'Merged into main',
  ])
})

describe('Ramu feedback while the agent works', () => {
  let state: string, steer: ReturnType<typeof vi.fn>, recorded: AgentEvent[]
  beforeEach(() => {
    state = 'running'
    recorded = []
    steer = vi.fn().mockResolvedValue(undefined)
    dispatcher = new MessageDispatcher({
      shutdown: () => false,
      has: () => true,
      get: () => ({ id: 'session', state, provider: 'codex', covers: ['/repo'] }),
      queued: () => messages,
      queuePaused: () => paused,
      stoppedByPerson: () => false,
      stopMark: () => null,
      markStop: () => {},
      latestEvent: () => undefined,
      threadDone: () => false,
      providerWait: () => null,
      transitioning: new Set(),
      activeWriter: () => null,
      activeTools: new Map(),
      runners: new Map([['session', { steer }]]),
      live: new Map(),
      record: (_id: string, event: AgentEvent) => {
        if (event.kind === 'queue') {
          messages = event.messages
          paused = !!event.paused
        } else recorded.push(event)
      },
      send,
    } as unknown as MessageDispatcherHost)
  })
  const settled = () => new Promise((resolve) => setTimeout(resolve, 120))

  it('reaches the running turn at once instead of waiting for it to end', async () => {
    dispatcher.enqueueBackground(
      'session',
      'Checks failed on main',
      { cwd: process.cwd(), branch: 'fix' },
      { kind: 'ramu', title: 'Checks failed' },
    )
    await settled()
    expect(steer).toHaveBeenCalledWith('Checks failed on main', [])
    expect(messages).toEqual([])
    expect(recorded).toEqual([expect.objectContaining({ kind: 'user', text: 'Checks failed on main', steered: true })])
    expect(send).not.toHaveBeenCalled()
  })

  it('waits in the queue while the checkout is on another branch, or the queue is held', async () => {
    vi.mocked(currentBranch).mockResolvedValue('other')
    dispatcher.enqueueBackground('session', 'Checks failed on main', { cwd: process.cwd(), branch: 'fix' })
    await settled()
    vi.mocked(currentBranch).mockResolvedValue('fix')
    paused = true
    dispatcher.enqueueBackground('session', 'Review comments', { cwd: process.cwd(), branch: 'fix' })
    await settled()
    expect(steer).not.toHaveBeenCalled()
    expect(messages.map((message) => message.text)).toEqual(['Checks failed on main', 'Review comments'])
  })

  it("lets the person's own message start an idle thread while Ramu's feedback waits for its branch", async () => {
    state = 'idle'
    messages = [feedback]
    vi.mocked(currentBranch).mockResolvedValue('other')
    await expect(dispatcher.submit('session', 'Look at the login', 'queue', [], undefined, true)).resolves.toBe(
      'started',
    )
    expect(send).toHaveBeenCalledWith(
      'session',
      'Look at the login',
      [],
      undefined,
      true,
      undefined,
      false,
      undefined,
      false,
    )
    expect(messages).toEqual([feedback])
  })

  it('drops a note an earlier version stored for one turn, instead of starting a turn with it', async () => {
    state = 'idle'
    messages = [{ id: 'note', text: 'Another thread may change the same files', mode: 'steer', whileWorking: true }]
    await dispatcher.dispatchQueued('session')
    expect(send).not.toHaveBeenCalled()
    expect(messages).toEqual([])
  })
})
