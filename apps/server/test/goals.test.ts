import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AppPreferences, GoalEvidence, ProviderCatalog, UsageReading } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES, DEFAULT_GOAL_PREFERENCES } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import { AdmissionQueue } from '../src/background/admission'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { openDb, type Db } from '../src/db'
import { NOT_STARTED, threadOutcome } from '../src/background/threadOutcome'
import { turnActivity } from '../src/agent/goalEvidence'
import { goalRowStatus } from '@ramu/shared/chat/goalHold'
import { CHAT_GOAL_REFUSAL } from '../src/agent/goalManager'
import { conversationThreadKey } from '../src/workspace/channelThreads'
import { goalInstructions, goalPreferencesSchema, goalState, registerGoalTools } from '../src/agent/goals'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { WorkspaceSnapshot } from '../src/agent/goalProbes'

let db: Db, service: AgentService, prefs: AppPreferences, id: string
let emit: (event: AgentEvent, limit?: boolean) => void
let prompts: string[]
let readings: UsageReading[]
// What the stubbed git reports: the uncommitted files.
let snapshot: WorkspaceSnapshot | null
const evidence: GoalEvidence = { checks: [{ name: 'pnpm test', passed: true, output: '12 passed' }], changedFiles: [] }
let step = 0
/** A turn that ran something new, so continuations are not mistaken for a stall. */
const work = () => emit({ kind: 'tool-use', toolUseId: `tool-${step}`, name: 'shell', summary: `step ${step++}` })
const done = () => emit({ kind: 'result', isError: false, text: 'Turn ended', costUsd: null })
/** A turn that runs the same command with the same result as the last one, so it changes nothing. */
const repeat = () => {
  const call = `repeat-${step++}`
  emit({ kind: 'tool-use', toolUseId: call, name: 'shell', summary: 'pnpm test' })
  emit({ kind: 'tool-result', toolUseId: call, isError: false, summary: '3 failing' })
}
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
  snapshot = null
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
    snapshot: async () => snapshot,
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
    // Settings saved before native goals load with them on, and Cursor's stays opt-in.
    expect(goalPreferencesSchema.parse({ providerOverrides: { codex: 'off' } }).providerOverrides).toEqual({
      codex: 'off',
      'claude-code': 'default',
      opencode: 'default',
      cursor: 'default',
    })
    for (const maxTurns of [0, -1, 1.5, 1001, Infinity])
      expect(() => goalPreferencesSchema.parse({ maxTurns })).toThrow()
  })

  it('sets a goal at the first response for open-ended or multi-part work, and not for one bounded task', () => {
    const prompt = goalInstructions(prefs.goals, null)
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
    expect(prompt).toContain('else blocked naming what you wait for')
    expect(goalInstructions({ ...prefs.goals, mode: 'manual' }, null)).toContain('explicitly requests')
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
    expect(connection.instructions).not.toContain('Ramu owns goals')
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
    expect(connection.instructions).not.toContain('Ramu owns goals')
    done()
    await tick()
    const before = prompts.length
    await service.send(manual, '/goal Fix login')
    await tick()
    expect(prompts.slice(before).join('\n')).toContain('Ramu owns goals')
    const sent = prompts.length
    done()
    await tick()
    expect(prompts.length).toBeGreaterThan(sent)
    expect(prompts.slice(sent).join('\n')).not.toContain('Ramu owns goals')
    expect(prompts.at(-1)).toContain(goalState(service.getGoal(manual)).slice(0, 20))
  })

  it("keeps the settings that shape a chat's tools and instructions until it launches again", async () => {
    service.toolConnection = () => ({ url: 'http://127.0.0.1:9/mcp', token: 't' })
    const fresh = service.start('t', { cwd: '/tmp-pinned', covers: [], additionalDirs: [] }, 'Explain login', {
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

  it('lets one goal take more turns than Settings allow, and carries on at once when its new limit leaves room', async () => {
    prefs.goals.maxTurns = 1
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    work()
    done()
    await tick()
    expect(service.getGoal(id)).toMatchObject({ status: 'turn-limit', turns: 1 })
    expect(service.setGoalTurnLimit(id, 3)).toMatchObject({ status: 'active', maxTurns: 3 })
    await tick()
    expect(service.getGoal(id)?.turns).toBe(2)
    // The agent refining its goal keeps the person's limit; Default goes back to Settings.
    service.setGoal(id, 'Implement and verify login with tests')
    expect(service.getGoal(id)?.maxTurns).toBe(3)
    expect(service.setGoalTurnLimit(id, 'default').maxTurns).toBeUndefined()
    expect(service.setGoalTurnLimit(id, null).maxTurns).toBeNull()
  })

  it('holds a continuation while the host runs as many agents as it may, and never counts it as the person asking', async () => {
    const admission = new AdmissionQueue({ pressure: () => null, running: () => 4, limit: () => 4 })
    service.admission = admission
    // The person's opening message is the turn running now; starts from it are their own request.
    expect(service.personMessageThisTurn(id, 0)).toMatchObject({ first: true })
    service.setGoal(id, 'Implement and verify login')
    done()
    expect(service.personMessageThisTurn(id, 0)).toBeNull()
    await tick()
    expect(prompts).toHaveLength(1)
    expect(admission.queued()).toEqual(['t'])
    // Its turn once given room is a continuation, not the person's: nothing it starts skips the line.
    admission.startNow('t')
    await tick()
    expect(prompts).toHaveLength(2)
    expect(service.personMessageThisTurn(id, 0)).toBeNull()
    // A report from another thread starts a turn nobody asked for either.
    done()
    await service.send(id, 'Thread finished', [], undefined, true, undefined, false, {
      kind: 'thread-report',
      taskId: 'other',
      title: 'Other',
      outcome: 'completed',
    })
    expect(service.personMessageThisTurn(id, 0)).toBeNull()
    // The person writing again is their request, until it is older than asked for.
    done()
    await service.send(id, 'Also start a thread for the docs')
    expect(service.personMessageThisTurn(id, 0)).toMatchObject({ first: false })
    expect(service.personMessageThisTurn(id, Date.now() + 1)).toBeNull()
    admission.stop()
  })

  it('continues idle unfinished work, keeps user history intact, and stops at the cap', async () => {
    prefs.goals.maxTurns = 2
    service.setGoal(id, 'Implement and verify login')
    done()
    await tick()
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('Audit the latest user instructions')
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 1 })
    work()
    done()
    await tick()
    expect(prompts).toHaveLength(3)
    work()
    done()
    await tick()
    expect(prompts).toHaveLength(3)
    expect(service.getGoal(id)).toMatchObject({ status: 'turn-limit', turns: 2 })
    expect(service.events(id).filter((e) => e.kind === 'user')).toHaveLength(1)
    service.controlGoal(id, 'resume')
    await tick()
    expect(prompts).toHaveLength(4)
  })

  it('spends no continuation while a report is still to come, and continues once none is', async () => {
    let awaiting = true
    service.awaitsReports = () => awaiting
    service.setGoal(id, 'Migrate both apps')
    done()
    await tick()
    expect(prompts).toHaveLength(1)
    // It looks again by itself: a thread the person stops sends nothing that would.
    awaiting = false
    await tick(5000)
    expect(prompts).toHaveLength(2)
  })

  it('takes no continuation while Ramu holds a merge for the thread’s checks', async () => {
    let held = true
    service.awaitsMerge = () => held
    service.setGoal(id, 'Ship the fix')
    finish()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(prompts).toHaveLength(1)
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 0 })
    held = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(prompts).toHaveLength(2)
  })

  it('records a met goal as completed at its turn limit, and takes no other report there', async () => {
    prefs.goals.maxTurns = 0
    service.setGoal(id, 'Ship the fix')
    finish()
    await vi.advanceTimersByTimeAsync(1000)
    expect(service.getGoal(id)).toMatchObject({ status: 'turn-limit' })
    await expect(service.updateGoal(id, 'active', 'more to do')).rejects.toThrow('turn limit')
    const completed = await service.updateGoal(id, 'completed', 'merged', {
      checks: [{ name: 'pnpm test', passed: true }],
      changedFiles: [],
    })
    expect(completed.status).toBe('completed')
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
    await service.updateGoal(id, 'completed', 'Implemented login; authentication tests passed', evidence)
    done()
    await tick()
    const before = prompts.length
    await service.send(id, 'test')
    await tick()
    expect(prompts.slice(before).join('\n')).not.toContain('Login works and tests pass')
    expect(goalState(service.getGoal(id))).toBe('Current goal: none')
  })

  it('counts only a request in words as an explicit goal request', () => {
    const prompt = goalInstructions(prefs.goals, null)
    expect(prompt).toContain('A greeting, a test message, a question or a single action')
    expect(prompt).not.toContain('even for a small task')
    expect(prompt).toContain('Never write a quote or a /goal the person did not send')
  })

  it('keeps a /goal objective in the person’s words and progress out of the objective', () => {
    const prompt = goalInstructions(prefs.goals, null)
    expect(prompt).toContain('without calling set_goal again')
    expect(prompt).toContain('keep progress out of it')
    expect(prompt).toContain('the next continuation starts from that reason')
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
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('Ramu goal continuation')
    expect(prompts[1]).not.toContain('FAIL')
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 1 })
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
    expect(prompts).toHaveLength(1)
    service.controlGoal(id, 'resume')
    await tick()
    expect(prompts).toHaveLength(2)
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

  it('refuses completion while a message waits, naming it so the agent knows to end the turn and read it', async () => {
    service.setGoal(id, 'Implement login')
    await service.submit(id, 'Also include logout\n\n<ramu-context>\nhidden\n</ramu-context>', 'queue')
    await expect(service.updateGoal(id, 'completed', 'Done', evidence)).rejects.toThrow(
      'A message has not reached you yet ("Also include logout"): end this turn to read it, then complete.',
    )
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
    expect(prompts).toHaveLength(3)
  })

  it('raising a reached limit preserves accounting and allows more turns', async () => {
    prefs.goals.maxTurns = 1
    service.setGoal(id, 'Login')
    done()
    await tick()
    work()
    done()
    await tick()
    expect(service.getGoal(id)).toMatchObject({ status: 'turn-limit', turns: 1 })
    prefs.goals.maxTurns = 3
    service.goalsSettingsChanged()
    await tick()
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 2 })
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

  it('turning off automatic goals rejects implicit activation but keeps explicit goals and continuation', async () => {
    service.setGoal(id, 'Login')
    prefs.goals.mode = 'manual'
    service.goalsSettingsChanged()
    done()
    await tick()
    expect(prompts).toHaveLength(2)
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 1 })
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
    expect(service.getGoal(id)?.objective).toBe('Login')
    done()
    await tick()
    done()
    await tick()
    expect(service.getGoal(id)?.turns).toBe(1)
    expect(prompts).toHaveLength(4)
  })

  it('unlimited exceeds the default cap and usage exhaustion waits, retries, and preserves the turn count', async () => {
    prefs.goals.maxTurns = null
    service.setGoal(id, 'Implement login')
    for (let n = 0; n < 12; n++) {
      work()
      done()
      await tick()
    }
    expect(service.getGoal(id)?.turns).toBe(12)
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'provider-limit', turns: 12 })
    expect(service.get(id).state).toBe('idle')
    const before = prompts.length
    await tick(59_000)
    expect(prompts).toHaveLength(before)
    await tick(1001)
    expect(prompts).toHaveLength(before + 1)
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 12 })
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
    // Completion without evidence is an error the agent can read and fix.
    const refused = await calls.get('update_goal')!({ status: 'completed', reason: 'Tests pass' })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toContain('needs evidence')
    expect(descriptions.get('update_goal')).toContain('evidence.checks')
    expect(descriptions.get('update_goal')).toContain('an answer or approval you wait for')
    expect(
      (await calls.get('update_goal')!({ status: 'completed', reason: 'Tests pass', evidence })).isError,
    ).toBeUndefined()
    expect((await calls.get('update_goal')!({ status: 'active', reason: 'Restart' })).isError).toBe(true)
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

describe('goal completion evidence', () => {
  it('rejects a completion claim with no evidence, no checks, or a failed check', async () => {
    service.setGoal(id, 'Login works')
    await expect(service.updateGoal(id, 'completed', 'All done')).rejects.toThrow('needs evidence')
    await expect(
      service.updateGoal(id, 'completed', 'All done', { checks: [], changedFiles: ['auth.ts'] }),
    ).rejects.toThrow('needs evidence')
    await expect(
      service.updateGoal(id, 'completed', 'All done', {
        checks: [
          { name: 'pnpm test', passed: true },
          { name: 'pnpm typecheck', passed: false, output: '2 errors' },
        ],
        changedFiles: [],
      }),
    ).rejects.toThrow('pnpm typecheck')
    expect(service.getGoal(id)?.status).toBe('active')
    const done = await service.updateGoal(id, 'completed', 'All done', evidence)
    // The checks decided the claim and are not kept: the goal holds only the files it named.
    expect(done).toMatchObject({ status: 'completed', evidence: { changedFiles: [] } })
    expect(done.evidence).not.toHaveProperty('checks')
  })

  it.each(['objective', 'instructions', 'pause'] as const)(
    'rejects completion when %s changes while workspace evidence is checked',
    async (change) => {
      service.setGoal(id, 'Login works', true)
      await tick(0)
      let resolve!: (value: WorkspaceSnapshot | null) => void
      service.goalProbes.snapshot = () =>
        new Promise((ready) => {
          resolve = ready
        })
      const completion = service.updateGoal(id, 'completed', 'Login passed', evidence)
      const rejected = expect(completion).rejects.toThrow('goal changed')
      if (change === 'objective') service.setGoal(id, 'Login AND logout work', true)
      if (change === 'instructions') await service.submit(id, 'Also cover logout', 'queue')
      if (change === 'pause') service.controlGoal(id, 'pause')
      resolve(null)
      await rejected
      expect(service.getGoal(id)?.status).not.toBe('completed')
    },
  )

  it('rejects a claim when a required question arrives during evidence validation', async () => {
    service.setGoal(id, 'Login works', true)
    await tick(0)
    let resolve!: (value: WorkspaceSnapshot | null) => void
    service.goalProbes.snapshot = () =>
      new Promise((ready) => {
        resolve = ready
      })
    const completion = service.updateGoal(id, 'completed', 'Done', evidence)
    const rejected = expect(completion).rejects.toThrow('goal changed')
    emit({
      kind: 'question',
      requestId: 'q1',
      questions: [{ question: 'Which login?', header: 'Login', options: [], multiSelect: false }],
    })
    resolve(null)
    await rejected
    expect(service.getGoal(id)?.status).toBe('active')
  })

  it('rejects completion when a question draft changes in place during validation', async () => {
    service.setGoal(id, 'Login works', true)
    await tick(0)
    emit({
      kind: 'question',
      requestId: 'draft-q',
      responseMode: 'message',
      questions: [{ question: 'Which account?', header: 'Account', options: [], multiSelect: false }],
    })
    emit({ kind: 'question-state', requestId: 'draft-q', drafts: { Account: 'First account' } })
    let resolve!: (value: WorkspaceSnapshot | null) => void
    service.goalProbes.snapshot = () =>
      new Promise((ready) => {
        resolve = ready
      })
    const completion = service.updateGoal(id, 'completed', 'Done', evidence)
    const rejected = expect(completion).rejects.toThrow('goal changed')
    emit({ kind: 'question-state', requestId: 'draft-q', drafts: { Account: 'Second account' } })
    resolve(null)
    await rejected
    expect(service.getGoal(id)?.status).toBe('active')
  })

  it('does not ask for evidence when the goal stays active or is blocked', async () => {
    service.setGoal(id, 'Login works')
    expect(await service.updateGoal(id, 'active', 'Two files left')).toMatchObject({ status: 'active' })
    expect(await service.updateGoal(id, 'blocked', 'Need the endpoint')).toMatchObject({ status: 'blocked' })
  })

  it('completes with changes the evidence does not name, and records them for the person to see', async () => {
    snapshot = { root: '/repo', files: { 'notes.md': 'user-draft' } }
    service.setGoal(id, 'Login works')
    await tick(0)
    snapshot = {
      root: '/repo',
      files: { 'notes.md': 'user-draft', 'src/auth.ts': 'h1', 'src/auth.test.ts': 'h2', 'other/thread.ts': 'h3' },
    }
    // Another thread editing the same checkout must not hold this goal; notes.md was dirty before and is unchanged.
    const done = await service.updateGoal(id, 'completed', 'Done', {
      ...evidence,
      changedFiles: ['/repo/src/auth.ts'],
      otherChanges: ['src/auth.test.ts'],
    })
    expect(done).toMatchObject({ status: 'completed' })
    expect(done.evidence?.unlisted).toEqual(['other/thread.ts'])
  })

  it('names nothing extra when every change is listed, by relative, absolute or directory path', async () => {
    service.setGoal(id, 'Login works')
    await tick(0)
    snapshot = { root: '/repo', files: { 'src/auth.ts': 'h1', 'src/auth.test.ts': 'h2' } }
    const done = await service.updateGoal(id, 'completed', 'Done', { ...evidence, changedFiles: ['src/'] })
    expect(done.evidence?.unlisted).toBeUndefined()
  })

  it('names a file that was already dirty and changed again during the goal', async () => {
    snapshot = { root: '/repo', files: { 'notes.md': 'v1' } }
    service.setGoal(id, 'Login works')
    await tick(0)
    snapshot = { root: '/repo', files: { 'notes.md': 'v2' } }
    expect((await service.updateGoal(id, 'completed', 'Done', evidence)).evidence?.unlisted).toEqual(['notes.md'])
  })

  it('skips the workspace check outside a git repository or when no baseline was taken', async () => {
    service.setGoal(id, 'Login works')
    await tick(0)
    snapshot = { root: '/repo', files: { 'src/auth.ts': 'h1' } }
    // The baseline was taken while the probe reported no repository, so there is nothing to compare with.
    expect(await service.updateGoal(id, 'completed', 'Done', evidence)).toMatchObject({ status: 'completed' })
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

describe('goal stall detection', () => {
  beforeEach(() => {
    prefs.goals.maxTurns = null
  })

  it('blocks after two continuations that change nothing and repeat the same tool calls', async () => {
    service.setGoal(id, 'Login works')
    for (let n = 0; n < 3; n++) {
      emit({ kind: 'tool-use', toolUseId: `t${n}`, name: 'shell', summary: 'pnpm test' })
      emit({ kind: 'tool-result', toolUseId: `t${n}`, isError: false, summary: '3 failing' })
      done()
      await tick()
    }
    expect(prompts).toHaveLength(3)
    expect(service.getGoal(id)).toMatchObject({ status: 'blocked', turns: 2 })
    expect(service.getGoal(id)?.reason).toContain('No progress')
    expect(service.getGoal(id)?.stall?.unchanged).toBe(2)
    await tick(10_000)
    expect(prompts).toHaveLength(3)
  })

  it('leaves a goal waiting after a continuation that made no tool calls, without starting another turn', async () => {
    service.setGoal(id, 'Login works')
    done()
    await tick()
    expect(prompts).toHaveLength(2)
    // The continuation only wrote text: nothing a further paid turn would build on.
    done()
    await tick(10_000)
    expect(prompts).toHaveLength(2)
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 1, stall: { idle: true } })
    expect(goalRowStatus(service.getGoal(id)!)).toEqual({ tone: 'idle', label: 'Waiting' })
    // A restart or settings change re-arms goals; a waiting one stays waiting.
    service.goalsSettingsChanged()
    await tick(10_000)
    expect(prompts).toHaveLength(2)
  })

  it('keeps continuing after continuations that made tool calls', async () => {
    service.setGoal(id, 'Login works')
    done()
    await tick()
    for (let n = 0; n < 3; n++) {
      work()
      done()
      await tick()
    }
    expect(prompts).toHaveLength(5)
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 4 })
    expect(service.getGoal(id)?.stall?.idle).toBeUndefined()
  })

  it('wakes a waiting goal when new input arrives, such as a thread report', async () => {
    service.setGoal(id, 'Login works')
    done()
    await tick()
    done()
    await tick(10_000)
    expect(prompts).toHaveLength(2)
    await service.send(id, 'Thread finished', [], undefined, true, undefined, false, {
      kind: 'thread-report',
      taskId: 'other',
      title: 'Other',
      outcome: 'completed',
    })
    expect(prompts).toHaveLength(3)
    // The report's own turn needed no tools; the goal carries on after it.
    done()
    await tick()
    expect(prompts).toHaveLength(4)
    expect(prompts[3]).toContain('Audit the latest user instructions')
    expect(service.getGoal(id)).toMatchObject({ status: 'active', turns: 2 })
    expect(service.getGoal(id)?.stall?.idle).toBeUndefined()
  })

  it('tracks bounded result content and errors without volatile tool or terminal IDs', () => {
    const trail = (id: string, text: string, isError = false) =>
      turnActivity([
        { kind: 'tool-use', toolUseId: id, name: 'shell', summary: 'migration status' },
        {
          kind: 'tool-result',
          toolUseId: id,
          isError,
          summary: 'Result',
          content: [{ type: 'terminal', terminalId: id, output: text }],
        },
      ]).tools
    expect(trail('a', '1 done')).toBe(trail('b', '1 done'))
    expect(trail('a', '1 done')).not.toBe(trail('a', '2 done'))
    expect(trail('a', '1 done')).not.toBe(trail('a', '1 done', true))
    expect(trail('a', 'x'.repeat(100_000)).length).toBeLessThan(9000)
  })

  it('keeps remote work active while identical calls return changing results', async () => {
    service.setGoal(id, 'Finish remote migration')
    for (let n = 0; n < 5; n++) {
      emit({ kind: 'tool-use', toolUseId: `t${n}`, name: 'shell', summary: 'migration status' })
      emit({ kind: 'tool-result', toolUseId: `t${n}`, isError: false, summary: `${n} batches completed` })
      done()
      await tick()
      expect(service.getGoal(id)).toMatchObject({ status: 'active', stall: { unchanged: 0 } })
    }
  })

  it('ignores changing helper results and unassociated results when parent work repeats', async () => {
    service.setGoal(id, 'Finish migration')
    for (let n = 0; n < 3; n++) {
      emit({ kind: 'tool-use', toolUseId: `t${n}`, name: 'shell', summary: 'migration status' })
      emit({ kind: 'tool-result', toolUseId: `t${n}`, isError: false, summary: '0 completed' })
      emit({ kind: 'tool-use', agentId: 'helper', toolUseId: `h${n}`, name: 'shell', summary: `step ${n}` })
      emit({ kind: 'tool-result', agentId: 'helper', toolUseId: `h${n}`, isError: false, summary: `result ${n}` })
      emit({ kind: 'tool-result', toolUseId: `orphan${n}`, isError: false, summary: `result ${n}` })
      done()
      await tick()
    }
    expect(service.getGoal(id)).toMatchObject({ status: 'blocked', stall: { unchanged: 2 } })
  })

  it('does not stall while the tool trail or the files keep changing', async () => {
    service.setGoal(id, 'Login works')
    snapshot = { root: '/repo', files: {} }
    await tick(0)
    for (let n = 0; n < 4; n++) {
      // Identical tool calls, but each turn left different files behind.
      emit({ kind: 'tool-use', toolUseId: `t${n}`, name: 'shell', summary: 'pnpm test' })
      snapshot = { root: '/repo', files: { 'a.ts': `v${n}` } }
      done()
      await tick()
    }
    for (let n = 4; n < 8; n++) {
      work()
      done()
      await tick()
    }
    expect(service.getGoal(id)?.status).toBe('active')
    expect(prompts).toHaveLength(9)
  })

  it('counts changes made before the goal began as no progress', async () => {
    snapshot = { root: '/repo', files: { 'a.ts': 'old' } }
    service.setGoal(id, 'Login works')
    await tick(0)
    for (let n = 0; n < 3; n++) {
      repeat()
      done()
      await tick()
    }
    expect(service.getGoal(id)?.status).toBe('blocked')
  })

  it('does not count a retry after a usage limit, or a user message, towards a stall', async () => {
    service.setGoal(id, 'Login works')
    repeat()
    done()
    await tick()
    expect(service.getGoal(id)?.stall).toMatchObject({ unchanged: 0 })
    repeat()
    done()
    await tick()
    expect(service.getGoal(id)?.stall).toMatchObject({ unchanged: 1 })
    // Held at a usage limit and retried twice: the goal waits, and is never blocked as stalled.
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    expect(service.getGoal(id)).toMatchObject({ status: 'paused', pausedBy: 'provider-limit' })
    await tick(60_000)
    emit({ kind: 'result', isError: true, text: 'usage_limit_reached', costUsd: null }, true)
    await tick(120_000)
    expect(service.getGoal(id)).toMatchObject({ status: 'active', stall: { unchanged: 1 } })
    // The user speaking resets the count.
    await service.submit(id, 'Also cover logout', 'queue')
    done()
    await tick()
    done()
    await tick()
    expect(service.getGoal(id)?.stall?.unchanged).toBeLessThan(2)
    expect(service.getGoal(id)?.status).toBe('active')
  })

  it('reaches the turn limit before it is called a stall', async () => {
    prefs.goals.maxTurns = 2
    service.setGoal(id, 'Login works')
    for (let n = 0; n < 4; n++) {
      repeat()
      done()
      await tick()
    }
    expect(service.getGoal(id)?.status).toBe('turn-limit')
  })

  it('starts counting again after the user resumes a blocked goal', async () => {
    service.setGoal(id, 'Login works')
    for (let n = 0; n < 3; n++) {
      repeat()
      done()
      await tick()
    }
    expect(service.getGoal(id)?.status).toBe('blocked')
    service.controlGoal(id, 'resume')
    expect(service.getGoal(id)?.stall).toBeUndefined()
    await tick()
    expect(service.getGoal(id)).toMatchObject({ status: 'active', stall: { unchanged: 0 } })
  })
})
