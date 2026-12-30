import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SubagentMode } from '@ramu/shared/subagents'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AgentEvent,
  type AgentProvider,
  type AppPreferences,
} from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import type { SubagentControl } from '../src/agent/agentRunner'
import {
  PLAN_NEARLY_USED_PERCENT,
  SubagentGate,
  SUBAGENTS_NOT_ASKED,
  SUBAGENTS_OFF,
} from '../src/background/subagentGate'
import { openDb, type Db } from '../src/db'
import { appPreferences } from '../src/ipc/preferences'

const settings = { ...DEFAULT_AGENT_SETTINGS, model: 'sonnet' }

describe('SubagentGate', () => {
  function gate() {
    const state = {
      mode: 'auto' as SubagentMode,
      asked: false,
      native: [] as { callId: string; startedAt: number }[],
      helpers: 0,
      lowMemory: false,
      plan: null as number | null,
      busy: false,
      clock: 1_000_000,
    }
    const held = vi.fn()
    const subject = new SubagentGate(
      {
        mode: () => state.mode,
        asked: () => state.asked,
        native: () => state.native,
        helpers: () => state.helpers,
        lowMemory: () => state.lowMemory,
        planUsed: () => state.plan,
        busy: () => state.busy,
        held,
      },
      () => state.clock,
    )
    const ask = (callId: string, extra: { helper?: boolean; many?: boolean } = {}) =>
      subject.admit({ taskId: 't', sessionId: 's', settings, callId, ...extra })
    return { state, held, subject, ask }
  }

  it('leaves how many to the provider while nothing is short', () => {
    const { ask, held } = gate()
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) expect(ask(id)).toBeNull()
    expect(ask('g', { many: true })).toBeNull()
    expect(held).not.toHaveBeenCalled()
  })

  it.each([
    ['memory', { lowMemory: true }],
    ['plan', { plan: PLAN_NEARLY_USED_PERCENT }],
  ] as const)('keeps a thread to one at a time when short of %s, and always lets that one start', (why, short) => {
    const { state, ask, subject, held } = gate()
    Object.assign(state, short)
    expect(ask('a')).toBeNull()
    expect(ask('b')).toMatchObject({ why, reason: expect.stringContaining('one is already working') })
    expect(held).toHaveBeenCalledExactlyOnceWith('s', why)
    // The first ends, however it ends: the next may start.
    subject.gone('a')
    expect(ask('b')).toBeNull()
  })

  it('counts plan use only from the threshold, and unknown use not at all', () => {
    const { state, ask } = gate()
    state.plan = PLAN_NEARLY_USED_PERCENT - 1
    expect([ask('a'), ask('b')]).toEqual([null, null])
    state.plan = null
    expect(ask('c')).toBeNull()
  })

  it('holds a second helper, not a native subagent, while the host is busy', () => {
    const { state, ask } = gate()
    state.busy = true
    expect(ask('a', { helper: true })).toBeNull()
    expect(ask('b', { helper: true })).toMatchObject({ why: 'room' })
    expect(ask('c')).toBeNull()
  })

  it('refuses a script of many agents while short, since it cannot be kept to one', () => {
    const { state, ask } = gate()
    state.lowMemory = true
    expect(ask('a', { many: true })).toMatchObject({ why: 'memory' })
    expect(ask('b')).toBeNull()
  })

  it('lets the first of two through although the provider shows both as running before it asks', () => {
    const { state, ask } = gate()
    state.lowMemory = true
    state.native = [
      { callId: 'a', startedAt: state.clock },
      { callId: 'b', startedAt: state.clock },
    ]
    expect(ask('a')).toBeNull()
    expect(ask('b')).toMatchObject({ why: 'memory' })
  })

  it('counts one started before the shortage, and helpers with native ones', () => {
    const { state, ask } = gate()
    state.lowMemory = true
    state.native = [{ callId: 'old', startedAt: 0 }]
    expect(ask('a')).toMatchObject({ why: 'memory' })
    state.native = []
    state.helpers = 1
    expect(ask('a')).toMatchObject({ why: 'memory' })
    state.helpers = 0
    expect(ask('a')).toBeNull()
  })

  it('tells the person once in a while, not at every try', () => {
    const { state, ask, held } = gate()
    state.lowMemory = true
    ask('a')
    ask('b')
    ask('c')
    expect(held).toHaveBeenCalledTimes(1)
    state.native = [{ callId: 'a', startedAt: 0 }]
    state.clock += 10 * 60_000
    ask('d')
    expect(held).toHaveBeenCalledTimes(2)
  })

  it('forgets what a stopped process was starting', () => {
    const { state, ask, subject } = gate()
    state.lowMemory = true
    ask('a')
    subject.left('t')
    expect(ask('b')).toBeNull()
  })

  it('answers by the setting before anything else', () => {
    const { state, ask, subject } = gate()
    state.mode = 'off'
    expect(ask('a')).toEqual({ reason: SUBAGENTS_OFF })
    state.mode = 'asked'
    expect(ask('a')).toEqual({ reason: SUBAGENTS_NOT_ASKED })
    // The message being sent decides before the thread has recorded it.
    expect(subject.denied('s', true)).toBeNull()
    state.asked = true
    expect(ask('a')).toBeNull()
  })
})

it('reads settings saved before Subagents existed as Automatic, and refuses an unknown value', () => {
  const { subagents, ...older } = DEFAULT_APP_PREFERENCES
  expect(subagents).toBe('auto')
  expect(appPreferences.parse(older).subagents).toBe('auto')
  expect(() => appPreferences.parse({ ...older, subagents: 'some' })).toThrow()
})

describe('in a thread', () => {
  let db: Db
  let cwd: string
  let svc: AgentService
  let emit: ((event: AgentEvent) => void) | undefined
  let controls: SubagentControl[]
  let launches: Options[]
  let preferences: AppPreferences
  let lowMemory: boolean

  /** Answers each message once, as Claude Code would. */
  const query: QueryFn = ({ prompt, options }) => {
    launches.push(options)
    async function* turns(): AsyncGenerator<SDKMessage, void> {
      yield { type: 'system', subtype: 'init', session_id: 'provider-1', model: 'fake', cwd } as SDKMessage
      for await (const _ of prompt as AsyncIterable<SDKUserMessage>)
        yield { type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0 } as SDKMessage
    }
    return Object.assign(turns(), { interrupt: async () => undefined, close: () => undefined }) as unknown as Query
  }

  beforeEach(() => {
    db = openDb(':memory:')
    cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-subagents-')))
    controls = []
    launches = []
    lowMemory = false
    preferences = { ...DEFAULT_APP_PREFERENCES }
    db.exec(
      `INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${cwd}');
       INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 't', 'current', 'idle', 0);`,
    )
    svc = new AgentService(
      db,
      () => {},
      query,
      (_scope, _settings, send) => {
        emit = send
        const turn = async () => void send({ kind: 'result', isError: false, text: 'done', costUsd: null })
        return {
          setSubagents: (control) => void controls.push(control),
          start: turn,
          send: turn,
          steer: turn,
          interrupt: async () => {},
          stop: async () => {},
          replyPermission: () => {},
          replyQuestion: () => {},
        }
      },
    )
    svc.preferences = () => preferences
    svc.subagents = new SubagentGate({
      mode: () => preferences.subagents,
      asked: (id) => svc.askedForSubagents(id),
      native: (taskId) => svc.runningSubagents().filter((agent) => agent.taskId === taskId),
      helpers: () => 0,
      lowMemory: () => lowMemory,
      planUsed: () => null,
      busy: () => false,
      held: (id, why) => svc.subagentHeld(id, why),
    })
  })
  afterEach(() => {
    svc.stopAll()
    rmSync(cwd, { recursive: true, force: true })
  })

  const start = async (prompt: string, provider: AgentProvider = 'claude-code') => {
    const { id } = svc.start('t', { cwd, additionalDirs: [], covers: [cwd] }, prompt, {
      ...DEFAULT_AGENT_SETTINGS,
      provider,
      model: provider === 'claude-code' ? 'sonnet' : 'gpt-5.5',
    })
    await vi.waitFor(() => expect(svc.get(id).state).toBe('idle'))
    return id
  }
  const subagent = (callId: string, status: 'running' | 'completed' | 'failed' | 'stopped' = 'running') =>
    emit!({
      kind: 'agent',
      agentId: callId,
      toolUseId: callId,
      taskType: 'local_agent',
      name: callId,
      status,
      startedAt: Date.now(),
      ...(status === 'running' ? {} : { endedAt: Date.now() }),
    } as AgentEvent)
  /** What Claude's hooks answer to a call of its Agent tool. */
  const callAgent = async (callId: string, tool = 'Agent') => {
    const event = { hook_event_name: 'PreToolUse', tool_name: tool, tool_use_id: callId, tool_input: {} }
    for (const { matcher, hooks } of launches.at(-1)!.hooks?.PreToolUse ?? []) {
      if (matcher && !new RegExp(`^(?:${matcher})$`).test(tool)) continue
      for (const hook of hooks) {
        const out = (await hook(event as never, callId, { signal: new AbortController().signal })) as {
          hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string }
        }
        if (out.hookSpecificOutput?.permissionDecision === 'deny')
          return out.hookSpecificOutput.permissionDecisionReason
      }
    }
    return null
  }

  it.each(['completed', 'failed', 'stopped'] as const)(
    'counts native subagents while they run and frees their room once %s',
    async (end) => {
      await start('Survey it', 'codex')
      const freed = vi.fn()
      svc.subagentFreed = freed
      subagent('a')
      subagent('b')
      expect(svc.runningSubagents().map((agent) => agent.callId)).toEqual(['a', 'b'])
      subagent('a', end)
      expect(svc.runningSubagents().map((agent) => agent.callId)).toEqual(['b'])
      expect(freed).toHaveBeenCalled()
    },
  )

  it('does not count a background command, or subagents whose process is gone', async () => {
    const id = await start('Survey it', 'codex')
    subagent('a')
    emit!({
      kind: 'agent',
      agentId: 'cmd',
      taskType: 'local_bash',
      name: 'pnpm dev',
      status: 'running',
    } as AgentEvent)
    expect(svc.runningSubagents()).toHaveLength(1)
    await svc.stop(id)
    expect(svc.runningSubagents()).toEqual([])
  })

  it('gives a Codex thread its subagents by the setting, one at a time while memory is low', async () => {
    const id = await start('Fix the login page', 'codex')
    expect(controls.at(-1)).toMatchObject({ offered: true, single: false })
    preferences = { ...preferences, subagents: 'off' }
    await svc.send(id, 'Now the tests')
    await vi.waitFor(() => expect(controls).toHaveLength(2))
    expect(controls.at(-1)).toMatchObject({ offered: false })
    preferences = { ...preferences, subagents: 'asked' }
    await svc.send(id, 'And the docs')
    await vi.waitFor(() => expect(controls).toHaveLength(3))
    expect(controls.at(-1)).toMatchObject({ offered: false })
    lowMemory = true
    await svc.send(id, 'Use subagents to check every page')
    await vi.waitFor(() => expect(controls).toHaveLength(4))
    expect(controls.at(-1)).toMatchObject({ offered: true, single: true })
  })

  it('lets Claude decide on Automatic, and one at a time with a line in the thread while memory is low', async () => {
    const id = await start('Fix the login page')
    expect(launches[0]!.disallowedTools ?? []).not.toContain('Agent')
    expect([await callAgent('a'), await callAgent('b')]).toEqual([null, null])
    svc.subagents!.gone('a')
    svc.subagents!.gone('b')
    lowMemory = true
    expect(await callAgent('c')).toBeNull()
    expect(await callAgent('d')).toMatch(/low on memory/)
    expect(await callAgent('w', 'Workflow')).toMatch(/nothing that starts several/)
    expect(svc.eventsOfKinds(id, ['subagent-held'])).toMatchObject([{ kind: 'subagent-held', why: 'memory' }])
  })

  it('takes the tool from Claude when off, from the next message on in a running thread', async () => {
    const id = await start('Fix the login page')
    preferences = { ...preferences, subagents: 'off' }
    await svc.send(id, 'Now the tests')
    await vi.waitFor(() => expect(launches).toHaveLength(2))
    expect(launches[1]!.disallowedTools).toEqual(expect.arrayContaining(['Agent', 'Task', 'Workflow']))
    expect(await callAgent('a')).toBe(SUBAGENTS_OFF)
  })

  it.each(['claude-code', 'codex'] as const)(
    'gives a running %s thread the MCP servers turned on since it started, from its next message on',
    async (provider) => {
      let outdated = false
      const launched = vi.fn(() => void (outdated = false))
      svc.connectorCalls = () => ({ setReviewed: () => {}, escalate: () => {}, launched, outdated: () => outdated })
      const id = await start('Fix the login page', provider)
      await svc.send(id, 'Now the tests')
      await vi.waitFor(() => expect(svc.get(id).state).toBe('idle'))
      expect(launched).toHaveBeenCalledTimes(1)
      outdated = true
      await svc.send(id, 'And the docs')
      await vi.waitFor(() => expect(launched).toHaveBeenCalledTimes(2))
    },
  )

  it('on Only when I ask, refuses Claude its own idea and allows it once the person asks', async () => {
    preferences = { ...preferences, subagents: 'asked' }
    const id = await start('Fix the login page')
    expect(await callAgent('a')).toBe(SUBAGENTS_NOT_ASKED)
    await svc.send(id, 'Use a subagent to review it')
    await vi.waitFor(() => expect(svc.askedForSubagents(id)).toBe(true))
    await vi.waitFor(() => expect(svc.get(id).state).toBe('idle'))
    expect(await callAgent('b')).toBeNull()
    await svc.send(id, 'No more subagents please')
    await vi.waitFor(() => expect(svc.askedForSubagents(id)).toBe(false))
    expect(await callAgent('c')).toBe(SUBAGENTS_NOT_ASKED)
  })
})
