import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AgentSettings,
  type AppPreferences,
  type ParkedThread,
  type ProviderCatalog,
} from '@ramu/shared/types'
import type { BulkModelChangeResult, BulkModelItemRequest } from '@ramu/shared/chat/bulkModelChange'
import { AgentService, type QueryFn } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { openDb, type Db } from '../src/db'
import { registerAgentHandlers } from '../src/ipc/handlers/agent'
import { KeyedLock } from '../src/ipc/keyedLock'
import type { HandlerContext } from '../src/ipc/types'

let db: Db
let tmp: string
let cwd: string
let releases: (() => void)[]
let prefs: AppPreferences
let prevFakeAgent: string | undefined

const catalogs: ProviderCatalog[] = [
  {
    provider: 'codex',
    models: [
      {
        provider: 'codex',
        id: 'codex-m',
        name: 'Codex M',
        efforts: ['low', 'medium'],
        defaultEffort: 'low',
        isDefault: true,
      },
      {
        provider: 'codex',
        id: 'codex-pro',
        name: 'Codex Pro',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        isDefault: false,
      },
    ],
  },
  {
    provider: 'cursor',
    models: [
      {
        provider: 'cursor',
        id: 'cursor-m',
        name: 'Cursor M',
        efforts: ['low', 'medium'],
        defaultEffort: 'low',
        isDefault: true,
      },
    ],
  },
]

const scopeOf = (dir: string) => ({ cwd: dir, additionalDirs: [], covers: [dir] })
const until = async (cond: () => boolean, ms = 5000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('agent.configureBulk server RPC', () => {
  let svc: AgentService
  let tasks: Map<string, { id: string; status: string; doneAt?: number | null }>
  let parked: Map<string, ParkedThread>
  let callerIsViewer: boolean
  let savePreferences: ReturnType<typeof vi.fn>

  const makeHandler = () => {
    const ctx = {
      host: {
        callerIsViewer: () => callerIsViewer,
      },
      lock: new KeyedLock(),
      workspace: {
        getTask: (id: string) => {
          const found = tasks.get(id)
          if (!found) throw new Error(`Unknown task ${id}`)
          return found
        },
        setDone: vi.fn(),
        agentScope: () => scopeOf(cwd),
      },
      agents: svc,
      threads: {
        parked: (id: string) => parked.get(id) ?? null,
        editParked: (id: string, edit: { settings?: AgentSettings }) => {
          const entry = parked.get(id)!
          const updated: ParkedThread = { ...entry, settings: edit.settings ?? entry.settings }
          parked.set(id, updated)
          return updated
        },
      },
      loadPreferences: () => prefs,
      savePreferences,
    } as unknown as HandlerContext
    return registerAgentHandlers(ctx)['agent.configureBulk']!.run as (
      items: BulkModelItemRequest[],
    ) => Promise<BulkModelChangeResult>
  }

  beforeEach(() => {
    prevFakeAgent = process.env.RAMU_FAKE_AGENT
    process.env.RAMU_FAKE_AGENT = '1'
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-bulk-model-')))
    cwd = tmp
    db = openDb(join(tmp, 'ramu.db'))
    releases = []
    callerIsViewer = false
    savePreferences = vi.fn()
    tasks = new Map()
    parked = new Map()
    prefs = {
      ...DEFAULT_APP_PREFERENCES,
      providerBinaries: {
        ...DEFAULT_APP_PREFERENCES.providerBinaries,
        codex: {
          binary: '',
          enabled: true,
          defaultAccountEnabled: true,
          accounts: [
            { id: 'work', name: 'Work', enabled: true },
            { id: 'off-acc', name: 'Off', enabled: false },
          ],
        },
        cursor: {
          binary: '',
          enabled: true,
          defaultAccountEnabled: true,
          accounts: [{ id: 'cursor-only', name: 'Cursor only', enabled: true }],
        },
        opencode: { binary: '', enabled: false },
      },
    }

    const factory: AgentRunnerFactory = (_scope, settings, emit) => {
      let releaseOwn: (() => void) | null = null
      return {
        planSettingsTransition: () => ({ type: 'restart-and-resume' }),
        start: async (prompt: string) => {
          emit({ kind: 'state', state: 'running' })
          if (prompt.includes('[hold]')) {
            await new Promise<void>((resolve) => {
              releaseOwn = resolve
              releases.push(resolve)
            })
          }
          emit({
            kind: 'text',
            text: `reply from ${settings.provider}:${settings.model}`,
            messageId: `m-${Date.now()}`,
          })
          emit({
            kind: 'result',
            text: `reply from ${settings.provider}:${settings.model}`,
            isError: false,
            costUsd: null,
          })
        },
        send: async () => {},
        steer: async () => {},
        interrupt: async () => {},
        stop: async () => {
          releaseOwn?.()
          releaseOwn = null
        },
        replyPermission: () => {},
        replyQuestion: () => {},
      }
    }
    const noClaude: QueryFn = () => {
      throw new Error('unused')
    }

    svc = new AgentService(db, () => {}, noClaude, factory)
    svc.preferences = () => prefs
    vi.spyOn(svc, 'catalog').mockResolvedValue(catalogs)
    db.prepare('INSERT INTO projects (id, name, root, created_at) VALUES (?, ?, ?, ?)').run('proj', 'Proj', cwd, 1)
  })

  afterEach(async () => {
    for (const release of releases.splice(0)) release()
    await svc.stopAll()
    db.close()
    rmSync(tmp, { recursive: true, force: true })
    if (prevFakeAgent === undefined) delete process.env.RAMU_FAKE_AGENT
    else process.env.RAMU_FAKE_AGENT = prevFakeAgent
  })

  const addTask = (id: string, status: string, doneAt?: number) => {
    tasks.set(id, { id, status, ...(doneAt ? { doneAt } : {}) })
    db.prepare(
      'INSERT INTO tasks (id, project_id, title, mode, workspace_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, 'proj', id, 'current', null, status, 1)
  }

  it('applies to idle and parked items, defers running turns without interrupting them, skips invalid items, and supports per-item undo without altering global defaults', async () => {
    const idleSettings: AgentSettings = {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'codex',
      model: 'codex-m',
      effort: 'low',
      access: 'edits',
      autoFallback: false,
    }
    const runningSettings: AgentSettings = {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'cursor',
      model: 'cursor-m',
      effort: 'low',
      access: 'auto',
      autoFallback: true,
    }

    addTask('idle-task', 'idle')
    addTask('running-task', 'running')
    addTask('parked-task', 'idle')
    addTask('archived-task', 'archived')
    addTask('empty-task', 'idle')
    addTask('done-task', 'idle', 5)
    parked.set('parked-task', {
      prompt: 'Wait for room',
      settings: runningSettings,
      messages: [],
      waiting: { kind: 'room', position: 1 },
    })

    const idleSession = await svc.start('idle-task', scopeOf(cwd), 'hello', idleSettings)
    await until(() => svc.get(idleSession.id).state === 'idle')

    const doneSession = await svc.start('done-task', scopeOf(cwd), 'hello', idleSettings)
    await until(() => svc.get(doneSession.id).state === 'idle')

    const runningSession = await svc.start('running-task', scopeOf(cwd), '[hold] working', runningSettings)
    await until(() => svc.get(runningSession.id).state === 'running')

    const run = makeHandler()
    const target = { provider: 'codex' as const, model: 'codex-pro', effort: 'high' as const, accountId: 'work' }
    // Every item carries its own target: the parked start moves somewhere else than the others.
    const parkedTarget = { provider: 'codex' as const, model: 'codex-m', effort: 'medium' as const }
    const { results } = await run([
      { taskId: 'idle-task', choice: target },
      { taskId: 'running-task', choice: target },
      { taskId: 'parked-task', choice: parkedTarget },
      { taskId: 'archived-task', choice: target },
      { taskId: 'empty-task', choice: target },
      { taskId: 'missing-task', choice: target },
      // An older client may still send a done thread; the host leaves it as it finished.
      { taskId: 'done-task', choice: target },
    ])

    expect(results.map((r) => [r.taskId, r.status, r.deferred ?? false, r.reason])).toEqual([
      ['idle-task', 'applied', false, undefined],
      ['running-task', 'applied', true, undefined],
      ['parked-task', 'applied', false, undefined],
      ['archived-task', 'skipped', false, 'archived'],
      ['empty-task', 'skipped', false, 'no-session'],
      ['missing-task', 'skipped', false, 'not-found'],
      ['done-task', 'skipped', false, 'done'],
    ])
    expect(svc.get(doneSession.id).settings).toMatchObject({ provider: 'codex', model: 'codex-m', effort: 'low' })

    // Idle thread updated right away and preserved its own access & autoFallback.
    expect(svc.get(idleSession.id).settings).toMatchObject({
      provider: 'codex',
      model: 'codex-pro',
      effort: 'high',
      accountId: 'work',
      access: 'edits',
      autoFallback: false,
    })

    // Running thread was NOT interrupted mid-turn: still running on cursor-m, with settings-waiting recorded.
    expect(svc.get(runningSession.id).state).toBe('running')
    expect(svc.get(runningSession.id).settings.provider).toBe('cursor')
    expect(svc.events(runningSession.id).findLast((e) => e.kind === 'settings-waiting')).toMatchObject({
      kind: 'settings-waiting',
      turn: true,
      settings: { provider: 'codex', model: 'codex-pro', effort: 'high', accountId: 'work' },
    })

    // Parked thread's starting settings took its own target, not the others'.
    expect(parked.get('parked-task')!.settings).toMatchObject({
      provider: 'codex',
      model: 'codex-m',
      effort: 'medium',
      access: 'auto',
    })
    expect(parked.get('parked-task')!.settings.accountId).toBeUndefined()

    // Settings defaults were never modified.
    expect(savePreferences).not.toHaveBeenCalled()

    // Undo while running-task is STILL running: restores idle-task & parked-task and cancels running-task's waiting switch.
    const undoItems: BulkModelItemRequest[] = results
      .filter((r) => r.status === 'applied' && r.previous)
      .map((r) => ({ taskId: r.taskId, choice: r.previous! }))
    const undo = await run(undoItems)
    expect(undo.results.every((r) => r.status === 'applied')).toBe(true)
    expect(svc.get(idleSession.id).settings).toMatchObject({ provider: 'codex', model: 'codex-m', effort: 'low' })
    expect(parked.get('parked-task')!.settings).toMatchObject({ provider: 'cursor', model: 'cursor-m', effort: 'low' })
    // The pending waiting change on the running thread was cleared cleanly.
    expect(svc.events(runningSession.id).findLast((e) => e.kind === 'settings-waiting')).toMatchObject({
      kind: 'settings-waiting',
      settings: null,
    })

    // Re-apply while running, then finish the turn -> deferred change applies automatically when turn ends!
    await run([{ taskId: 'running-task', choice: target }])
    for (const release of releases.splice(0)) release()
    await until(() => svc.get(runningSession.id).settings.model === 'codex-pro')
    expect(svc.get(runningSession.id).settings).toMatchObject({
      provider: 'codex',
      model: 'codex-pro',
      effort: 'high',
      accountId: 'work',
    })
  })

  it('skips disabled providers, logins belonging to another provider, disabled accounts, and unchanged items', async () => {
    const startSettings: AgentSettings = {
      ...DEFAULT_AGENT_SETTINGS,
      provider: 'codex',
      model: 'codex-m',
      effort: 'low',
    }
    addTask('t1', 'idle')
    const s = await svc.start('t1', scopeOf(cwd), 'hi', startSettings)
    await until(() => svc.get(s.id).state === 'idle')

    const run = makeHandler()
    const { results } = await run([
      // Disabled provider
      { taskId: 't1', choice: { provider: 'opencode', model: 'oc', effort: null } },
      // Login belonging to cursor applied to codex
      { taskId: 't1', choice: { provider: 'codex', model: 'codex-pro', effort: 'high', accountId: 'cursor-only' } },
      // Disabled login on codex
      { taskId: 't1', choice: { provider: 'codex', model: 'codex-pro', effort: 'high', accountId: 'off-acc' } },
      // Same model and login (unchanged)
      { taskId: 't1', choice: { provider: 'codex', model: 'codex-m', effort: 'low' } },
    ])

    expect(results.map((r) => [r.status, r.reason])).toEqual([
      ['skipped', 'provider-disabled'],
      ['skipped', 'account-mismatch'],
      ['skipped', 'account-disabled'],
      ['skipped', 'unchanged'],
    ])
    // Thread remained untouched and no error events were written to its transcript.
    expect(svc.get(s.id).settings.model).toBe('codex-m')
    expect(svc.events(s.id).some((e) => e.kind === 'error')).toBe(false)
  })

  it('refuses viewer-role devices', async () => {
    callerIsViewer = true
    const run = makeHandler()
    await expect(
      run([{ taskId: 't1', choice: { provider: 'codex', model: 'codex-pro', effort: 'high' } }]),
    ).rejects.toThrow(/view-only/i)
  })
})
