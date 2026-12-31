import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import type { AgentSessionInfo, MessageOrigin } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'
import {
  COMMAND_EXCUSE_MS,
  QUIET_AFTER_MS,
  QUIET_TOOL_AFTER_MS,
  QuietThreads,
  type QuietWaits,
} from '../src/background/quietThreads'
import { openDb, type Db } from '../src/db'

const MINUTE = 60_000
const START = 1_000_000_000

let db: Db
let clock: number
let quiet: QuietThreads
let state: Map<string, unknown>
let sessions: Map<string, AgentSessionInfo>
let sent: { id: string; text: string; from: MessageOrigin }[]
let wait: { retryAt: number; updatedAt: number; cause?: 'network' } | null
let autoResume: boolean
let ownLimit: 'waits' | 'full' | null
let questions: number
let waits: { held: boolean; heavy: boolean; commands: BackgroundTerminalInfo[] }
let seq: number

const record = (event: Record<string, unknown>, sessionId = 'child') =>
  db
    .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
    .run(sessionId, ++seq, JSON.stringify({ at: clock, ...event }))

/** Scans every half minute, as the host's timer does, for `minutes`. */
const pass = async (minutes: number) => {
  for (let step = 0; step < minutes * 2; step++) {
    clock += MINUTE / 2
    await quiet.scan()
  }
}

beforeEach(async () => {
  db = openDb(':memory:')
  db.exec('PRAGMA foreign_keys = OFF')
  clock = START
  seq = 0
  state = new Map()
  sent = []
  wait = null
  autoResume = true
  ownLimit = null
  questions = 0
  waits = { held: false, heavy: false, commands: [] }
  const session = (id: string, taskId: string) => ({ id, taskId, state: 'running', parentId: null }) as AgentSessionInfo
  sessions = new Map([
    ['child', session('child', 'c')],
    ['parent', session('parent', 'p')],
  ])
  const insert = db.prepare(
    "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, 'x', ?, 'current', 'active', 0)",
  )
  insert.run('p', 'Parent')
  insert.run('c', 'Fix the build')
  db.prepare(
    "INSERT INTO thread_links (id, group_id, source_task_id, source_session_id, target_task_id, target_session_id, depth, created_at) VALUES ('l', 'g', 'p', 'parent', 'c', 'child', 1, 0)",
  ).run()
  const agents = {
    list: (taskId: string) => [...sessions.values()].filter((entry) => entry.taskId === taskId),
    get: (id: string) => sessions.get(id)!,
    providerWait: (id: string) => (id === 'child' ? wait : ownLimit === 'waits' ? { retryAt: clock } : null),
    startLimit: () => (ownLimit === 'full' ? { until: null } : null),
    autoResumeOf: () => autoResume,
    nextRoute: async () => ({ state: 'stays', noFallback: 'signed-out' }),
    isRecoveryPending: () => false,
    hasBlockingQuestions: () => false,
    openQuestions: () => Array.from({ length: questions }),
    submit: vi.fn(async (id: string, text: string, ...rest: unknown[]) => {
      sent.push({ id, text, from: rest[4] as MessageOrigin })
      return 'started'
    }),
  } as unknown as AgentService
  quiet = new QuietThreads(
    db,
    {
      getTask: (id: string) => ({ title: id === 'c' ? 'Fix the build' : 'Parent', status: 'active' }),
      getAppState: (key: string, fallback: unknown) => state.get(key) ?? fallback,
      setAppState: (key: string, value: unknown) => void state.set(key, value),
    } as never,
    agents,
    () => clock,
  )
  quiet.waits = {
    held: () => waits.held,
    runningHeavy: () => waits.heavy,
    commands: () => waits.commands,
  } satisfies QuietWaits
  record({ kind: 'user', text: 'Fix the build' })
  await quiet.scan()
})

const minutes = QUIET_AFTER_MS / MINUTE

describe('a started thread that goes silent', () => {
  it('tells the thread that started it once, with what it last did', async () => {
    record({ kind: 'tool-use', toolUseId: 't', name: 'Bash', summary: 'pnpm test' })
    record({ kind: 'tool-result', toolUseId: 't' })
    await pass(minutes - 1)
    expect(sent).toEqual([])
    await pass(1)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ id: 'parent', from: { kind: 'ramu', title: '{0} has gone quiet' } })
    expect(sent[0]!.text).toContain('"Fix the build" (threadId c)')
    expect(sent[0]!.text).toContain('for 20 minutes')
    expect(sent[0]!.text).toMatch(/Last step: .*pnpm test/)
    await pass(200)
    expect(sent).toHaveLength(1)
  })

  it('warns again only for a new stall after it got going', async () => {
    await pass(minutes)
    record({ kind: 'text', text: 'Back.' })
    await pass(minutes)
    expect(sent).toHaveLength(1)
    await pass(60)
    expect(sent).toHaveLength(2)
  })

  it('is not hidden by a message waiting in its queue', async () => {
    await pass(minutes - 5)
    record({ kind: 'queue', messages: [] })
    await pass(5)
    expect(sent).toHaveLength(1)
  })

  it('gives an open tool call longer', async () => {
    record({ kind: 'tool-use', toolUseId: 't', name: 'Bash', summary: 'sleep 9999' })
    await pass(QUIET_TOOL_AFTER_MS / MINUTE - 1)
    expect(sent).toEqual([])
    await pass(1)
    expect(sent).toHaveLength(1)
  })

  it('does not count the time the host slept', async () => {
    clock += 5 * 60 * MINUTE
    await quiet.scan()
    await pass(minutes - 1)
    expect(sent).toEqual([])
  })

  it('says nothing of a thread between turns, or one started without reporting back', async () => {
    sessions.get('child')!.state = 'idle'
    await pass(100)
    sessions.get('child')!.state = 'running'
    db.exec('UPDATE thread_links SET source_session_id = NULL')
    await pass(100)
    expect(sent).toEqual([])
  })

  it('does not wake a starting thread the person stopped', async () => {
    sessions.get('parent')!.state = 'stopped'
    await pass(100)
    expect(sent).toEqual([])
  })
})

describe('silence with a good reason', () => {
  const command = (extra: Partial<BackgroundTerminalInfo> = {}) =>
    ({ state: 'running', startedAt: clock, ...extra }) as BackgroundTerminalInfo

  it.each([
    ['a question for the person', () => (questions = 1)],
    ['its turn on the host', () => (waits.held = true)],
  ])('waits as long as it takes for %s', async (_, arrange) => {
    arrange()
    await pass(COMMAND_EXCUSE_MS / MINUTE + 60)
    expect(sent).toEqual([])
  })

  it.each([
    ['a heavy command', () => (waits.heavy = true)],
    ['a command launched this turn', () => (waits.commands = [command()])],
    ['a command it waits on', () => (waits.commands = [command({ startedAt: 0, agentWaiting: true })])],
  ])('waits for %s, though not for ever', async (_, arrange) => {
    arrange()
    await pass(COMMAND_EXCUSE_MS / MINUTE - 1)
    expect(sent).toEqual([])
    await pass(minutes + 2)
    expect(sent).toHaveLength(1)
  })

  it('does not count a server left from an earlier turn', async () => {
    waits.commands = [command({ startedAt: 0 })]
    await pass(minutes)
    expect(sent).toHaveLength(1)
  })

  it('gives the whole threshold again once the wait is over', async () => {
    waits.held = true
    await pass(100)
    waits.held = false
    await pass(minutes - 1)
    expect(sent).toEqual([])
    await pass(1)
    expect(sent).toHaveLength(1)
  })
})

describe('a started thread at a usage limit', () => {
  const hold = (inMinutes: number) => {
    wait = { retryAt: clock + inMinutes * MINUTE, updatedAt: clock }
    record({ kind: 'provider-wait', ...wait })
  }

  it('tells the starting thread once, however often the limit is met again', async () => {
    sessions.get('child')!.state = 'idle'
    hold(180)
    await pass(1)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.from).toMatchObject({ title: '{0} is waiting at a usage limit' })
    expect(sent[0]!.text).toContain('usage-limited')
    // The reason the person's screen gives, so the agent does not make up one of its own.
    expect(sent[0]!.text).toContain('The fallback login is signed out.')
    record({ kind: 'text', text: 'Usage limit reached.' })
    hold(180)
    await pass(120)
    expect(sent).toHaveLength(1)
  })

  it.each(['waits', 'full'] as const)(
    'holds the word back while the starting thread is at its own limit (%s), and tells it after',
    async (own) => {
      sessions.get('child')!.state = 'idle'
      ownLimit = own
      hold(180)
      await pass(60)
      expect(sent).toEqual([])
      ownLimit = null
      await pass(1)
      expect(sent).toHaveLength(1)
    },
  )

  it('drops it when the thread went on before the starting thread could read it', async () => {
    sessions.get('child')!.state = 'idle'
    ownLimit = 'waits'
    hold(180)
    await pass(60)
    wait = null
    record({ kind: 'provider-wait', retryAt: null, updatedAt: clock })
    ownLimit = null
    await pass(5)
    expect(sent).toEqual([])
  })

  it('leaves a short wait alone until it has lasted', async () => {
    hold(5)
    await pass(9)
    expect(sent).toEqual([])
    await pass(1)
    expect(sent).toHaveLength(1)
  })

  it('leaves a dropped connection alone, and a thread that already reported it stopped', async () => {
    wait = { retryAt: clock + 500 * MINUTE, updatedAt: clock, cause: 'network' }
    await pass(100)
    hold(500)
    autoResume = false
    await pass(100)
    expect(sent).toEqual([])
  })
})
