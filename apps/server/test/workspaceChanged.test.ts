import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createDispatcher, type Services } from '../src/ipc'

// The workspace here is a stub whose tasks carry only the fields the test reads, so their full shape is not checked.
beforeAll(() => {
  vi.stubEnv('RAMU_RESULT_CHECKS', '0')
})
afterAll(() => {
  vi.unstubAllEnvs()
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('tells every client once when threads or projects change, and stays quiet for reads', async () => {
  const sent: string[] = []
  const payloads: unknown[] = []
  const dispatcher = createDispatcher(
    {
      userData: '/tmp/ramu-workspace-changed',
      send: (channel, payload) => {
        sent.push(channel)
        if (channel === 'workspace:changed') payloads.push(payload)
      },
      native: async () => null,
    },
    {
      agents: {
        helperSummaries: () => new Map(),
        get: () => ({ taskId: 'task-1' }),
        resumeQueue: () => {},
      },
      workspace: {
        getAppState: (_key: string, fallback: unknown) => fallback,
        setAppState: () => {},
        listTasks: () => [],
        writes: () => 0,
        renameTask: () => ({}),
        setPinned: () => ({}),
        setArchived: () => ({}),
        reorderProjects: () => {},
        setDone: () => ({}),
      },
    } as unknown as Services,
  )
  try {
    dispatcher.invoke('tasks.list', [])
    await vi.advanceTimersByTimeAsync(100)
    expect(sent).not.toContain('workspace:changed')

    dispatcher.invoke('tasks.rename', ['task-1', 'New title'])
    dispatcher.invoke('tasks.pin', ['task-1', true])
    await vi.advanceTimersByTimeAsync(100)
    expect(sent.filter((channel) => channel === 'workspace:changed')).toHaveLength(1)
    // Only threads' own fields changed, so clients re-read just the thread list.
    expect(payloads).toEqual([{ scope: 'threads' }])

    // A burst that also changed projects asks for everything.
    dispatcher.invoke('tasks.pin', ['task-1', false])
    dispatcher.invoke('projects.reorder', [[]])
    await vi.advanceTimersByTimeAsync(100)
    expect(payloads).toEqual([{ scope: 'threads' }, {}])

    // Sending a thread's queued messages changes only that thread's row.
    dispatcher.invoke('agent.resumeQueue', ['session-1'])
    await vi.advanceTimersByTimeAsync(100)
    expect(payloads).toEqual([{ scope: 'threads' }, {}, { scope: 'threads' }])
  } finally {
    dispatcher.close()
  }
})
