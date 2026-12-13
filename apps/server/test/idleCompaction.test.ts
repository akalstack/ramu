import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSessionInfo, ChatGoal, ContextUsage, QueuedMessage } from '@ramu/shared/types'
import { IdleCompaction } from '../src/agent/idleCompaction'

type Host = ConstructorParameters<typeof IdleCompaction>[0]

const MINUTE = 60_000
const HOUR = 60 * MINUTE

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000_000)
})
afterEach(() => vi.useRealTimers())

function fixture(patch: Partial<Host> = {}, session: Partial<AgentSessionInfo> = {}) {
  let context: ContextUsage | null = null
  const submit = vi.fn(async () => 'started' as const)
  const host: Host = {
    get: () =>
      ({
        id: 's',
        taskId: 't',
        provider: 'claude-code',
        state: 'idle',
        covers: ['/repo'],
        ...session,
      }) as AgentSessionInfo,
    eventsOfKinds: () => [],
    hasNativeWork: () => false,
    isRecoveryPending: () => false,
    latestEvent: (() => ({ kind: 'user', text: 'Fix the build' })) as unknown as Host['latestEvent'],
    queued: () => [],
    requestEvents: () => [],
    threadDone: () => false,
    continuing: () => [],
    getGoal: () => null,
    providerWait: () => null,
    submit,
    workspaceBusy: () => false,
    context: () => context,
    heldCommands: () => false,
    shutdown: () => false,
    ...patch,
  }
  const idle = new IdleCompaction(host)
  const read = (value: Partial<ContextUsage> = {}) => {
    context = { used: 250_000, max: 1_000_000, percent: 25, at: Date.now(), lastRequestAt: Date.now(), ...value }
    idle.contextRead('s', context)
  }
  return { submit, read }
}

it('sends /compact as Ramu two minutes before the prompt cache expires', async () => {
  const { submit, read } = fixture()
  read({ cacheTtlMs: HOUR })
  await vi.advanceTimersByTimeAsync(HOUR - 2 * MINUTE - 1)
  expect(submit).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(submit).toHaveBeenCalledOnce()
  expect(submit).toHaveBeenCalledWith(
    's',
    '/compact',
    'queue',
    [],
    undefined,
    false,
    expect.objectContaining({ kind: 'ramu' }),
  )
})

it('does not compact a thread whose next turn starts a fresh session', async () => {
  const compacted: AgentEvent = { kind: 'compaction', state: 'completed' }
  const { submit, read } = fixture({ eventsOfKinds: () => Array.from({ length: 4 }, () => compacted) })
  read({ cacheTtlMs: 5 * MINUTE })
  await vi.advanceTimersByTimeAsync(HOUR)
  expect(submit).not.toHaveBeenCalled()
})

it('times a 5-minute cache from the last request, and a newer reading replaces the wait', async () => {
  const { submit, read } = fixture()
  read({ cacheTtlMs: 5 * MINUTE })
  await vi.advanceTimersByTimeAsync(2 * MINUTE)
  read({ cacheTtlMs: 5 * MINUTE })
  await vi.advanceTimersByTimeAsync(2 * MINUTE)
  expect(submit).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(MINUTE)
  expect(submit).toHaveBeenCalledOnce()
})

it('leaves small contexts, unknown cache lifetimes and other providers alone', async () => {
  const small = fixture()
  small.read({ used: 199_999, cacheTtlMs: 5 * MINUTE })
  const unknown = fixture()
  unknown.read({})
  const codex = fixture({}, { provider: 'codex' })
  codex.read({ cacheTtlMs: 5 * MINUTE })
  await vi.advanceTimersByTimeAsync(2 * HOUR)
  for (const { submit } of [small, unknown, codex]) expect(submit).not.toHaveBeenCalled()
})

const goal = (status: ChatGoal['status'], extra: Partial<ChatGoal> = {}) => ({ status, ...extra }) as ChatGoal
const pendingQuestion = [{ kind: 'question', requestId: 'q' }] as unknown as AgentEvent[]
const answeredQuestion = [
  ...pendingQuestion,
  { kind: 'request-resolved', requestId: 'q', outcome: 'answered' },
] as unknown as AgentEvent[]

it.each<[string, Partial<Host>, Partial<AgentSessionInfo>?]>([
  [
    'the last event was a compaction',
    { latestEvent: (() => ({ kind: 'compaction', state: 'completed' })) as unknown as Host['latestEvent'] },
  ],
  [
    'the last message was /compact',
    { latestEvent: (() => ({ kind: 'user', text: ' /Compact ' })) as unknown as Host['latestEvent'] },
  ],
  ['a turn is running', {}, { state: 'running' }],
  ['the agent waits for an answer', {}, { state: 'needs-input' }],
  ['a sub-agent session', {}, { parentId: 'p' }],
  ['a question is unanswered', { requestEvents: () => pendingQuestion }],
  ['a background command or sub-agent runs', { hasNativeWork: () => true }],
  ["Ramu's commands it waits on still run", { heldCommands: () => true }],
  ['a message is queued', { queued: () => [{ id: 'm', text: 'next' } as QueuedMessage] }],
  ['a goal continues by itself', { getGoal: () => goal('active') }],
  [
    'a stalled goal waits for new input',
    { getGoal: () => goal('active', { stall: { idle: true } } as Partial<ChatGoal>) },
  ],
  ['a blocked goal would resume', { getGoal: () => goal('blocked') }],
  ['a goal continuation is about to start', { continuing: () => ['s'] }],
  ['the provider is at its limit', { providerWait: (() => ({})) as unknown as Host['providerWait'] }],
  ['the thread is done', { threadDone: () => true }],
  ['the checkout is being rewritten', { workspaceBusy: () => true }],
  ['the host is shutting down', { shutdown: () => true }],
])('skips when %s', async (_, patch, session) => {
  const { submit, read } = fixture(patch, session)
  read({ cacheTtlMs: 5 * MINUTE })
  await vi.advanceTimersByTimeAsync(HOUR)
  expect(submit).not.toHaveBeenCalled()
})

it('compacts once a question is answered and with a paused goal', async () => {
  const { submit, read } = fixture({ requestEvents: () => answeredQuestion, getGoal: () => goal('paused') })
  read({ cacheTtlMs: 5 * MINUTE })
  await vi.advanceTimersByTimeAsync(3 * MINUTE)
  expect(submit).toHaveBeenCalledOnce()
})

it('does nothing once the cache has already expired', async () => {
  const { submit, read } = fixture()
  read({ cacheTtlMs: 5 * MINUTE, lastRequestAt: -10 * MINUTE })
  await vi.advanceTimersByTimeAsync(HOUR)
  expect(submit).not.toHaveBeenCalled()
})
