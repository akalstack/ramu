import { beforeEach, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSessionInfo } from '@ramu/shared/types'
import { registerNextMessageHandlers } from '../src/ipc/handlers/nextMessage'
import type { HandlerContext } from '../src/ipc/types'

let events: AgentEvent[], state: AgentSessionInfo['state'], preferences: Record<string, unknown>
let thread: Record<string, unknown>
let analyze: ReturnType<typeof vi.fn>
let ask: () => Promise<string[]>

const turn: AgentEvent[] = [
  { kind: 'user', text: 'Add a dark theme' },
  { kind: 'result', isError: false, text: 'Added it.', costUsd: null },
]

beforeEach(() => {
  events = [...turn]
  state = 'idle'
  preferences = { suggestNextMessage: true }
  thread = { provider: 'codex', model: 'm' }
  analyze = vi.fn(async () => ({
    message: '{"suggestions":["Run the tests","Commit this"]}',
    provider: 'codex',
    model: 'm',
  }))
  const methods = registerNextMessageHandlers({
    workspace: {
      getAppState: (key: string, fallback: unknown) => (key === 'app-preferences' ? preferences : fallback),
    },
    agents: {
      get: () => ({ id: 's', state, cwd: '/nowhere', settings: thread }),
      eventsOfKinds: (_id: string, kinds: string[]) => events.filter((event) => kinds.includes(event.kind)),
      getGoal: () => ({ objective: 'Ship the dark theme', status: 'active' }),
      analyze,
      catalog: async () => [
        {
          provider: 'claude-code',
          models: [
            { provider: 'claude-code', id: 'small', name: 'Small', efforts: ['low', 'medium', 'high'] },
            { provider: 'claude-code', id: 'opus', name: 'Opus', efforts: ['low', 'high'] },
            {
              provider: 'claude-code',
              id: 'claude-haiku-5-5',
              name: 'Haiku 5.5',
              efforts: ['low', 'medium'],
              releasedAt: '2026-11-01',
            },
          ],
        },
        { provider: 'codex', models: [{ provider: 'codex', id: 'm', name: 'M', efforts: ['low', 'high'] }] },
      ],
      asideContext: () => `${'x'.repeat(20_000)}USER: Add a dark theme\n\nASSISTANT: Added it.`,
    },
  } as unknown as HandlerContext)
  ask = () => methods['agent.nextMessages']!.run('s') as Promise<string[]>
})

it('asks once per turn, however many devices ask, with only the end of the conversation', async () => {
  const [desktop, phone] = await Promise.all([ask(), ask()])
  expect(desktop).toEqual(['Run the tests'])
  expect(phone).toEqual(desktop)
  expect(await ask()).toEqual(desktop)
  expect(analyze).toHaveBeenCalledTimes(1)
  const prompt = analyze.mock.calls[0]![0] as string
  expect(prompt).toContain('Ship the dark theme')
  expect(prompt).toContain('ASSISTANT: Added it.')
  expect(prompt.length).toBeLessThan(12_000)
  // The next turn gets its own.
  events = [...events, ...turn]
  await ask()
  expect(analyze).toHaveBeenCalledTimes(2)
})

it('spends nothing while the agent works, when the setting is off, or after a failed turn', async () => {
  state = 'running'
  expect(await ask()).toEqual([])
  state = 'idle'
  preferences = { suggestNextMessage: false }
  expect(await ask()).toEqual([])
  // Off until the person turns it on.
  preferences = {}
  expect(await ask()).toEqual([])
  preferences = { suggestNextMessage: true }
  events = [turn[0]!, { kind: 'result', isError: true, text: 'Failed', costUsd: null }]
  expect(await ask()).toEqual([])
  expect(analyze).not.toHaveBeenCalled()
})

it('runs on the maintenance model at its lightest effort', async () => {
  preferences = {
    suggestNextMessage: true,
    intelligence: { maintenanceModel: { provider: 'claude-code', model: 'small', effort: null } },
  }
  await ask()
  expect(analyze.mock.calls[0]![1]).toMatchObject({ provider: 'claude-code', model: 'small', effort: 'low' })
})

it('runs on a light model of the thread’s provider and login when no maintenance model is chosen', async () => {
  thread = { provider: 'claude-code', model: 'opus', effort: 'high', accountId: 'work' }
  await ask()
  expect(analyze.mock.calls[0]![1]).toMatchObject({
    provider: 'claude-code',
    model: 'claude-haiku-5-5',
    effort: 'low',
    accountId: 'work',
  })
})

it('keeps the thread’s model when the person chose Same as thread, or its provider has no light model', async () => {
  thread = { provider: 'claude-code', model: 'opus', effort: 'high' }
  preferences = { suggestNextMessage: true, intelligence: { maintenanceModel: { use: 'thread' } } }
  await ask()
  expect(analyze.mock.calls[0]![1]).toMatchObject({ provider: 'claude-code', model: 'opus', effort: 'low' })
  thread = { provider: 'codex', model: 'm', effort: 'high' }
  preferences = { suggestNextMessage: true }
  events = [...events, ...turn]
  await ask()
  expect(analyze.mock.calls[1]![1]).toMatchObject({ provider: 'codex', model: 'm', effort: 'low' })
})

it('shows nothing when the request fails or the person has already sent something', async () => {
  analyze.mockRejectedValueOnce(new Error('limit'))
  expect(await ask()).toEqual([])
  events = [...events, ...turn]
  analyze.mockImplementationOnce(async () => {
    events = [...events, { kind: 'user', text: 'Actually, undo that' }]
    state = 'running'
    return { message: '{"suggestions":["Run the tests"]}', provider: 'codex', model: 'm' }
  })
  expect(await ask()).toEqual([])
})
