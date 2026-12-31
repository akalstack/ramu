import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, MessageOrigin, QueuedMessage } from '@ramu/shared/types'
import { MessageDispatcher, type MessageDispatcherHost } from '../src/agent/messageDispatcher'
import { RESUME_PROMPT } from '@ramu/shared/chat/visibleMessage'
import { TurnEnded } from '../src/agent/agentRunner'

vi.mock('../src/workspace/git', () => ({ currentBranch: vi.fn() }))

describe('what becomes of a message sent to a thread', () => {
  let state: string,
    exists: boolean,
    paused: boolean,
    stopped: boolean,
    messages: QueuedMessage[],
    recorded: AgentEvent[]
  let steer: ReturnType<typeof vi.fn>, send: ReturnType<typeof vi.fn>
  let room: boolean, wake: (() => void) | undefined
  let activeTools: Map<string, Set<string>>
  let dispatcher: MessageDispatcher

  beforeEach(() => {
    state = 'idle'
    paused = false
    stopped = false
    messages = []
    recorded = []
    room = true
    exists = true
    wake = undefined
    activeTools = new Map()
    steer = vi.fn().mockResolvedValue(undefined)
    send = vi.fn().mockResolvedValue(undefined)
    dispatcher = new MessageDispatcher({
      shutdown: () => false,
      has: () => exists,
      get: () => {
        if (!exists) throw new Error('Unknown agent session session')
        return { id: 'session', state, provider: 'codex', covers: ['/repo'] }
      },
      queued: () => messages,
      queuePaused: () => paused,
      stoppedByPerson: () => stopped,
      stopMark: () => null,
      markStop: () => {},
      latestEvent: () => undefined,
      threadDone: () => false,
      isRecoveryPending: () => false,
      admitStart: (_taskId: string, next: () => void) => {
        wake = next
        return room
      },
      providerWait: () => null,
      transitioning: new Set(),
      activeTools,
      runners: new Map([['session', { steer }]]),
      live: new Map(),
      record: (_id: string, event: AgentEvent) => {
        if (event.kind === 'queue') messages = event.messages
        else recorded.push(event)
      },
      send,
    } as unknown as MessageDispatcherHost)
  })

  it('lets a wake go by that comes after its thread was deleted', async () => {
    room = false
    const from = { kind: 'thread-message' as const, taskId: 'peer', title: 'Peer' }
    await dispatcher.submit('session', 'Do this too', 'queue', [], undefined, false, from)
    exists = false
    await expect(dispatcher.dispatchQueued('session', true)).resolves.toBeUndefined()
    expect(send).not.toHaveBeenCalled()
  })

  describe('what the agent hears of the requests behind its message', () => {
    /** The note as the starter and a steer read it; sending is what `told` says. */
    const next = (text = 'Do this') => {
      const waiting = dispatcher.waitingNote('session', text)
      waiting?.told()
      return waiting?.note ?? null
    }
    const waits = (...ids: string[]) =>
      (messages = ids.map((id) => ({ id, text: `Secret words ${id}`, mode: 'queue' })))

    it('says nothing to one request alone', () => {
      expect(next()).toBeNull()
      expect(next()).toBeNull()
    })

    it('counts three requests down to none, and never says what they are', () => {
      waits('b', 'c')
      const first = next()
      expect(first).toContain('after this one: 2.')
      expect(first).not.toContain('Secret')
      waits('c')
      expect(next()).toContain('after this one: 1.')
      waits()
      expect(next()).toContain('No more requests are waiting')
      expect(next()).toBeNull()
    })

    it('counts only what goes by itself', () => {
      waits('b', 'c')
      paused = true
      expect(next()).toBeNull()
      paused = false
      messages[0]!.held = true
      expect(next()).toBeNull()
      messages = [
        { id: 'report', text: 'Done', joins: true },
        { id: 'branch', text: 'Fix it', waits: { reason: 'branch' } as never },
        { id: 'c', text: 'More' },
      ]
      expect(next()).toContain('after this one: 1.')
      expect(next('/compact')).toBeNull()
    })

    it('goes along with a steered message, which reads the same in the transcript', async () => {
      state = 'running'
      waits('b')
      await dispatcher.submit('session', 'Use cents', 'steer')
      await vi.waitFor(() => expect(steer).toHaveBeenCalledOnce())
      expect(steer.mock.calls[0]![0]).toMatch(/^Use cents\n\n<ramu-context>[\s\S]*after this one: 1\./)
      await vi.waitFor(() => expect(recorded).toContainEqual(expect.objectContaining({ text: 'Use cents' })))
    })

    it('says checks are due in the running turn once the person takes the last one back', async () => {
      waits('b', 'c')
      next()
      state = 'running'
      dispatcher.removeQueued('session', 'b')
      expect(steer).not.toHaveBeenCalled()
      dispatcher.removeQueued('session', 'c')
      expect(steer).toHaveBeenCalledOnce()
      expect(steer.mock.calls[0]![0]).toContain('due now')
      expect(recorded).toEqual([])
      await Promise.resolve()
      expect(next()).toBeNull()
    })

    it('says it with the next message when the turn had ended, or the queue was paused', async () => {
      waits('b')
      next()
      steer.mockRejectedValueOnce(new TurnEnded())
      state = 'running'
      dispatcher.removeQueued('session', 'b')
      await Promise.resolve()
      state = 'idle'
      expect(next()).toContain('due now')
      waits('c')
      next()
      paused = true
      expect(next()).toContain('due now')
    })
  })

  it('starts a new turn on an idle thread', async () => {
    expect(await dispatcher.submit('session', 'Use cents', 'steer')).toBe('started')
    expect(send).toHaveBeenCalledOnce()
    expect(steer).not.toHaveBeenCalled()
  })

  it('takes Continue pressed several times as one request, and never leaves the person’s words behind it', async () => {
    const again = `${RESUME_PROMPT}\n\n<ramu-context>\nRamu memories that may apply.\n</ramu-context>`
    state = 'stopped'
    let started!: () => void
    send.mockImplementation(() => new Promise<void>((resolve) => (started = resolve)))
    const first = dispatcher.submit('session', again, 'steer', [], undefined, true)
    // The thread is still starting, and then works.
    expect(await dispatcher.submit('session', again, 'steer', [], undefined, true)).toBe('started')
    state = 'running'
    started()
    expect(await first).toBe('started')
    for (let press = 0; press < 3; press++) await dispatcher.submit('session', again, 'steer', [], undefined, true)
    expect(send).toHaveBeenCalledOnce()
    expect(steer).not.toHaveBeenCalled()
    expect(messages).toEqual([])
    await dispatcher.submit('session', 'continue', 'queue', [], undefined, true)
    expect(messages.map((message) => message.text)).toEqual(['continue'])
  })

  it('holds another agent’s message to a resting thread until there is room', async () => {
    const from = { kind: 'thread-message' as const, taskId: 'peer', title: 'Peer' }
    room = false
    expect(await dispatcher.submit('session', 'Do this too', 'queue', [], undefined, false, from)).toBe('queued')
    expect(send).not.toHaveBeenCalled()
    expect(paused).toBe(false)
    room = true
    wake!()
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
    expect(messages).toEqual([])
  })

  it('takes a waiting message along when the person writes, and never holds a thread’s own reports', async () => {
    const from = { kind: 'thread-message' as const, taskId: 'peer', title: 'Peer' }
    room = false
    await dispatcher.submit('session', 'Do this too', 'queue', [], undefined, false, from)
    await dispatcher.submit('session', 'Carry on', 'queue', [], undefined, true)
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
    expect(send.mock.calls[0]![1]).toBe('Do this too')
    expect(messages.map((message) => message.text)).toEqual(['Carry on'])
    await new Promise((resolve) => setImmediate(resolve))
    messages = []
    send.mockClear()
    const report = { kind: 'thread-report' as const, taskId: 'a', title: 'A', outcome: 'needs-input' as const }
    expect(await dispatcher.submit('session', 'A waits for you', 'queue', [], undefined, false, report)).toBe('started')
  })

  it('keeps another thread’s message waiting on a thread the person stopped or paused, and starts no turn', async () => {
    const from = { kind: 'thread-message' as const, taskId: 'peer', title: 'Peer' }
    stopped = true
    expect(await dispatcher.submit('session', 'FYI from a peer', 'steer', [], undefined, false, from)).toBe('queued')
    stopped = false
    paused = true
    expect(await dispatcher.submit('session', 'Another', 'queue', [], undefined, false, from)).toBe('queued')
    expect(send).not.toHaveBeenCalled()
    expect(messages.map((message) => message.text)).toEqual(['FYI from a peer', 'Another'])
    // The person's own message still starts a turn there.
    paused = false
    stopped = true
    messages = []
    expect(await dispatcher.submit('session', 'Carry on', 'queue', [], undefined, true)).toBe('started')
  })

  it('holds what Ramu noticed by itself for a stopped thread, and still sends what was asked of it', async () => {
    stopped = true
    const noticed = { kind: 'ramu' as const, title: 'Failing checks on {0}', values: { '0': 'url' } }
    expect(await dispatcher.submit('session', 'Checks failed', 'queue', [], undefined, false, noticed)).toBe('queued')
    dispatcher.enqueueBackground('session', 'Review comments', { cwd: '/repo', branch: 'work' }, noticed)
    expect(send).not.toHaveBeenCalled()
    expect(messages.map((message) => message.text)).toEqual(['Checks failed', 'Review comments'])
    messages = []
    const asked = { kind: 'ramu' as const, title: 'Ramu is delivering this thread', asked: true as const }
    expect(await dispatcher.submit('session', 'Deliver it now', 'queue', [], undefined, false, asked)).toBe('started')
  })

  it('does nothing when a chat is deleted while its gathered report waits', () => {
    vi.useFakeTimers()
    const host = (dispatcher as unknown as { host: MessageDispatcherHost }).host
    messages = [{ id: 'report', text: 'Done', brief: 'Done' } as unknown as QueuedMessage]
    dispatcher.gather('session', 1_000)
    // Deleting a chat takes its queue with it, and reading the session throws from then on.
    messages = []
    host.get = () => {
      throw new Error('Unknown agent session session')
    }
    const dispatched = vi.spyOn(dispatcher, 'dispatchQueued')
    vi.advanceTimersByTime(1_000)
    expect(dispatched).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('gathers finished reports for an idle thread and wakes it once with all of them', async () => {
    vi.useFakeTimers()
    try {
      const report = (taskId: string) => ({
        kind: 'thread-report' as const,
        taskId,
        title: taskId,
        outcome: 'completed' as const,
      })
      dispatcher.submitGathered('session', 'Report A in full', report('a'), '"A" (threadId a): finished', 75_000)
      await vi.advanceTimersByTimeAsync(40_000)
      dispatcher.submitGathered('session', 'Report B in full', report('b'), '"B" (threadId b): finished', 75_000)
      expect(send).not.toHaveBeenCalled()
      // The first report's wait is the one that counts: the second does not start it over.
      await vi.advanceTimersByTimeAsync(35_000)
      expect(send).toHaveBeenCalledOnce()
      const sent = send.mock.calls[0]![1] as string
      expect(sent).toContain('2 threads you started or follow have finished')
      expect(sent).toContain('- "A" (threadId a): finished\n- "B" (threadId b): finished')
      expect(sent).not.toContain('in full')
      expect(messages).toEqual([])
      // The person reads one card for the batch: the first report's origin carries the other.
      dispatcher.recordSent('session', sent, [], send.mock.calls[0]![7] as MessageOrigin)
      expect(recorded.filter((event) => event.kind === 'user')).toEqual([
        expect.objectContaining({
          text: expect.stringContaining('2 threads you started or follow have finished'),
          from: expect.objectContaining({ taskId: 'a', also: [expect.objectContaining({ taskId: 'b' })] }),
        }),
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('sends a lone gathered report in full, and takes gathered reports along with one that needs the person', async () => {
    vi.useFakeTimers()
    try {
      const done = { kind: 'thread-report' as const, taskId: 'a', title: 'A', outcome: 'completed' as const }
      dispatcher.submitGathered('session', 'Report A in full', done, '"A" (threadId a): finished', 75_000)
      const asks = { kind: 'thread-report' as const, taskId: 'b', title: 'B', outcome: 'needs-input' as const }
      await dispatcher.submit('session', 'B waits for the person', 'queue', [], undefined, false, asks, true)
      await vi.advanceTimersByTimeAsync(0)
      expect(send).toHaveBeenCalledOnce()
      const sent = send.mock.calls[0]![1] as string
      expect(sent).toContain('Report A in full')
      expect(sent).toContain('B waits for the person')
    } finally {
      vi.useRealTimers()
    }
  })

  it('sends the person’s message at once while reports are being gathered, and pauses nothing', async () => {
    vi.useFakeTimers()
    try {
      const done = { kind: 'thread-report' as const, taskId: 'a', title: 'A', outcome: 'completed' as const }
      dispatcher.submitGathered('session', 'Report A in full', done, '"A" (threadId a): finished', 75_000)
      expect(paused).toBe(false)
      await dispatcher.submit('session', 'What is next?', 'queue', [], undefined, true)
      await vi.advanceTimersByTimeAsync(0)
      expect(send).toHaveBeenCalledOnce()
      expect(send.mock.calls[0]![1]).toContain('What is next?')
      expect(paused).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a gathered report in the paused queue of a stopped thread', () => {
    stopped = true
    const done = { kind: 'thread-report' as const, taskId: 'a', title: 'A', outcome: 'completed' as const }
    expect(dispatcher.submitGathered('session', 'Report A', done, 'A: finished', 0)).toBe('queued')
    expect(send).not.toHaveBeenCalled()
    expect(messages.map((message) => message.text)).toEqual(['Report A'])
  })

  it('lets another thread’s message start a turn on a thread that simply finished', async () => {
    const from = { kind: 'thread-message' as const, taskId: 'peer', title: 'Peer' }
    expect(await dispatcher.submit('session', 'New work', 'queue', [], undefined, false, from)).toBe('started')
  })

  it('steers into the running turn, or queues behind it, as asked', async () => {
    state = 'running'
    expect(await dispatcher.submit('session', 'Stop, use cents', 'steer')).toBe('steered')
    expect(steer).toHaveBeenCalledWith('Stop, use cents', [])
    expect(recorded).toEqual([expect.objectContaining({ kind: 'user', text: 'Stop, use cents', steered: true })])
    expect(await dispatcher.submit('session', 'FYI: the API moved', 'queue')).toBe('queued')
    expect(messages).toEqual([expect.objectContaining({ text: 'FYI: the API moved', mode: 'queue' })])
  })

  it('says a steer waits for the tool call running now', async () => {
    state = 'running'
    activeTools.set('session', new Set(['bash-1']))
    expect(await dispatcher.submit('session', 'Change of direction', 'steer')).toBe('steering')
    expect(steer).not.toHaveBeenCalled()
    expect(messages).toEqual([expect.objectContaining({ text: 'Change of direction', mode: 'steer' })])
  })

  it('starts the next turn with a steer that finds the turn ended, once and without an error', async () => {
    state = 'running'
    steer.mockRejectedValueOnce(new TurnEnded())
    expect(await dispatcher.submit('session', 'Work in the main checkout', 'steer')).toBe('steering')
    expect(recorded.filter((event) => event.kind === 'error')).toEqual([])
    expect(messages).toEqual([expect.objectContaining({ text: 'Work in the main checkout' })])
    // The turn's end sends what is waiting as the next turn.
    state = 'idle'
    await dispatcher.dispatchQueued('session')
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0]![1]).toBe('Work in the main checkout')
    expect(messages).toEqual([])
    await dispatcher.dispatchQueued('session')
    expect(send).toHaveBeenCalledOnce()
  })

  it('still shows a steer that failed for another reason', async () => {
    state = 'running'
    steer.mockRejectedValueOnce(new Error('connection reset'))
    expect(await dispatcher.submit('session', 'Hold on', 'steer')).toBe('steering')
    expect(recorded).toEqual([expect.objectContaining({ kind: 'error', message: expect.stringContaining('reset') })])
  })
})
