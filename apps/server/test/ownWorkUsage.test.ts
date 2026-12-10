import type { Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { costSummary } from '@ramu/shared/usageCost'
import { DEFAULT_AGENT_SETTINGS, type ProviderCatalog } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { costReport, recordOwnWork, storedCostRows } from '../src/agent/costReport'
import { openDb, type Db } from '../src/db'

const catalog: ProviderCatalog[] = [
  {
    provider: 'claude-code',
    models: [
      {
        provider: 'claude-code',
        id: 'sonnet',
        name: 'Sonnet',
        efforts: ['low', 'medium'],
        defaultEffort: 'low',
        isDefault: true,
      },
    ],
  },
  {
    provider: 'cursor',
    models: [
      { provider: 'cursor', id: 'main', name: 'Main', efforts: ['high'], defaultEffort: 'high', isDefault: true },
    ],
  },
]

/** Answers each prompt once, reporting the tokens and cost a real Claude result carries. */
const claudeQuery: QueryFn = ({ prompt }) => {
  async function* run(): AsyncGenerator<SDKMessage, void> {
    for await (const _m of prompt as AsyncIterable<SDKUserMessage>) {
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'feat: add login' }] },
      } as unknown as SDKMessage
      yield {
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'feat: add login',
        total_cost_usd: 0.012,
        usage: { input_tokens: 1000, output_tokens: 20, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0 },
        modelUsage: { 'claude-sonnet-5': { costUSD: 0.012 } },
      } as unknown as SDKMessage
    }
  }
  return Object.assign(run(), { close() {} }) as unknown as ReturnType<QueryFn>
}

let db: Db
let service: AgentService | undefined
beforeEach(() => {
  db = openDb(':memory:')
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0);
    INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);`)
})
afterEach(() => {
  service?.stopAll()
  service = undefined
  db.close()
})

it('counts a commit message drafted on Claude under Ramu’s own work, with its tokens and cost', async () => {
  service = new AgentService(
    db,
    () => {},
    claudeQuery,
    () => {
      throw new Error('Unexpected runner')
    },
  )
  vi.spyOn(service, 'catalog').mockResolvedValue(catalog)
  const draft = await service.draftCommit('diff --git a/x b/x', {
    ...DEFAULT_AGENT_SETTINGS,
    provider: 'claude-code',
    model: 'sonnet',
    accountId: 'default',
  })
  expect(draft.message).toBe('feat: add login')
  expect(storedCostRows(db, 0)).toEqual([
    expect.objectContaining({
      provider: 'claude-code',
      model: 'claude-sonnet-5',
      accountId: 'default',
      purpose: 'commit',
      turns: 1,
      input: 5000,
      output: 20,
      cacheRead: 4000,
      cacheWrite: 0,
      untokened: 0,
      reportedUsd: 0.012,
    }),
  ])
})

it('counts a call on another provider from its result event, and a failed one only when it spent tokens', async () => {
  let fail = false
  let spent = true
  const factory: AgentRunnerFactory = (_scope, settings, emit) => ({
    start: async () => {
      emit({ kind: 'text', text: 'Branch: add-login' })
      emit({
        kind: 'result',
        isError: fail,
        text: fail ? 'The model refused' : 'done',
        costUsd: null,
        ...(spent ? { tokens: { input: 300, output: 5 } } : {}),
        model: settings.model,
      })
    },
    send: async () => {},
    steer: async () => {},
    interrupt: async () => {},
    stop: async () => {},
    replyPermission() {},
    replyQuestion() {},
  })
  const noClaude: QueryFn = () => {
    throw new Error('Unexpected Claude query')
  }
  service = new AgentService(db, () => {}, noClaude, { cursor: factory })
  vi.spyOn(service, 'catalog').mockResolvedValue(catalog)
  const cursor = { ...DEFAULT_AGENT_SETTINGS, provider: 'cursor' as const, model: 'main', accountId: 'default' }
  await service.analyze('Name the branch', cursor, 400, { purpose: 'branch-name' })
  fail = true
  await expect(service.analyze('Name the branch', cursor, 400, { purpose: 'branch-name' })).rejects.toThrow(
    'The model refused',
  )
  spent = false
  await expect(service.analyze('Name the branch', cursor, 400, { purpose: 'branch-name' })).rejects.toThrow()
  expect(storedCostRows(db, 0)).toEqual([
    expect.objectContaining({ provider: 'cursor', model: 'main', purpose: 'branch-name', turns: 2, input: 600 }),
  ])
})

it('adds own work to the agents’ turns in the report, split by purpose, and forgets calls no report reaches', () => {
  db.exec(`INSERT INTO agent_sessions (id, task_id, provider, cwd, settings, state, created_at)
    VALUES ('s', 't', 'claude-code', '/tmp', '{"model":"sonnet"}', 'idle', 0)`)
  const now = Date.now()
  db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
    's',
    1,
    JSON.stringify({
      kind: 'result',
      at: now,
      isError: false,
      text: 'done',
      costUsd: 1,
      tokens: { input: 1e6, output: 0 },
    }),
  )
  recordOwnWork(db, {
    purpose: 'title',
    provider: 'claude-code',
    model: 'sonnet',
    accountId: 'default',
    costUsd: null,
    tokens: { input: 2e5, output: 0 },
    at: now,
  })
  recordOwnWork(db, { purpose: 'aside', provider: 'codex', model: 'gpt', accountId: 'default', costUsd: null, at: now })
  // Older than any report can show: dropped when the next call is kept.
  recordOwnWork(db, {
    purpose: 'review',
    provider: 'claude-code',
    model: 'sonnet',
    accountId: 'default',
    costUsd: null,
    at: now - 200 * 24 * 60 * 60_000,
  })
  recordOwnWork(db, { purpose: 'title', provider: 'claude-code', model: 'sonnet', accountId: 'default', costUsd: null })
  expect(db.prepare("SELECT COUNT(*) AS n FROM own_work_usage WHERE purpose = 'review'").get()).toEqual({ n: 0 })
  const report = costReport({
    rows: storedCostRows(db, now - 60_000),
    since: now - 60_000,
    days: 1,
    price: (_provider, model) => (model === 'sonnet' ? { input: 5, output: 25 } : null),
    login: () => ({ billed: false, plan: null }),
  })
  const summary = costSummary([report])
  expect(summary.turns).toBe(4)
  expect(summary.untokened).toBe(2)
  // The agent's turn has no cache split, so it is valued at the cost Claude reported, not all of it at the input price.
  expect(summary.agents).toEqual({ turns: 1, tokens: 1e6, estimatedUsd: 1 })
  expect(summary.own.turns).toBe(3)
  expect(summary.own.estimatedUsd).toBe(1)
  expect(summary.own.purposes.map((entry) => [entry.purpose, entry.turns])).toEqual([
    ['title', 2],
    ['aside', 1],
  ])
})

it('records what each Claude turn cost, not its process’s running total', async () => {
  let total = 0
  const runningTotal: QueryFn = ({ prompt }) => {
    async function* run(): AsyncGenerator<SDKMessage, void> {
      for await (const _m of prompt as AsyncIterable<SDKUserMessage>) {
        total += total ? 0.03 : 0.01
        yield {
          type: 'result',
          subtype: 'success',
          is_error: false,
          result: 'done',
          total_cost_usd: total,
        } as unknown as SDKMessage
      }
    }
    return Object.assign(run(), { interrupt: async () => undefined }) as unknown as Query
  }
  service = new AgentService(
    db,
    () => {},
    runningTotal,
    () => {
      throw new Error('Unexpected runner')
    },
  )
  vi.spyOn(service, 'catalog').mockResolvedValue(catalog)
  const session = service.start('t', { cwd: '/tmp', additionalDirs: [], covers: ['/tmp'] }, 'first', {
    ...DEFAULT_AGENT_SETTINGS,
    provider: 'claude-code',
    model: 'sonnet',
  })
  const results = () => service!.events(session.id).filter((event) => event.kind === 'result')
  await vi.waitFor(() => expect(results()).toHaveLength(1), { timeout: 5000 })
  await service.send(session.id, 'second')
  await vi.waitFor(() => expect(results()).toHaveLength(2), { timeout: 5000 })
  expect(results().map((event) => (event.kind === 'result' ? event.costUsd : null))).toEqual([
    0.01,
    expect.closeTo(0.03),
  ])
  expect(storedCostRows(db, 0)[0]!.reportedUsd).toBeCloseTo(0.04)
})

it('counts a Claude turn recorded with its process’s running total as only what that turn added', () => {
  db.exec(`INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at, settings)
    VALUES ('c', 't', 'claude-code', '/tmp', 'idle', 0, '{"model":"","accountId":"default"}')`)
  const insert = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
  const at = new Date(2026, 10, 29, 12).getTime()
  // Running totals 2, 5, the same 5 again for a repeated result, then 1.5 after the process restarted; then a turn
  // recorded with its own cost.
  const results = [{ costUsd: 2 }, { costUsd: 5 }, { costUsd: 5 }, { costUsd: 1.5 }, { costUsd: 0.25, turnCost: true }]
  results.forEach((result, index) =>
    insert.run(
      'c',
      index + 1,
      JSON.stringify({ kind: 'result', isError: false, text: 'done', at: at + index, ...result }),
    ),
  )
  const [row] = storedCostRows(db, 0)
  expect(row).toMatchObject({ provider: 'claude-code', turns: 5 })
  expect(row!.reportedUsd).toBeCloseTo(2 + 3 + 0 + 1.5 + 0.25)
})
