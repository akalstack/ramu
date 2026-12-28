import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { homedir, tmpdir } from 'node:os'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import type { AgentEvent, AppPreferences, GoalEvidence, ProviderCatalog, UsageReading } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES, DEFAULT_GOAL_PREFERENCES } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import * as git from '../src/workspace/git'
import { CommandWakes } from '../src/agent/commandWakes'
import { AdmissionQueue } from '../src/background/admission'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { openDb, type Db } from '../src/db'
import { NOT_STARTED, threadOutcome } from '../src/background/threadOutcome'
import { CHAT_GOAL_REFUSAL } from '../src/agent/goalManager'
import { conversationThreadKey } from '../src/workspace/channelThreads'
import { goalInstructions, goalPreferencesSchema, goalState, registerGoalTools } from '../src/agent/goals'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { NativeGoalReport } from '../src/agent/agentRunner'
import { crowdedRoom } from './testRoom'

let db: Db, service: AgentService, prefs: AppPreferences, id: string
let emit: (event: AgentEvent, limit?: boolean) => void
let prompts: string[]
let readings: UsageReading[]
// The fake provider's goal loop: what Ramu set on it, and what it reports back.
let report: (report: NativeGoalReport | null) => void
let sets: { objective: string; active: boolean }[]
let clears: number
/** The objectives Ramu handed the provider's loop to drive. */
const handed = () => sets.filter((set) => set.active).map((set) => set.objective)
const evidence: GoalEvidence = { checks: [{ name: 'pnpm test', passed: true, output: '12 passed' }], changedFiles: [] }
let step = 0
/** A turn that ran something new, so continuations are not mistaken for a stall. */
const work = () => emit({ kind: 'tool-use', toolUseId: `tool-${step}`, name: 'shell', summary: `step ${step++}` })
const done = () => emit({ kind: 'result', isError: false, text: 'Turn ended', costUsd: null })
/** A turn that runs the same command with the same result as the last one, so it changes nothing. */
const tick = async (ms = 1000) => {
  await vi.advanceTimersByTimeAsync(ms)
}

beforeEach(async () => {
  vi.useFakeTimers()
  db = openDb(':memory:')
  db.exec(
    "INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0); INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'Task', 'current', 'idle', 0)",
  )
  prefs = structuredClone(DEFAULT_APP_PREFERENCES)
  prompts = []
  readings = []
  sets = []
  clears = 0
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
    verify: async () => {
      throw new Error('A goal runs no command')
    },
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

describe('Ramu goals', () => {
  it('defaults to automatic detection and 10 extra turns, validates unlimited and custom limits', () => {
    expect(goalPreferencesSchema.parse({})).toEqual(DEFAULT_GOAL_PREFERENCES)
    expect(goalPreferencesSchema.parse({ maxTurns: null }).maxTurns).toBeNull()
    expect(goalPreferencesSchema.parse({ mode: 'off', maxTurns: 25 })).toMatchObject({ mode: 'manual', maxTurns: 25 })
    // Settings saved with the removed per-provider choices load, and those are ignored.
    expect(goalPreferencesSchema.parse({ native: false, providerOverrides: { cursor: 'off' } })).toEqual(
      DEFAULT_GOAL_PREFERENCES,
    )
    for (const maxTurns of [0, -1, 1.5, 1001, Infinity])
      expect(() => goalPreferencesSchema.parse({ maxTurns })).toThrow()
  })

  it('sets a goal at the first response for open-ended or multi-part work, and not for one bounded task', () => {
    const prompt = goalInstructions(prefs.goals, null, 'codex')
    expect(prompt).toContain('Decide in your first response')
    expect(prompt).toContain('find and fix whatever is broken')
    expect(prompt).toContain('three or more separate changes, each needing its own work and its own check')
    expect(prompt).toContain('whether in one message or added over the thread')
    expect(prompt).toContain('an app-wide migration with staged implementation and UI verification')
    expect(prompt).toContain('do not explore at length first')
    expect(prompt).toContain('Do not require certainty')
    expect(prompt).toContain('one or two bounded fixes, features, edits, renames, setups or commands')
    expect(prompt).toContain('do not by themselves make a task need a goal')
    expect(prompt).toContain('Reassess when the scope grows')
    expect(prompt).toContain('audit ALL requirements')
    // A quick unrelated request mid-goal needs no goal report; a pending answer says what to report.
    expect(prompt).toContain('only answered an unrelated side request leaves the goal as it was')
    expect(prompt).toContain('or blocked with what the person must give or do')
    expect(prompt).toContain('never record a wait as blocked')
    expect(goalInstructions({ ...prefs.goals, mode: 'manual' }, null, 'codex')).toContain('explicitly requests')
  })

  it('offers a chat no goal: no policy, no set_goal, and /goal reaches its agent as a message', async () => {
    db.exec(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('chat', 'p', 'Chat', 'current', 'idle', 0)",
    )
    db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run(
      conversationThreadKey('chat'),
      JSON.stringify({ channelId: 'in-app', conversationId: 'c' }),
    )
    const connection: { url: string; token: string; instructions?: string } = {
      url: 'http://127.0.0.1:9/mcp',
      token: 't',
    }
    service.toolConnection = () => connection
    const chat = service.start('chat', { cwd: '/tmp', covers: [], additionalDirs: [] }, 'Hello', {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'codex',
      autoFallback: false,
    }).id
    await tick(0)
    expect(service.offersGoals(chat)).toBe(false)
    expect(service.offersGoals(id)).toBe(true)
    expect(connection.instructions).not.toContain('Ramu sets this thread')
    expect(() => service.setGoal(chat, 'Ship it')).toThrow(CHAT_GOAL_REFUSAL)
    done()
    await tick()
    const before = prompts.length
    await service.send(chat, '/goal Fix login everywhere')
    await tick()
    expect(service.getGoal(chat)).toBeNull()
    expect(prompts.slice(before).join('\n')).toContain('/goal Fix login everywhere')
  })

  it('lets a chat keep the goal it already has until that is completed or cleared', async () => {
    db.exec(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('chat', 'p', 'Chat', 'current', 'idle', 0)",
    )
    const chat = service.start('chat', { cwd: '/tmp', covers: [], additionalDirs: [] }, 'Hello', {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'codex',
      autoFallback: false,
    }).id
    await tick(0)
    service.setGoal(chat, 'Finish the migration', true)
    db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)').run(
      conversationThreadKey('chat'),
      JSON.stringify({ channelId: 'in-app', conversationId: 'c' }),
    )
    expect(service.offersGoals(chat)).toBe(true)
    service.controlGoal(chat, 'clear')
    expect(service.offersGoals(chat)).toBe(false)
  })

  it('gives a manual-mode thread the goal policy once, when /goal starts a goal mid-thread', async () => {
    prefs.goals.mode = 'manual'
    const connection: { url: string; token: string; instructions?: string } = {
      url: 'http://127.0.0.1:9/mcp',
      token: 't',
    }
    service.toolConnection = () => connection
    const manual = service.start('t', { cwd: '/tmp', covers: [], additionalDirs: [] }, 'Explain login', {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'codex',
      autoFallback: false,
    }).id
    await tick(0)
    expect(connection.instructions).not.toContain('Ramu sets this thread')
    done()
    await tick()
    const before = prompts.length
    await service.send(manual, '/goal Fix login')
    await tick()
    expect(prompts.slice(before).join('\n')).toContain('Ramu sets this thread')
    const sent = prompts.length
    done()
    await tick()
    await service.send(manual, 'and the tests')
    await tick()
    expect(prompts.slice(sent).join('\n')).not.toContain('Ramu sets this thread')
    expect(prompts.at(-1)).toContain(goalState(service.getGoal(manual)).slice(0, 20))
  })

  it("keeps the settings that shape a chat's tools and instructions until it launches again", async () => {
    service.toolConnection = () => ({ url: 'http://127.0.0.1:9/mcp', token: 't' })
    const fresh = service.start('t', { cwd: homedir(), covers: [], additionalDirs: [] }, 'Explain login', {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'codex',
      autoFallback: false,
    }).id
    await tick(0)
    done()
    await tick()
    const launched = { asyncQuestions: true, goalMode: 'auto', advisor: false, memory: true, crossThreadRecall: true }
    expect(service.launchSettings(fresh)).toEqual(launched)
    prefs.goals.mode = 'manual'
    prefs.asyncQuestions = false
    prefs.memory = { ...prefs.memory, enabled: false }
    prefs.intelligence = { ...prefs.intelligence, crossThreadRecall: false }
    await service.send(fresh, 'Settings changed')
    expect(service.launchSettings(fresh)).toEqual(launched)
    const stopped = service.stopAndWait(fresh)
    await tick()
    await stopped
    await service.send(fresh, 'Back after the process ended')
    await tick()
    expect(service.launchSettings(fresh)).toEqual({
      asyncQuestions: false,
      goalMode: 'manual',
      advisor: false,
      memory: false,
      crossThreadRecall: false,
    })
  })

  it('waits for room before handing a goal over, and never counts that turn as the person asking', async () => {
    const admission = new AdmissionQueue({ room: crowdedRoom() })
    service.admission = admission
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    expect(handed()).toHaveLength(0)
    expect(admission.queued()).toEqual(['t'])
    admission.startNow('t')
    await tick()
    expect(handed()).toEqual(['Implement and verify login'])
    expect(prompts).toHaveLength(1)
  })

  it('hands a goal over only once the reports and the merge the thread waits for are in', async () => {
    let awaiting = true
    let held = true
    service.awaitsReports = () => awaiting
    service.awaitsMerge = () => held
    service.setGoal(id, 'Migrate both apps')
    done()
    await tick(60_000)
    expect(handed()).toHaveLength(0)
    // It looks again by itself: a thread the person stops sends nothing that would.
    awaiting = false
    await tick(5000)
    expect(handed()).toHaveLength(0)
    held = false
    await tick(5000)
    expect(handed()).toHaveLength(1)
    expect(prompts).toHaveLength(1)
  })

  it('completes a goal when the provider says it is met, and starts no turn of its own', async () => {
    service.setGoal(id, 'Ship the fix')
    done()
    await tick()
    await service.updateGoal(id, 'completed', 'Merged', evidence)
    expect(service.getGoal(id)).toMatchObject({ status: 'active', reason: 'Merged' })
    report({ objective: handed()[0]!, status: 'complete' })
    expect(service.getGoal(id)).toMatchObject({ status: 'completed', reason: 'Merged' })
    await tick(60_000)
    expect(prompts).toHaveLength(1)
    expect(handed()).toHaveLength(1)
  })

  it('stops a goal the agent reports blocked, and takes it back from the provider', async () => {
    service.setGoal(id, 'Ship the fix')
    done()
    await tick()
    await service.updateGoal(id, 'blocked', 'Needs a signing key')
    expect(service.getGoal(id)).toMatchObject({ status: 'blocked', native: { armed: false } })
    expect(clears).toBeGreaterThan(0)
  })

  it('takes /goal on Cursor, even with its removed switch saved as off', async () => {
    ;(prefs.goals as unknown as Record<string, unknown>).providerOverrides = { cursor: 'off' }
    const session = service.start('t', { cwd: '/tmp', covers: [], additionalDirs: [] }, 'Hello', {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'cursor',
      autoFallback: false,
    }).id
    await tick(0)
    done()
    await tick()
    await service.send(session, '/goal Fix the login')
    expect(service.getGoal(session)).toMatchObject({ status: 'active', objective: 'Fix the login' })
  })

  it('gives lists the latest goal and keeps it current as the goal changes', async () => {
    expect(service.goalOf(id)).toBeNull()
    service.setGoal(id, 'Ship the login change')
    expect(service.goalOf(id)).toMatchObject({ status: 'active', objective: 'Ship the login change' })
    service.controlGoal(id, 'pause')
    expect(service.goalOf(id)?.status).toBe('paused')
    expect(service.goalOf(id)).toEqual(service.getGoal(id))
  })

  it('completed and blocked goals do not continue; a user reply can unblock', async () => {
    service.setGoal(id, 'Login works and tests pass')
    await service.updateGoal(id, 'blocked', 'Need the authentication endpoint')
    done()
    await tick(10_000)
    expect(prompts).toHaveLength(1)
    await service.send(id, 'Use /api/auth')
    expect(service.getGoal(id)?.status).toBe('active')
    await service.updateGoal(id, 'completed', 'Implemented login; authentication tests passed', evidence)
    done()
    await tick(10_000)
    expect(prompts).toHaveLength(2)
  })

  it('stops repeating a completed goal in later prompts, so a new message is not read as a goal request', async () => {
    service.setGoal(id, 'Login works and tests pass')
    done()
    await tick()
    report({ objective: handed()[0]!, status: 'complete' })
    const before = prompts.length
    await service.send(id, 'test')
    await tick()
    expect(prompts.slice(before).join('\n')).not.toContain('Login works and tests pass')
    expect(goalState(service.getGoal(id))).toBe('Current goal: none')
  })

  it('counts only a request in words as an explicit goal request', () => {
    const prompt = goalInstructions(prefs.goals, null, 'codex')
    expect(prompt).toContain('A greeting, a test message, a question or a single action')
    expect(prompt).not.toContain('even for a small task')
    expect(prompt).toContain('Never write a quote or a /goal the person did not send')
  })

  it('keeps a /goal objective in the person’s words and progress out of the objective', () => {
    const prompt = goalInstructions(prefs.goals, null, 'codex')
    expect(prompt).toContain('without calling set_goal again')
    expect(prompt).toContain('keep progress out of it')
    expect(prompt).toContain('active with what is done and the next step')
  })

  it('closes the goal without verification when the thread is marked done, and takes no continuation after', async () => {
    service.setGoal(id, 'Implement login')
    db.prepare("UPDATE tasks SET done_at = 1 WHERE id = 't'").run()
    service.holdThread('t')
    expect(service.getGoal(id)).toMatchObject({
      status: 'paused',
      pausedBy: 'user',
      objective: 'Implement login',
      closed: { verified: false },
    })
    done()
    await tick(10_000)
    expect(prompts).toHaveLength(1)
    // The agent cannot bring it back, and the history keeps the goal and its closing.
    await expect(service.updateGoal(id, 'active', 'keep going')).rejects.toThrow()
    const goals = service.events(id).filter((e) => e.kind === 'goal')
    expect(goals.map((e) => e.kind === 'goal' && e.goal?.objective)).toContain('Implement login')
  })

  /** A goal record as a release that ran checks itself left it. */
  const storeGoal = (patch: Record<string, unknown>) => {
    const goal = { ...service.getGoal(id)!, ...patch }
    const { seq } = db.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?').get(id) as {
      seq: number
    }
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)').run(
      id,
      seq + 1,
      JSON.stringify({ kind: 'goal', goal }),
    )
  }

  it('continues a stored goal that was waiting on a check, and shows none of the retired fields', async () => {
    service.setGoal(id, 'Implement login')
    await tick(0)
    storeGoal({
      verify: 'pnpm test',
      check: { command: 'pnpm test', ok: false, output: 'FAIL', at: 1 },
      claim: { reason: 'Done', evidence: { changedFiles: [] }, at: 1, inputState: 'x' },
      quick: { command: 'pnpm typecheck', ok: false, output: 'error', at: 1 },
      quickCommand: 'pnpm typecheck',
    })
    for (const field of ['verify', 'check', 'claim', 'quick', 'quickCommand'])
      expect(service.getGoal(id)).not.toHaveProperty(field)
    done()
    await tick()
    expect(handed()).toEqual(['Implement login'])
    expect(service.getGoal(id)).toMatchObject({ status: 'active' })
  })

  it('brings a goal closed with its thread back paused on reopen, and never restarts it by itself', async () => {
    service.setGoal(id, 'Implement login')
    db.prepare("UPDATE tasks SET done_at = 1 WHERE id = 't'").run()
    service.holdThread('t')
    db.prepare("UPDATE tasks SET done_at = NULL WHERE id = 't'").run()
    service.reopenThread('t')
    const reopened = service.getGoal(id)!
    expect(reopened).toMatchObject({ status: 'paused', pausedBy: 'user', objective: 'Implement login' })
    expect(reopened.closed).toBeUndefined()
    done()
    await tick(10_000)
    expect(handed()).toHaveLength(0)
    service.controlGoal(id, 'resume')
    await tick()
    expect(handed()).toHaveLength(1)
  })

  it('Stop cancels pending continuation and only the user can resume', async () => {
    service.setGoal(id, 'Implement login')
    done()
    service.stop(id)
    await tick(10_000)
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'user' })
    expect(prompts).toHaveLength(1)
    expect(() => service.setGoal(id, 'Implement login')).toThrow('Only the user')
    await expect(service.updateGoal(id, 'active', 'keep going')).rejects.toThrow('Only the user')
    service.controlGoal(id, 'resume')
    await tick()
    expect(prompts).toHaveLength(2)
  })

  it('queued user messages run before goal continuation', async () => {
    service.setGoal(id, 'Implement login')
    await service.submit(id, 'Also include logout', 'queue')
    done()
    await tick()
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('Also include logout')
    expect(service.getGoal(id)?.turns).toBe(0)
    done()
    await tick()
    expect(handed()).toHaveLength(1)
  })

  it('carries the goal on past feedback that waits for its checkout, instead of reading as running forever', async () => {
    vi.spyOn(git, 'currentBranch').mockResolvedValue(null)
    service.setGoal(id, 'Implement login')
    done()
    // A folder with no branch checked out: the feedback cannot go out, and nothing else would move the thread.
    service.enqueueBackground(id, 'Fix the checks', { cwd: tmpdir(), branch: 'fix' })
    await tick(16_000)
    expect(service.queued(id)).toEqual([expect.objectContaining({ waits: { reason: 'detached', branch: 'fix' } })])
    expect(handed()).toContain('Implement login')
  })

  it('preserves file context when /goal is set on an existing thread', async () => {
    done()
    await service.submit(
      id,
      '/goal Login\n\n<ramu-context>\nUnsaved auth.ts buffer\n</ramu-context>',
      'queue',
      [],
      undefined,
      true,
    )
    await tick()
    expect(service.getGoal(id)?.objective).toBe('Login')
    expect(prompts[1]).toContain('Unsaved auth.ts buffer')
    expect(prompts[1]).not.toMatch(/^\/goal/)
  })

  it('turning off automatic goals rejects implicit activation but keeps explicit goals', async () => {
    service.setGoal(id, 'Login')
    prefs.goals.mode = 'manual'
    service.goalsSettingsChanged()
    done()
    await tick()
    expect(handed()).toEqual(['Login'])
    service.controlGoal(id, 'pause')
    service.controlGoal(id, 'resume')
    expect(service.getGoal(id)?.status).toBe('active')
    service.controlGoal(id, 'clear')
    expect(() => service.setGoal(id, 'Login')).toThrow('Manual mode')
    await service.submit(
      id,
      '/goal Login\n\n<ramu-context>\nfile context\n</ramu-context>',
      'queue',
      [],
      undefined,
      true,
    )
    await tick()
    expect(service.getGoal(id)?.objective).toBe('Login')
  })

  it('waits out a usage limit and keeps the goal', async () => {
    service.setGoal(id, 'Implement login')
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'provider-limit' })
    expect(service.get(id).state).toBe('idle')
    const before = prompts.length
    await tick(59_000)
    expect(prompts).toHaveLength(before)
    await tick(1001)
    expect(prompts).toHaveLength(before + 1)
    expect(service.getGoal(id)).toMatchObject({ status: 'active' })
  })

  it('waits for a known reset time even when the provider shows room sooner, and tries then', async () => {
    const reset = Date.now() + 3600_000
    readings = [
      {
        provider: 'codex',
        window: 'five_hour',
        usedPercent: 100,
        status: 'limited',
        resetsAt: reset,
        updatedAt: Date.now(),
      },
    ]
    service.usage = {
      list: () => readings,
      update: (next) => {
        readings = next
      },
    }
    service.catalog = async () =>
      [
        {
          provider: 'codex',
          models: [{ id: 'fake', provider: 'codex', name: 'Fake', efforts: [], defaultEffort: null, isDefault: true }],
        },
      ] as ProviderCatalog[]
    service.setGoal(id, 'Login')
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    expect(service.getGoal(id)?.retryAt).toBe(reset + 1000)
    await tick(1000)
    expect(prompts).toHaveLength(1)
    // Room shown early is not a reason to go before the reset; Try anyway is for that.
    readings = [{ ...readings[0]!, status: 'ok', usedPercent: 0, updatedAt: Date.now() }]
    await tick(60_000)
    expect(prompts).toHaveLength(1)
    await tick(3600_000)
    expect(prompts).toHaveLength(2)
  })

  it('does not spin when stale reset information is followed by another quota failure', async () => {
    readings = [
      {
        provider: 'codex',
        window: 'five_hour',
        usedPercent: 100,
        status: 'limited',
        resetsAt: Date.now() - 10_000,
        updatedAt: Date.now() - 20_000,
      },
    ]
    service.usage = {
      list: () => readings,
      update: (next) => {
        readings = next
      },
    }
    service.setGoal(id, 'Login')
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    await tick(1000)
    expect(prompts).toHaveLength(1)
    await tick(59_001)
    expect(prompts).toHaveLength(2)
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    await tick(1000)
    expect(prompts).toHaveLength(2)
    expect(service.getGoal(id)?.retryDelay).toBe(120_000)
  })

  it('persists waiting goals through restart and Stop cancels retry', async () => {
    service.setGoal(id, 'Login')
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    service.stopAll(true)
    const restarted = new AgentService(db, () => {}, (() => {
      throw new Error('Unexpected inference')
    }) as QueryFn)
    restarted.preferences = () => prefs
    restarted.markRestoredOnBoot()
    expect(restarted.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'provider-limit', objective: 'Login' })
    restarted.goalsSettingsChanged()
    restarted.stop(id)
    await tick(120_000)
    // Stop is the user's pause: it replaces the limit hold and never resumes by itself.
    expect(restarted.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'user' })
    restarted.stopAll()
  })

  it('keeps the goal of a first run stopped before any output for the next message, and never calls it finished', async () => {
    service.setGoal(id, 'Login')
    await service.interrupt(id)
    done()
    // Not the person pausing the work: the goal waits as blocked, which the next message reopens.
    expect(service.getGoal(id)).toMatchObject({ status: 'blocked', reason: NOT_STARTED })
    expect(threadOutcome(db, service, id)).toEqual({ status: 'interrupted', error: NOT_STARTED })
    await service.send(id, 'Start again')
    expect(service.getGoal(id)?.status).toBe('active')
  })

  it('records which thread resumed a goal and forgets it at the next pause', async () => {
    service.setGoal(id, 'Login')
    work()
    await service.interrupt(id)
    done()
    const held = service.getGoal(id)!
    expect(held.pausedAt).toEqual(expect.any(Number))
    await tick(1000)
    // Stopping it again keeps when the person's hold began.
    expect(service.controlGoal(id, 'pause')!.pausedAt).toBe(held.pausedAt)
    const by = { taskId: 'starter', title: 'Orchestrator' }
    expect(service.controlGoal(id, 'resume', by)).toMatchObject({ status: 'active', resumedBy: by })
    expect(service.controlGoal(id, 'pause')!.resumedBy).toBeUndefined()
  })

  it('pauses the goal of a run stopped after it began working, as the person asked', async () => {
    service.setGoal(id, 'Login')
    work()
    await service.interrupt(id)
    done()
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'user' })
    expect(threadOutcome(db, service, id)).toEqual({ status: 'interrupted', error: null })
  })

  it('after a restart marks only the turn that was running as interrupted, not one that had finished', async () => {
    work()
    emit({ kind: 'text', text: 'Login works.' })
    done()
    await tick(0)
    const second = service.start('t', { cwd: '/tmp', covers: [], additionalDirs: [] }, 'Add logout', {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'codex',
      autoFallback: false,
    }).id
    await tick(0)
    work()
    expect(service.get(second).state).toBe('running')
    // As the host shuts down for a restart: what still runs is captured first.
    service.prepareForRestart()
    service.stopAll(true)
    const restarted = new AgentService(db, () => {}, (() => {
      throw new Error('Unexpected inference')
    }) as QueryFn)
    restarted.preferences = () => ({ ...prefs, resumeChatsOnRestart: false })
    restarted.markRestoredOnBoot()
    await restarted.resumeInterruptedChats()
    expect(restarted.get(id).state).toBe('restored')
    expect(threadOutcome(db, restarted, id)).toEqual({ status: 'completed', error: null })
    expect(threadOutcome(db, restarted, second)).toEqual({ status: 'interrupted', error: null })
    restarted.stopAll()
  })

  it('keeps a limit hold and a user pause apart: the hold resumes by itself, the pause never does', async () => {
    service.setGoal(id, 'Login')
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'provider-limit' })
    // Pausing a held goal makes it the user's, and the retry timer no longer continues it.
    service.controlGoal(id, 'pause')
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'user' })
    const before = prompts.length
    await tick(10 * 60_000)
    expect(prompts).toHaveLength(before)
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'user' })
    // Resuming clears the holder, so the goal is plain active again.
    service.controlGoal(id, 'resume')
    expect(service.getGoal(id)?.status).toBe('active')
    expect(service.getGoal(id)?.pausedBy).toBeUndefined()
  })

  it('does not turn a goal the user paused into a limit hold when its thread reaches a limit', async () => {
    service.setGoal(id, 'Login')
    service.controlGoal(id, 'pause')
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'user' })
  })

  it('clears the limit hold when the retry goes out and never writes the retired status', async () => {
    service.setGoal(id, 'Login')
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    await tick(61_000)
    expect(service.getGoal(id)?.status).toBe('active')
    expect(service.getGoal(id)?.pausedBy).toBeUndefined()
    const statuses = (
      db.prepare("SELECT event FROM agent_events WHERE json_extract(event, '$.kind') = 'goal'").all() as {
        event: string
      }[]
    ).map((row) => JSON.parse(row.event).goal?.status)
    expect(statuses).toContain('paused')
  })

  it('registers provider-neutral goal tools and reports tool errors without throwing', async () => {
    const calls = new Map<string, (args: any) => any>()
    const descriptions = new Map<string, string>()
    registerGoalTools(
      {
        registerTool: (name: string, schema: { description: string }, call: (args: any) => any) => {
          calls.set(name, call)
          descriptions.set(name, schema.description)
        },
      } as unknown as McpServer,
      service,
      id,
    )
    expect([...calls.keys()]).toEqual(['set_goal', 'get_goal', 'update_goal'])
    // The decision rule reaches the agent once, in its instructions (see goalInstructions), not again with the tool.
    expect(descriptions.get('set_goal')).toContain('goal decision rule in your instructions')
    expect(descriptions.get('set_goal')).not.toContain('find and fix whatever is broken')
    expect(descriptions.get('set_goal')!.length).toBeLessThanOrEqual(300)
    // Off is saved as Manual, so the tool never tells an agent that goals are prohibited.
    expect(descriptions.get('set_goal')).not.toContain('Off prohibits')
    expect((await calls.get('set_goal')!({ objective: 'Check a timestamp' })).isError).toBe(true)
    expect(service.getGoal(id)).toBeNull()
    expect(
      (
        await calls.get('set_goal')!({
          objective: 'Login',
          continuationReason: 'User explicitly requested: create a goal to implement login.',
        })
      ).isError,
    ).toBeUndefined()
    // The claim is kept; the provider's own loop says whether the goal is met.
    expect(descriptions.get('update_goal')).toContain('provider’s own goal loop says when')
    expect(descriptions.get('update_goal')).toContain('an answer or approval')
    const claimed = await calls.get('update_goal')!({ status: 'completed', reason: 'Tests pass', evidence })
    expect(claimed.isError).toBeUndefined()
    // It still reads active, so the answer says that the claim was taken and what decides.
    expect(JSON.parse(claimed.content[0].text)).toMatchObject({
      status: 'active',
      note: expect.stringMatching(/completion is recorded.*own goal loop/),
    })
    const progress = await calls.get('update_goal')!({ status: 'active', reason: 'Tests pass' })
    expect(JSON.parse(progress.content[0].text)).not.toHaveProperty('note')
    expect(service.getGoal(id)).toMatchObject({ status: 'active', reason: 'Tests pass' })
  })

  it('refuses a set_goal reason that cites a /goal the person never sent', async () => {
    const calls = new Map<string, (args: any) => any>()
    registerGoalTools(
      {
        registerTool: (name: string, _: unknown, call: (args: any) => any) => calls.set(name, call),
      } as unknown as McpServer,
      service,
      id,
    )
    const claimed = {
      objective: 'Set up a second account',
      continuationReason: 'User requested with /goal: "set it up"',
    }
    const refused = await calls.get('set_goal')!(claimed)
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toContain('sent no /goal')
    expect(service.getGoal(id)).toBeNull()
    done()
    await service.submit(id, '/goal Set up a second account', 'queue', [], undefined, true)
    await tick()
    expect((await calls.get('set_goal')!(claimed)).isError).toBeUndefined()
  })

  it('keeps a goal the thread was given until a later message changes what is asked', async () => {
    const calls = new Map<string, (args: any) => any>()
    registerGoalTools(
      {
        registerTool: (name: string, _: unknown, call: (args: any) => any) => calls.set(name, call),
      } as unknown as McpServer,
      service,
      id,
    )
    // As thread_start does: the brief goes first, then the starting thread's goal.
    service.setGoal(id, 'The four issues are fixed')
    const own = { objective: 'Fix four issues', continuationReason: 'Several separate deliverables.' }
    const refused = await calls.get('set_goal')!(own)
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toContain('already has its goal')
    expect(service.getGoal(id)?.objective).toBe('The four issues are fixed')
    done()
    await service.submit(id, 'Also fix a fifth issue', 'queue', [], undefined, true)
    await tick()
    const refined = { objective: 'Fix five issues', continuationReason: 'The person added a fifth issue.' }
    expect((await calls.get('set_goal')!(refined)).isError).toBeUndefined()
  })
})

describe('goal commands from earlier releases', () => {
  it('keeps a trailing verify line in the objective for the agent, and ignores /goal verify: alone', async () => {
    done()
    await service.submit(id, '/goal Login works\nverify: pnpm test', 'queue', [], undefined, true)
    expect(service.getGoal(id)?.objective).toBe('Login works\nverify: pnpm test')
    await service.submit(id, '/goal verify: off', 'queue', [], undefined, true)
    expect(service.getGoal(id)?.objective).toBe('Login works\nverify: pnpm test')
  })

  it('ignores /goal from a message the person did not send', async () => {
    done()
    // A paired host, a terminal or a helper reaches submit without the person's mark, in either mode.
    await service.submit(id, '/goal Login works', 'queue')
    expect(service.getGoal(id)).toBeNull()
  })
})

describe('a restart to update', () => {
  /** The service the replacement process runs over the same database. */
  const boot = async () => {
    const sent: string[] = []
    const restarted = new AgentService(
      db,
      () => {},
      (() => {
        throw new Error('Unexpected AI call')
      }) as QueryFn,
      (_scope, _settings, callback) => ({
        start: async (prompt) => {
          sent.push(prompt)
          callback({ kind: 'state', state: 'running' })
        },
        send: async (prompt) => void sent.push(prompt),
        steer: async () => {},
        interrupt: async () => {},
        stop: async () => {},
        replyPermission: () => {},
        replyQuestion: () => {},
      }),
    )
    restarted.preferences = () => prefs
    restarted.catalog = service.catalog
    restarted.markRestoredOnBoot()
    await restarted.recoverOnBoot()
    await tick(0)
    return { restarted, sent }
  }
  const shutDown = () => {
    service.beginShutdown()
    service.prepareForRestart()
    service.stopAll(true)
  }

  it('resumes a thread whose ended turn waits on a background command', async () => {
    done()
    await tick(0)
    service.commandWakes = new CommandWakes({
      commands: () => [{ id: 'c', command: 'pnpm test', state: 'running', startedAt: 1 } as BackgroundTerminalInfo],
      mark: () => {},
      wake: () => {},
    })
    service.commandWakes.wait(id, 't', ['c'], true)
    shutDown()
    const { restarted, sent } = await boot()
    expect(sent).toEqual([expect.stringContaining('Ramu restarted while this thread was in progress')])
    restarted.stopAll()
  })

  it('sends a message the person queued that was still waiting when the service stopped', async () => {
    done()
    await tick(0)
    // As a message waiting for room is kept: in the queue of an idle thread, with nothing else to send it.
    ;(service as unknown as { updateQueue: (id: string, messages: unknown[], paused: boolean) => void }).updateQueue(
      id,
      [{ id: 'q', text: 'Add logout', mode: 'queue' }],
      false,
    )
    shutDown()
    const { restarted, sent } = await boot()
    expect(sent).toEqual([expect.stringContaining('Add logout')])
    restarted.stopAll()
  })
})
