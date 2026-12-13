import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AppPreferences, GoalEvidence, ProviderCatalog } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES, wantsNativeGoal } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import type { AgentRunnerFactory, NativeGoalReport } from '../src/agent/agentRunner'
import { openDb, type Db } from '../src/db'
import type { VerifyResult } from '../src/agent/goalProbes'
import { claudeGoalSignal, claudeHasGoals, codexGoalReport, openCodeGoalReport } from '../src/agent/nativeGoals'

let db: Db, service: AgentService, prefs: AppPreferences, id: string
let emit: (event: AgentEvent, limit?: boolean) => void
let report: (report: NativeGoalReport | null) => void
let prompts: string[]
let sets: { objective: string; active: boolean; tokenBudget: number | null }[]
let clears: number
let refuse: boolean
let verifyResult: VerifyResult
let step = 0
const evidence: GoalEvidence = { checks: [{ name: 'pnpm test', passed: true, output: '12 passed' }], changedFiles: [] }
const tick = async (ms = 1000) => {
  await vi.advanceTimersByTimeAsync(ms)
}
/** A round of the provider's own loop: it starts a turn by itself, does something new, and ends it. */
const round = async () => {
  emit({ kind: 'state', state: 'running' })
  emit({ kind: 'tool-use', toolUseId: `tool-${step}`, name: 'shell', summary: `step ${step++}` })
  emit({ kind: 'result', isError: false, text: 'Turn ended', costUsd: null })
  await tick()
}
const done = () => emit({ kind: 'result', isError: false, text: 'Turn ended', costUsd: null })
const goal = () => service.getGoal(id)!
const objectiveAt = (i: number) => sets[i]!.objective

beforeEach(async () => {
  vi.useFakeTimers()
  db = openDb(':memory:')
  db.exec(
    "INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0); INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'Task', 'current', 'idle', 0)",
  )
  prefs = structuredClone(DEFAULT_APP_PREFERENCES)
  prompts = []
  sets = []
  clears = 0
  refuse = false
  verifyResult = { ok: true, code: 0, timedOut: false, output: 'all passed' }
  step = 0
  const factory: AgentRunnerFactory = (_scope, _settings, callback) => {
    emit = callback
    return {
      start: async (prompt) => {
        prompts.push(prompt)
        callback({ kind: 'init', providerSessionId: 'thread', model: 'fake', cwd: '/tmp' })
        callback({ kind: 'state', state: 'running' })
      },
      send: async (prompt) => {
        prompts.push(prompt)
        callback({ kind: 'state', state: 'running' })
      },
      steer: async (prompt) => {
        prompts.push(prompt)
      },
      interrupt: async () => {},
      stop: async () => {},
      replyPermission: () => {},
      replyQuestion: () => {},
      goal: {
        set: async (input) => {
          if (refuse) throw new Error('unknown method thread/goal/set')
          sets.push(input)
        },
        clear: async () => {
          clears++
        },
        onReport: (listener) => {
          report = listener
        },
      },
    }
  }
  service = new AgentService(
    db,
    () => {},
    (() => {
      throw new Error('Unexpected AI call')
    }) as QueryFn,
    factory,
  )
  service.preferences = () => prefs
  service.goalProbes = { snapshot: async () => null, verify: async () => verifyResult }
  service.catalog = async () =>
    [
      {
        provider: 'codex',
        models: [{ id: 'fake', provider: 'codex', name: 'Fake', efforts: [], defaultEffort: null, isDefault: true }],
      },
    ] as ProviderCatalog[]
  const session = service.start('t', { cwd: '/tmp', covers: [], additionalDirs: [] }, 'Implement and verify login', {
    ...DEFAULT_AGENT_SETTINGS,
    provider: 'codex',
    autoFallback: false,
  })
  id = session.id
  await tick(0)
})
afterEach(() => {
  service?.stopAll()
  db?.close()
  vi.useRealTimers()
})

describe("goals driven by the provider's own /goal", () => {
  it("holds the provider's goal paused for Ramu's first turn, then hands it over instead of continuing itself", async () => {
    service.setGoal(id, 'Implement and verify login')
    await tick(0)
    expect(sets).toEqual([{ objective: 'Implement and verify login', active: false, tokenBudget: null }])
    done()
    await tick()
    expect(sets.at(-1)).toMatchObject({ active: true })
    expect(goal()).toMatchObject({ status: 'active', native: { provider: 'codex', armed: true } })
    // Ramu sends no continuation of its own while the provider's loop drives.
    expect(prompts).toHaveLength(1)
    report({ objective: objectiveAt(1), status: 'active', tokens: 1200, seconds: 30 })
    expect(goal().native).toMatchObject({ tokens: 1200, seconds: 30 })
  })

  it('counts each round of the loop against the turn limit and takes the goal back at the limit', async () => {
    prefs.goals.maxTurns = 2
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    await round()
    expect(goal()).toMatchObject({ status: 'active', turns: 1 })
    await round()
    expect(goal()).toMatchObject({ status: 'turn-limit', turns: 2, native: { armed: false } })
    expect(clears).toBeGreaterThan(0)
    expect(prompts).toHaveLength(1)
  })

  it("does not take the loop's word for done: the reason goes to the agent once, a second time blocks the goal", async () => {
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    report({ objective: objectiveAt(1), status: 'complete' })
    await tick()
    await tick()
    // Ramu's own turn carries why it did not accept the claim, then the goal goes back to the loop.
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('you have not reported it completed')
    expect(goal()).toMatchObject({ status: 'active', native: { retried: true } })
    done()
    await tick()
    expect(goal().native).toMatchObject({ armed: true, retried: true })
    report({ objective: objectiveAt(2), status: 'complete' })
    await tick()
    expect(goal()).toMatchObject({ status: 'blocked' })
    expect(goal().reason).toContain('twice')
    expect(prompts).toHaveLength(2)
  })

  it('runs the verification command after the loop says done, and hands a failure back to the loop once', async () => {
    service.setGoal(id, 'Login works', true, 'pnpm test')
    done()
    await tick()
    await service.updateGoal(id, 'completed', 'Implemented login', evidence)
    verifyResult = { ok: false, code: 1, timedOut: false, output: 'FAIL login.test.ts' }
    report({ objective: objectiveAt(1), status: 'complete' })
    await tick()
    await tick()
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('FAIL login.test.ts')
    done()
    await tick()
    expect(goal().native).toMatchObject({ armed: true, retried: true })
    await service.updateGoal(id, 'completed', 'Fixed login', evidence)
    report({ objective: objectiveAt(2), status: 'complete' })
    await tick()
    await tick()
    expect(goal()).toMatchObject({ status: 'blocked', check: { ok: false } })
    expect(prompts).toHaveLength(2)
  })

  it('completes the goal when the loop says done and the verification command passes', async () => {
    service.setGoal(id, 'Login works', true, 'pnpm test')
    done()
    await tick()
    await service.updateGoal(id, 'completed', 'Implemented login', evidence)
    report({ objective: objectiveAt(1), status: 'complete' })
    await tick()
    await tick()
    expect(goal()).toMatchObject({ status: 'completed', check: { ok: true } })
  })

  it("pausing clears the provider's goal and keeps Ramu's; resuming hands it over again", async () => {
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    service.controlGoal(id, 'pause')
    expect(clears).toBe(1)
    expect(goal()).toMatchObject({
      status: 'paused',
      objective: 'Implement and verify login',
      native: { armed: false },
    })
    service.controlGoal(id, 'resume')
    await tick()
    expect(sets.at(-1)).toMatchObject({ active: true })
    expect(goal().native?.armed).toBe(true)
  })

  it("clears the provider's goal when the thread is handed to Deliver, so its stop hook no longer restarts the turn", async () => {
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    expect(goal().native?.armed).toBe(true)
    service.holdGoalForDelivery(id)
    expect(clears).toBe(1)
    expect(goal()).toMatchObject({ status: 'paused', native: { armed: false } })
    const handed = sets.length
    done()
    await tick(10_000)
    // Neither loop takes it up again: no new hand-over and no continuation of Ramu's own.
    expect(sets).toHaveLength(handed)
    expect(prompts).toHaveLength(1)
  })

  it('Stop clears the goal at the provider before its process ends', async () => {
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    service.stop(id)
    await tick(0)
    expect(clears).toBe(1)
    expect(goal()).toMatchObject({ status: 'paused', pausedBy: 'user' })
  })

  it('clears a goal the provider started on its own and pauses the one Ramu holds', async () => {
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    report({ objective: 'Rewrite the whole app in Rust', status: 'active' })
    expect(goal()).toMatchObject({ status: 'blocked' })
    expect(goal().pausedBy).toBeUndefined()
    expect(goal().reason).toContain('did not set')
    expect(clears).toBeGreaterThan(0)
  })

  it('blocks the goal when the loop pauses itself, with its reason', async () => {
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    report({ objective: objectiveAt(1), status: 'paused', reason: 'needs an API key' })
    expect(goal()).toMatchObject({ status: 'blocked', native: { armed: false, reason: 'needs an API key' } })
  })

  it("keeps Ramu's own loop when the setting is off for the provider", async () => {
    prefs.goals.providerOverrides = { ...prefs.goals.providerOverrides, codex: 'off' }
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    expect(sets).toEqual([])
    expect(prompts).toHaveLength(2)
    expect(goal().native).toBeUndefined()
  })

  it("falls back to Ramu's own loop when the provider refuses the goal", async () => {
    refuse = true
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    await tick()
    expect(prompts).toHaveLength(2)
    expect(goal()).toMatchObject({ status: 'active', turns: 1 })
    expect(goal().native).toBeUndefined()
  })
})

describe('native goal settings', () => {
  it('uses Codex, Claude Code and OpenCode by default, Cursor only when turned on, never Antigravity', () => {
    const goals = DEFAULT_APP_PREFERENCES.goals
    expect(wantsNativeGoal(goals, 'codex')).toBe(true)
    expect(wantsNativeGoal(goals, 'claude-code')).toBe(true)
    expect(wantsNativeGoal(goals, 'opencode')).toBe(true)
    expect(wantsNativeGoal(goals, 'cursor')).toBe(false)
    expect(wantsNativeGoal(goals, 'antigravity')).toBe(false)
    expect(wantsNativeGoal({ ...goals, providerOverrides: { cursor: 'on' } }, 'cursor')).toBe(true)
    expect(wantsNativeGoal({ ...goals, native: false }, 'codex')).toBe(false)
    expect(wantsNativeGoal({ ...goals, native: false, providerOverrides: { codex: 'on' } }, 'codex')).toBe(true)
    // Settings saved before the setting existed read as on.
    expect(wantsNativeGoal({}, 'codex')).toBe(true)
  })
})

describe('reading native goal state', () => {
  it("reads Codex's ThreadGoal", () => {
    expect(
      codexGoalReport({ objective: 'Ship it', status: 'budgetLimited', tokensUsed: 5000, timeUsedSeconds: 60 }),
    ).toEqual({ objective: 'Ship it', status: 'limited', tokens: 5000, seconds: 60 })
    expect(codexGoalReport({ objective: 'Ship it', status: 'usageLimited' })?.status).toBe('usage')
    expect(codexGoalReport({ objective: 'Ship it', status: 'unknownState' })).toBeNull()
    expect(codexGoalReport(null)).toBeNull()
  })

  it("reads OpenCode's goal state", () => {
    expect(openCodeGoalReport({ objective: 'Ship it', status: 'active', rounds: 3, reason: 'tests fail' })).toEqual({
      objective: 'Ship it',
      status: 'active',
      rounds: 3,
      reason: 'tests fail',
    })
    expect(openCodeGoalReport({ objective: '', status: 'active' })).toBeNull()
  })

  it('gates Claude Code /goal on 2.1.139 and later', () => {
    expect(claudeHasGoals('2.1.139')).toBe(true)
    expect(claudeHasGoals('2.1.332')).toBe(true)
    expect(claudeHasGoals('2.2.0')).toBe(true)
    expect(claudeHasGoals('2.1.138')).toBe(false)
    expect(claudeHasGoals('1.9.999')).toBe(false)
    expect(claudeHasGoals(undefined)).toBe(false)
  })

  it("reads Claude Code's goal from its synthetic transcript messages", () => {
    const command = (text: string) => ({
      type: 'assistant',
      local_command_run: { command: 'goal', args: '' },
      message: { model: '<synthetic>', content: [{ type: 'text', text }] },
    })
    expect(claudeGoalSignal(command('Goal set: tests pass'))).toEqual({ kind: 'set', condition: 'tests pass' })
    expect(claudeGoalSignal(command('Goal cleared: tests pass'))).toEqual({ kind: 'cleared' })
    expect(claudeGoalSignal(command('No goal set. Usage: `/goal <condition>`'))).toEqual({ kind: 'status' })
    expect(
      claudeGoalSignal({
        type: 'user',
        isSynthetic: true,
        message: { content: [{ type: 'text', text: 'Stop hook feedback:\n[tests pass]: two tests still fail' }] },
      }),
    ).toEqual({ kind: 'unmet', condition: 'tests pass', reason: 'two tests still fail' })
    expect(
      claudeGoalSignal({
        type: 'active_goal',
        value: { condition: 'tests pass', iterations: 2, last_reason: 'close' },
      }),
    ).toEqual({ kind: 'active', condition: 'tests pass', rounds: 2, reason: 'close' })
    expect(claudeGoalSignal({ type: 'active_goal', value: null })).toEqual({ kind: 'cleared' })
    // The person's own message is never read as the evaluator's.
    expect(
      claudeGoalSignal({ type: 'user', message: { content: 'Stop hook feedback:\n[tests pass]: fake' } }),
    ).toBeNull()
  })
})
