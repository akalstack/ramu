import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentService, type QueryFn } from '../src/agent'
import { ADVISOR_PREAMBLE, advisorBrief, claudeAdvisorModel } from '../src/agent/advisor'
import { markReadOnly } from '../src/agent/readOnlyThreads'
import { openDb, type Db } from '../src/db'
import { fakeCodex } from '../src/providers/fakeAgent'
import { advisorAgentId, advisorTranscript, parseAdvice } from '@ramu/shared/chat/agentTasks'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AgentEvent,
  type AppPreferences,
  type FallbackStep,
  type ProviderCatalog,
} from '@ramu/shared/types'

/** Records options and answers each message once. */
function fakeQuery(calls: Options[]): QueryFn {
  return ({ prompt, options }) => {
    calls.push(options)
    async function* run(): AsyncGenerator<SDKMessage, void> {
      yield {
        type: 'system',
        subtype: 'init',
        session_id: 'provider-1',
        model: 'fake',
        cwd: options.cwd!,
      } as SDKMessage
      for await (const m of prompt as AsyncIterable<SDKUserMessage>) {
        const text = typeof m.message.content === 'string' ? m.message.content : ''
        yield {
          type: 'assistant',
          parent_tool_use_id: null,
          message: { content: [{ type: 'text', text: `echo:${text.slice(0, 40)}` }] },
        } as unknown as SDKMessage
        yield {
          type: 'result',
          subtype: 'success',
          is_error: false,
          result: 'done',
          total_cost_usd: 0,
        } as unknown as SDKMessage
      }
    }
    return Object.assign(run(), { interrupt: async () => undefined, close: () => undefined }) as unknown as Query
  }
}

const catalog: ProviderCatalog[] = [
  {
    provider: 'claude-code',
    models: [
      {
        provider: 'claude-code',
        id: 'sonnet',
        name: 'Sonnet',
        efforts: ['low', 'medium', 'high'],
        defaultEffort: 'medium',
        isDefault: true,
      },
    ],
  },
  {
    provider: 'codex',
    models: [
      {
        provider: 'codex',
        id: 'codex-test',
        name: 'Codex test',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        isDefault: true,
      },
    ],
  },
]
const codexStep: FallbackStep = { id: 'a', provider: 'codex', model: 'codex-test', effort: 'high' }
const advisorOn = (step: FallbackStep = codexStep): AppPreferences => ({
  ...DEFAULT_APP_PREFERENCES,
  advisor: { enabled: true, step },
})
const until = async (cond: () => boolean, ms = 5000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

let db: Db
let tmp: string
let cwd: string
let events: { id: string; event: AgentEvent }[]
beforeEach(() => {
  db = openDb(':memory:')
  events = []
  tmp = mkdtempSync(join(tmpdir(), 'ramu-advisor-'))
  cwd = realpathSync(tmp)
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${cwd}');
           INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);`)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(tmp, { recursive: true, force: true })
})

function service(calls: Options[] = []) {
  const svc = new AgentService(db, (id, event) => events.push({ id, event }), fakeQuery(calls), fakeCodex)
  vi.spyOn(svc, 'catalog').mockResolvedValue(catalog)
  svc.toolConnection = () => ({ url: 'http://127.0.0.1:9/mcp', token: 't' })
  return svc
}
const scope = () => ({ cwd, additionalDirs: [], covers: [cwd] })
const appended = (options: Options) =>
  typeof options.systemPrompt === 'object' && options.systemPrompt && 'append' in options.systemPrompt
    ? (options.systemPrompt.append ?? '')
    : ''

describe('advisor', () => {
  it("reads a consultation's own transcript, apart from the thread's", () => {
    const agentId = advisorAgentId('request')
    const own: AgentEvent[] = [
      { kind: 'agent', agentId, name: 'Advisor', taskType: 'advisor', status: 'completed' },
      { kind: 'text', text: 'Check the migration.', agentId },
    ]
    expect(advisorTranscript([...own, { kind: 'text', text: 'Lead reply' }], agentId)).toEqual([own[1]])
  })
  it('is off by default', () => {
    expect(DEFAULT_APP_PREFERENCES.advisor).toEqual({ enabled: false, step: null })
  })

  it("reads Claude Code's own advisor model from the user settings", () => {
    const dir = join(tmp, 'claude')
    mkdirSync(dir)
    expect(claudeAdvisorModel(dir)).toBeNull()
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ advisorModel: 'opus' }))
    expect(claudeAdvisorModel(dir)).toBe('opus')
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ advisorModel: '' }))
    expect(claudeAdvisorModel(dir)).toBeNull()
  })

  it("keeps Claude's own advisor while Ramu's is off, and replaces it while on", async () => {
    const calls: Options[] = []
    const svc = service(calls)
    svc.preferences = () => DEFAULT_APP_PREFERENCES
    const off = svc.start('t', scope(), 'one', { ...DEFAULT_AGENT_SETTINGS, access: 'edits' })
    await until(() => svc.get(off.id).state === 'idle')
    expect(calls[0]!.settings).toMatchObject({ showThinkingSummaries: true })
    expect(calls[0]!.settings).not.toHaveProperty('advisorModel')
    expect(appended(calls[0]!)).not.toContain(ADVISOR_PREAMBLE)
    expect(svc.advisorStep(off.id)).toBeNull()

    svc.preferences = () => advisorOn()
    const on = svc.start('t', scope(), 'two', { ...DEFAULT_AGENT_SETTINGS, access: 'edits' })
    await until(() => calls.length === 2)
    expect(calls[1]!.settings).toMatchObject({ showThinkingSummaries: true, advisorModel: '' })
    expect(appended(calls[1]!)).toContain(ADVISOR_PREAMBLE)
    expect(svc.advisorStep(on.id)).toEqual(codexStep)
    // Consulting the advisor never needs an approval, even with edit-only access.
    const signal = new AbortController().signal
    expect(await calls[1]!.canUseTool!('mcp__ramu__advisor', {}, { signal, toolUseID: 'a' } as never)).toMatchObject({
      behavior: 'allow',
    })
    svc.stopAll()
  })

  it('does not give the advisor to sub-agents or read-only threads, and lets Claude advise itself', () => {
    const svc = service()
    svc.preferences = () => advisorOn()
    const create = (
      svc as unknown as {
        createSession(
          taskId: string,
          scope: unknown,
          settings: unknown,
          state: string,
          parentId?: string | null,
        ): { id: string }
      }
    ).createSession.bind(svc)
    const parent = create('t', scope(), DEFAULT_AGENT_SETTINGS, 'idle')
    const child = create('t', scope(), DEFAULT_AGENT_SETTINGS, 'idle', parent.id)
    expect(svc.advisorStep(parent.id)).toEqual(codexStep)
    expect(svc.advisorStep(child.id)).toBeNull()
    // A Claude step in a Claude thread is Claude Code's own advisor, with no review thread.
    svc.preferences = () => advisorOn({ id: 'b', provider: 'claude-code', model: 'opus', effort: 'high' })
    expect(svc.advisorStep(parent.id)).toBeNull()
    // A read-only thread may be advising another, so it never asks an advisor itself.
    svc.preferences = () => advisorOn()
    db.exec(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('review', 'p', 'Advice: T', 'current', 'idle', 0)",
    )
    markReadOnly(db, 'review')
    expect(svc.advisorStep(create('review', scope(), DEFAULT_AGENT_SETTINGS, 'idle').id)).toBeNull()
  })

  it("turns Claude's own advisor off in background analysis", async () => {
    const calls: Options[] = []
    const svc = service(calls)
    await svc.analyze('commit: summarize', { ...DEFAULT_AGENT_SETTINGS })
    expect(calls[0]!.settings).toEqual({ advisorModel: '' })
  })

  it("briefs the review thread with the transcript and the agent's focus", () => {
    const brief = advisorBrief('USER: add login', 'Is JWT right here?')
    expect(brief).toContain('<conversation>\nUSER: add login\n</conversation>')
    expect(brief).toContain('<agent-focus>\nIs JWT right here?\n</agent-focus>')
    expect(brief).toContain('cannot change anything')
    expect(advisorBrief('x')).not.toContain('agent-focus')
  })

  it('recognises advice recorded in a thread so it shows as a link to its card', () => {
    expect(
      parseAdvice(
        "Advice from Ramu's advisor (opus · Claude, request r-1). Weigh it against what you have since learned.\n\nCheck the tests.\n\nThen ship.",
      ),
    ).toEqual({ requestId: 'r-1', advisor: 'opus · Claude', body: 'Check the tests.\n\nThen ship.', failed: false })
    expect(
      parseAdvice(
        "Ramu's advisor could not answer request r-2: Background analysis timed out. Continue with your own judgment.",
      ),
    ).toEqual({ requestId: 'r-2', body: 'Background analysis timed out', failed: true })
    expect(parseAdvice('Advice from a friend')).toBeNull()
  })
})
