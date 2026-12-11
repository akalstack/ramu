import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, QueuedMessage } from '@ramu/shared/types'
import { MessageDispatcher, type MessageDispatcherHost } from '../src/agent/messageDispatcher'
import { TurnEnded } from '../src/agent/agentRunner'

vi.mock('../src/workspace/git', () => ({ currentBranch: vi.fn() }))

describe('what becomes of a message sent to a thread', () => {
  let state: string, paused: boolean, stopped: boolean, messages: QueuedMessage[], recorded: AgentEvent[]
  let steer: ReturnType<typeof vi.fn>, send: ReturnType<typeof vi.fn>
  let activeTools: Map<string, Set<string>>
  let dispatcher: MessageDispatcher

  beforeEach(() => {
    state = 'idle'
    paused = false
    stopped = false
    messages = []
    recorded = []
    activeTools = new Map()
    steer = vi.fn().mockResolvedValue(undefined)
    send = vi.fn().mockResolvedValue(undefined)
    dispatcher = new MessageDispatcher({
      shutdown: () => false,
      get: () => ({ id: 'session', state, provider: 'codex', covers: ['/repo'] }),
      queued: () => messages,
      queuePaused: () => paused,
      stoppedByPerson: () => stopped,
      threadDone: () => false,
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

  it('starts a new turn on an idle thread', async () => {
    expect(await dispatcher.submit('session', 'Use cents', 'steer')).toBe('started')
    expect(send).toHaveBeenCalledOnce()
    expect(steer).not.toHaveBeenCalled()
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
