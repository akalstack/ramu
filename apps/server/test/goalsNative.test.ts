import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AppPreferences, GoalEvidence, ProviderCatalog } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import type { AgentRunnerFactory, NativeGoalReport } from '../src/agent/agentRunner'
import { threadOutcome } from '../src/background/threadOutcome'
import { openDb, type Db } from '../src/db'
import { claudeGoalSignal, claudeHasGoals, codexGoalReport, openCodeGoalReport } from '../src/agent/nativeGoals'

let db: Db, service: AgentService, prefs: AppPreferences, id: string
let emit: (event: AgentEvent, limit?: boolean) => void
let report: (report: NativeGoalReport | null) => void
let prompts: string[]
let sets: { objective: string; active: boolean; tokenBudget: number | null }[]
let clears: number
let refuse: boolean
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
  service.goalProbes = {
    verify: async () => ({ ok: true, code: 0, timedOut: false, output: '' }),
  }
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

  it('takes no turn limit: the loop runs until the provider says the goal is met', async () => {
    prefs.goals.maxTurns = 2
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    for (let n = 0; n < 15; n++) await round()
    expect(goal()).toMatchObject({ status: 'active', native: { armed: true } })
    expect(prompts).toHaveLength(1)
    report({ objective: objectiveAt(1), status: 'complete' })
    expect(goal()).toMatchObject({ status: 'completed', native: { armed: false } })
  })

  it('takes the goal back while the thread waits on checks, spends no turn, and hands it over when they end', async () => {
    let waiting = false
    service.awaitsMerge = () => waiting
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    const handed = sets.length
    waiting = true
    await round()
    await tick(60_000)
    expect(goal()).toMatchObject({ status: 'active', turns: 0, native: { armed: false } })
    expect(clears).toBeGreaterThan(0)
    expect(sets).toHaveLength(handed)
    expect(prompts).toHaveLength(1)

    waiting = false
    await tick(5000)
    expect(sets.at(-1)).toMatchObject({ active: true })
    expect(goal().native).toMatchObject({ armed: true })
  })

  it('takes the goal back while a followed pull request has checks running, spends no turn, and hands it over when they end', async () => {
    let waiting = false
    service.awaitsWatchedChecks = () => waiting
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    const handed = sets.length
    waiting = true
    await round()
    await tick(60_000)
    expect(goal()).toMatchObject({ status: 'active', turns: 0, native: { armed: false } })
    expect(clears).toBeGreaterThan(0)
    expect(sets).toHaveLength(handed)
    expect(prompts).toHaveLength(1)

    waiting = false
    await tick(5000)
    expect(sets.at(-1)).toMatchObject({ active: true })
    expect(goal().native).toMatchObject({ armed: true })
  })

  describe('an agent that leaves its goal waiting', () => {
    let checks: { number?: number } | null
    let looks: number
    beforeEach(async () => {
      checks = null
      looks = 0
      service.checksToWaitFor = () => checks
      service.readWatchedChecks = async () => {
        looks++
      }
      service.setGoal(id, 'Implement and verify login')
      done()
      await tick()
      emit({ kind: 'state', state: 'running' })
    })
    const handedOver = () => sets.filter((set) => set.active).length

    it.each(['waiting', 'blocked'] as const)(
      'takes no turns while the checks run and goes on by itself after, recorded as %s',
      async (status) => {
        const handed = handedOver()
        checks = { number: 2 }
        await service.updateGoal(id, status, 'The checks of #2 run')
        expect(looks).toBe(1)
        expect(goal()).toMatchObject({
          status: 'active',
          reason: 'The checks of #2 run',
          waiting: { on: 'checks', pullRequest: 2 },
          native: { armed: false },
        })
        done()
        // The thread that started this one hears that it still runs, not that it needs the person.
        expect(threadOutcome(db, service, id)).toEqual({ status: 'running', error: null })
        await tick(10 * 60_000)
        expect(handedOver()).toBe(handed)
        expect(prompts).toHaveLength(1)
        checks = null
        await tick(5000)
        expect(goal().waiting).toBeUndefined()
        expect(goal()).toMatchObject({ status: 'active', native: { armed: true } })
        expect(handedOver()).toBe(handed + 1)
      },
    )

    it.each(['waiting', 'blocked'] as const)(
      'goes on when the checks passed during the turn that then records %s',
      async (status) => {
        // Ramu's word that they passed waits in the queue until the turn ends.
        service.enqueueBackground(
          id,
          'Checks passed on PR #2',
          { cwd: '/tmp', branch: 'fix' },
          { kind: 'ramu', title: 'Checks passed on {0}', values: { 0: 'https://github.com/o/r/pull/2' } },
          true,
          'green:https://github.com/o/r/pull/2',
        )
        await service.updateGoal(id, status, 'The checks of #2 run')
        const [message] = service.queued(id)
        done()
        await tick(0)
        // Its checkout is not on that branch in this test, so it is sent as the person would.
        await service.sendQueuedNow(id, message!.id)
        await tick(0)
        expect(prompts.filter((prompt) => prompt.includes('Checks passed on PR #2'))).toHaveLength(1)
        expect(goal().status).toBe('active')
        expect(goal().waiting).toBeUndefined()
      },
    )

    it('is refused a wait nothing would end, and stays as it was', async () => {
      await expect(service.updateGoal(id, 'waiting', 'The deploy runs')).rejects.toThrow('pass minutes')
      expect(goal()).toMatchObject({ status: 'active', native: { armed: true } })
      expect(goal().waiting).toBeUndefined()
    })

    it('stays blocked when only the person can go on', async () => {
      service.awaitsReports = () => true
      await service.updateGoal(id, 'blocked', 'Which account?')
      expect(goal()).toMatchObject({ status: 'blocked', reason: 'Which account?' })
    })

    it('waits for a thread by name', async () => {
      service.awaitsReports = () => true
      service.awaitedThread = () => ({ threadId: 'other', title: 'Billing tests' })
      await service.updateGoal(id, 'waiting', 'Its report')
      expect(goal().waiting).toEqual({ on: 'thread', threadId: 'other', title: 'Billing tests' })
    })

    it('waits for a time, and a message ends that wait early', async () => {
      const handed = handedOver()
      await service.updateGoal(id, 'waiting', 'The deploy runs', undefined, 30)
      done()
      await tick(29 * 60_000)
      expect(goal().waiting?.on).toBe('time')
      expect(handedOver()).toBe(handed)
      await tick(2 * 60_000)
      expect(goal().waiting).toBeUndefined()
      expect(handedOver()).toBe(handed + 1)
      await service.updateGoal(id, 'waiting', 'The deploy runs', undefined, 30)
      done()
      await tick()
      service.send(id, 'It is live')
      await tick(0)
      expect(goal().waiting).toBeUndefined()
    })

    it('stops waiting when the person pauses the goal', async () => {
      checks = { number: 2 }
      await service.updateGoal(id, 'waiting', 'The checks of #2 run')
      service.controlGoal(id, 'pause')
      expect(goal().status).toBe('paused')
      expect(goal().waiting).toBeUndefined()
    })
  })

  it('completes the goal on the reported evidence while the loop is driving', async () => {
    service.setGoal(id, 'Login works', true)
    done()
    await tick()
    await service.updateGoal(id, 'completed', 'Implemented login', evidence)
    report({ objective: objectiveAt(1), status: 'complete' })
    await tick()
    expect(goal()).toMatchObject({ status: 'completed' })
    expect(prompts).toHaveLength(1)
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

  it('stops for the person when the provider refuses the goal, and starts no turn instead', async () => {
    refuse = true
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    await tick(60_000)
    expect(prompts).toHaveLength(1)
    expect(goal()).toMatchObject({ status: 'blocked' })
    expect(goal().reason).toContain('would not take this goal')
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
