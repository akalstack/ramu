import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSessionInfo, type Task } from '@ramu/shared/types'
import { createDispatcher, type Services } from '../src/ipc'

// The workspace here is a stub whose tasks carry only the fields the test reads, so their full shape is not checked.
beforeAll(() => {
  vi.stubEnv('RAMU_RESULT_CHECKS', '0')
})
afterAll(() => {
  vi.unstubAllEnvs()
})

const session = (id: string, provider: AgentSessionInfo['settings']['provider'], createdAt: number) =>
  ({ id, state: 'idle', createdAt, settings: { ...DEFAULT_AGENT_SETTINGS, provider } }) as AgentSessionInfo

it('lists every agent that worked in a thread, from handoffs and helpers, with the leading one last', async () => {
  const dispatcher = createDispatcher({ userData: '/tmp/ramu-thread-providers', native: async () => null, send() {} }, {
    workspace: {
      getAppState: (_key: string, fallback: unknown) => fallback,
      listTasks: () => [{ id: 't' }, { id: 'quiet' }],
      writes: () => 0,
      threadBranches: async () => new Map([['t', 'ramu/fix-login']]),
    },
    agents: {
      helperSummaries: () => new Map(),
      goalOf: () => null,
      stoppedByPerson: () => false,
      queuePaused: (id: string) => id === 'main',
      pausedMessages: (id: string) => (id === 'main' ? { messages: 1, why: 'held' } : null),
      queued: () => [{ id: 'm', text: 'next', mode: 'queue' }],
      // A Cursor helper started first; the main session began on Claude and handed off to Codex.
      listByTask: () => new Map([['t', [session('helper', 'cursor', 2), session('main', 'codex', 3)]]]),
      providerUses: () =>
        new Map([
          [
            'main',
            [
              { provider: 'claude-code', at: 4 },
              { provider: 'codex', at: 9 },
            ],
          ],
        ]),
    },
  } as unknown as Services)
  try {
    const tasks = (await dispatcher.invoke('tasks.list', [])) as Task[]
    expect(tasks.find((task) => task.id === 't')?.providers).toEqual(['cursor', 'claude-code', 'codex'])
    expect(tasks.find((task) => task.id === 'quiet')?.providers).toEqual([])
    // A paused queue rides on the row, and a thread without one says so plainly.
    expect(tasks.map((task) => task.queueHeld)).toEqual([true, false])
    // The branch rides along in the same list, so rows need no call of their own.
    expect(tasks.map((task) => task.branch)).toEqual(['ramu/fix-login', null])
  } finally {
    dispatcher.close()
  }
})
