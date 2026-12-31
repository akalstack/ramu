import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AgentEvent,
  type AgentProvider,
  type AgentSessionState,
  type AgentSettings,
  type MessageOrigin,
  type ProviderCatalog,
} from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import { ResumeUnavailable, type AgentRunnerFactory } from '../src/agent/agentRunner'
import { followSessionsToFolder } from '../src/agent/folderFollow'
import { openDb, type Db } from '../src/db'
import type { SelectionTransition } from '../src/providers/selectionTransition'

/**
 * The handoff end to end: which provider session a thread resumes after a switch, what it is told, and what gets recorded.
 * The runner below is a scripted stand-in for a provider; it remembers every start so a test can read the prompt it got.
 */
interface Started {
  provider: AgentProvider
  model: string
  prompt: string
  resume: string | null
  cwd: string
}
let db: Db
let tmp: string
let cwd: string
let starts: Started[]
let limited: Set<AgentProvider>
let unresumable: Set<string>
let nativeIds: boolean
let transition: SelectionTransition | undefined
let stopped: number
let nativeContext: { used: number; max: number } | null
let answer = ''
/** Compactions the provider reports in each turn. */
let compactions = 0
/** Keeps the next turn running until it resolves. */
let hold: Promise<void> | null = null

const catalog: ProviderCatalog[] = (['codex', 'cursor'] as const).map((provider) => ({
  provider,
  models: [
    { provider, id: `${provider}-m`, name: provider, efforts: ['low'], defaultEffort: 'low', isDefault: true },
    {
      provider,
      id: `${provider}-next`,
      name: `${provider} next`,
      efforts: ['low'],
      defaultEffort: 'low',
      isDefault: false,
    },
  ],
}))
const scopeOf = (dir: string) => ({ cwd: dir, additionalDirs: [], covers: [dir] })
const until = async (cond: () => boolean, ms = 6000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const codex: AgentSettings = {
  ...DEFAULT_AGENT_SETTINGS,
  provider: 'codex',
  model: 'codex-m',
  access: 'full',
  autoFallback: false,
}
const cursor: AgentSettings = { ...codex, provider: 'cursor', model: 'cursor-m' }

const factory: AgentRunnerFactory = (scope, settings, emit) => {
  const run = async (prompt: string, resume: string | null) => {
    starts.push({ provider: settings.provider, model: settings.model, prompt, resume, cwd: scope.cwd })
    if (resume && unresumable.has(resume)) throw new ResumeUnavailable('gone')
    if (nativeIds)
      emit({ kind: 'init', providerSessionId: `${settings.provider}-${starts.length}`, model: 'fake', cwd })
    emit({ kind: 'state', state: 'running' })
    if (hold) await hold
    if (nativeContext) emit({ kind: 'context', ...nativeContext })
    for (let n = 0; n < compactions; n++) emit({ kind: 'compaction', state: 'completed' })
    emit({ kind: 'thinking', text: 'PRIVATE-THOUGHT', messageId: `t${starts.length}` })
    if (limited.has(settings.provider)) {
      emit({ kind: 'result', text: "You've hit your usage limit.", isError: true, costUsd: null }, true)
      return
    }
    emit({
      kind: 'text',
      text: answer || `answer from ${settings.provider} #${starts.length}`,
      messageId: `m${starts.length}`,
    })
    emit({ kind: 'result', text: 'done', isError: false, costUsd: null })
  }
  return {
    planSettingsTransition: () => transition ?? { type: 'restart-and-resume' },
    start: (prompt, resume) => run(prompt, resume),
    // A live runner keeps its provider session, so a follow-up is a plain send.
    send: (prompt) => run(prompt, null),
    steer: async () => {},
    interrupt: async () => {},
    stop: async () => {
      stopped++
    },
    replyPermission: () => {},
    replyQuestion: () => {},
  }
}
const noClaude: QueryFn = () => {
  throw new Error('unused')
}
let services: AgentService[]
const make = (models = catalog) => {
  const svc = new AgentService(db, () => {}, noClaude, factory)
  vi.spyOn(svc, 'catalog').mockResolvedValue(models)
  services.push(svc)
  return svc
}
const idle = (svc: AgentService, id: string) => svc.get(id).state === 'idle'
/** Runs a message to completion and returns the start the provider received for it. */
const say = async (svc: AgentService, id: string, text: string) => {
  const before = starts.length
  await svc.send(id, text)
  await until(() => starts.length > before && idle(svc, id))
  return starts[starts.length - 1]!
}
const settingsEvents = (svc: AgentService, id: string) =>
  svc.events(id).filter((e): e is Extract<AgentEvent, { kind: 'settings' }> => e.kind === 'settings')

/** A refused change is recorded in the thread instead of thrown back to the composer. */
const refusal = (svc: AgentService, id: string) => {
  const error = svc.events(id).findLast((e) => e.kind === 'error')
  return error?.kind === 'error' ? error.message : null
}

const smallCatalog = () =>
  catalog.map((entry) => ({
    ...entry,
    models: entry.models.map((model) => ({ ...model, contextWindow: 32_000 })),
  }))

/** Models with less room than even the shortest handoff needs. */
const tinyCatalog = () =>
  catalog.map((entry) => ({ ...entry, models: entry.models.map((model) => ({ ...model, contextWindow: 1024 })) }))

beforeEach(() => {
  db = openDb(':memory:')
  starts = []
  limited = new Set()
  unresumable = new Set()
  nativeIds = true
  transition = undefined
  stopped = 0
  nativeContext = null
  answer = ''
  compactions = 0
  hold = null
  services = []
  tmp = mkdtempSync(join(tmpdir(), 'ramu-handoff-'))
  cwd = realpathSync(tmp)
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${cwd}');
           INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);`)
})
afterEach(() => {
  for (const svc of services) svc.stopAll()
  rmSync(tmp, { recursive: true, force: true })
})

describe('what a switch carries', () => {
  it('compacts a large native session into a smaller model using the destination budget at preflight and launch', async () => {
    nativeContext = { used: 150_000, max: 200_000 }
    answer = 'old evidence '.repeat(6000)
    const svc = make(smallCatalog())
    const s = svc.start('t', scopeOf(cwd), 'remember plum and inspect the evidence', codex)
    await until(() => idle(svc, s.id))
    answer = ''
    await say(svc, s.id, 'now use those findings')
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({ handoff: true, handoffInfo: { contextWindow: 32_000 } })
    // A later catalog/telemetry change must not enlarge an already planned transfer.
    db.prepare("UPDATE model_context_windows SET context_max = 1000000 WHERE model = 'codex-next'").run()
    nativeContext = { used: 2000, max: 32_000 }
    const sent = await say(svc, s.id, 'continue on the smaller model')
    expect(sent.resume).toBeNull()
    expect(Buffer.byteLength(sent.prompt, 'utf8')).toBeLessThan(8500)
    expect(sent.prompt).toContain('remember plum and inspect the evidence')
    expect(sent.prompt).toContain('now use those findings')
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({
      handoffInfo: { mode: 'full', contextWindow: 32_000, shortened: expect.any(Number) },
    })
    expect(settingsEvents(svc, s.id).at(-1)!.handoffInfo!.shortened).toBeGreaterThan(0)
  })

  it('can resume natively on a smaller model when the current context leaves enough room', async () => {
    nativeContext = { used: 1000, max: 200_000 }
    const svc = make(smallCatalog())
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    // Outgoing usage is no longer attributed to the newly selected model.
    expect(svc.context(s.id)).toBeNull()
    const sent = await say(svc, s.id, 'continue')
    expect(sent.resume).toBe('codex-1')
    expect(sent.prompt).not.toContain('<ramu-handoff>')
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({ handoff: false })
  })

  it('uses the smaller destination budget during automatic fallback too', async () => {
    nativeContext = { used: 150_000, max: 200_000 }
    answer = 'old evidence '.repeat(6000)
    const svc = make(smallCatalog())
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: {
        ...DEFAULT_APP_PREFERENCES.fallback,
        order: [
          { id: 'a', provider: 'codex', model: 'codex-m', effort: null },
          { id: 'b', provider: 'codex', model: 'codex-next', effort: null },
          { id: 'c', provider: 'cursor', model: 'cursor-m', effort: null },
        ],
      },
    })
    svc.usage = { list: () => [], update: () => {} }
    const s = svc.start('t', scopeOf(cwd), 'remember plum', { ...codex, autoFallback: true })
    await until(() => idle(svc, s.id))
    nativeContext = null
    answer = ''
    limited.add('codex')
    await svc.send(s.id, 'continue')
    await until(() => svc.get(s.id).provider === 'cursor' && idle(svc, s.id))
    const smaller = starts.find((start) => start.model === 'codex-next')!
    expect(smaller.resume).toBeNull()
    expect(Buffer.byteLength(smaller.prompt, 'utf8')).toBeLessThan(8500)
    expect(smaller.prompt).toContain('remember plum')
    expect(settingsEvents(svc, s.id)).toContainEqual(
      expect.objectContaining({
        settings: expect.objectContaining({ model: 'codex-next' }),
        handoffInfo: expect.objectContaining({ cause: 'limit', contextWindow: 32_000 }),
      }),
    )
  })

  it('stays on the working session when a move before sending would leave no room beside the message', async () => {
    nativeContext = { used: 1000, max: 400_000 }
    const svc = make(smallCatalog())
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: {
        ...DEFAULT_APP_PREFERENCES.fallback,
        switchAt: 90,
        order: [
          { id: 'a', provider: 'codex', model: 'codex-m', effort: null },
          { id: 'b', provider: 'cursor', model: 'cursor-m', effort: null },
        ],
      },
    })
    let usedPercent = 10
    svc.usage = {
      list: () => [{ provider: 'codex', window: 'five_hour', usedPercent, status: 'ok', updatedAt: Date.now() }],
      update: () => {},
    }
    const s = svc.start('t', scopeOf(cwd), 'plan', { ...codex, autoFallback: true })
    await until(() => idle(svc, s.id))
    usedPercent = 99
    const large = `LARGE ${'x'.repeat(80_000)}`
    const stayed = await say(svc, s.id, large)
    expect(stayed).toMatchObject({ provider: 'codex', prompt: expect.stringContaining(large) })
    expect(stopped).toBe(0)
    expect(settingsEvents(svc, s.id)).toHaveLength(0)
    // A message that leaves room moves as before.
    expect((await say(svc, s.id, 'short')).provider).toBe('cursor')
  })

  it("uses a fresh handoff instead of assuming an unknown model has the outgoing model's capacity", async () => {
    nativeContext = { used: 150_000, max: 1_000_000 }
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    nativeContext = null
    const sent = await say(svc, s.id, 'continue')
    expect(sent.resume).toBeNull()
    expect(sent.prompt).toContain('remember plum')
  })

  it('preserves the live session when a tiny destination cannot fit even the required handoff', async () => {
    nativeContext = { used: 150_000, max: 200_000 }
    const svc = make(tinyCatalog())
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    expect(refusal(svc, s.id)).toMatch(/^The model change could not be applied: .*too large to carry/)
    expect(stopped).toBe(0)
    expect(svc.get(s.id).settings.model).toBe(codex.model)
    expect(svc.context(s.id)).toMatchObject({ used: 150_000, max: 200_000 })
  })

  it('remembers observed model capacity across service restarts without sharing it with another account', async () => {
    nativeContext = { used: 1000, max: 32_000 }
    const svc = make()
    const first = svc.start('t', scopeOf(cwd), 'measure small model', cursor)
    await until(() => idle(svc, first.id))
    await svc.stopAndWait(first.id)
    const restored = make()
    nativeContext = { used: 150_000, max: 200_000 }
    const s = restored.start('t', scopeOf(cwd), 'continue work', codex)
    await until(() => idle(restored, s.id))
    await restored.configure(s.id, cursor)
    expect(settingsEvents(restored, s.id).at(-1)).toMatchObject({ handoffInfo: { contextWindow: 32_000 } })
    await restored.configure(s.id, { ...cursor, accountId: 'other' })
    expect(settingsEvents(restored, s.id).at(-1)!.handoffInfo?.contextWindow).toBeUndefined()
  })

  it('resumes the same native conversation when changing models is supported', async () => {
    nativeContext = { used: 1000, max: 200_000 }
    const svc = make(
      catalog.map((entry) => ({
        ...entry,
        models: entry.models.map((model) => ({ ...model, contextWindow: 200_000 })),
      })),
    )
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    const sent = await say(svc, s.id, 'continue')
    expect(sent.resume).toBe('codex-1')
    expect(sent.prompt).not.toContain('<ramu-handoff>')
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({ handoff: false })
  })

  it('holds a model change while native sub-agents run, and applies it when they end', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    const record = (event: AgentEvent) =>
      (svc as unknown as { record(id: string, event: AgentEvent): void }).record(s.id, event)
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    record({ kind: 'agent', agentId: 'native', name: 'Explore', status: 'running' })
    await svc.configure(s.id, codex)
    expect(svc.get(s.id).settings.model).toBe('codex-next')
    expect(svc.events(s.id).findLast((e) => e.kind === 'settings-waiting')).toMatchObject({ settings: codex })
    record({ kind: 'agent', agentId: 'native', name: 'Explore', status: 'completed' })
    await until(() => svc.get(s.id).settings.model === codex.model)
    expect(svc.events(s.id).findLast((e) => e.kind === 'settings-waiting')).toMatchObject({ settings: null })
  })

  it('holds a model change while a question waits, and applies it when the turn ends', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    const { recorder } = (
      svc as unknown as { parts: { recorder: { setState(id: string, state: AgentSessionState): void } } }
    ).parts
    recorder.setState(s.id, 'needs-input')
    const next = { ...codex, model: 'codex-next' }
    await svc.configure(s.id, next)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(svc.get(s.id).settings.model).toBe(codex.model)
    expect(svc.events(s.id).findLast((e) => e.kind === 'settings-waiting')).toMatchObject({
      settings: next,
      turn: true,
    })
    recorder.setState(s.id, 'idle')
    await until(() => svc.get(s.id).settings.model === 'codex-next')
  })

  it('applies a held model change at once when asked to, and drops it when the person picks the current model', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    const record = (event: AgentEvent) =>
      (svc as unknown as { record(id: string, event: AgentEvent): void }).record(s.id, event)
    record({ kind: 'agent', agentId: 'native', name: 'Explore', status: 'running' })
    const next = { ...codex, model: 'codex-next' }
    await svc.configure(s.id, next)
    await svc.configure(s.id, codex)
    expect(svc.events(s.id).findLast((e) => e.kind === 'settings-waiting')).toMatchObject({ settings: null })
    await svc.configure(s.id, next)
    await svc.configure(s.id, next, 'now')
    expect(svc.get(s.id).settings.model).toBe('codex-next')
    expect(svc.events(s.id).findLast((e) => e.kind === 'settings-waiting')).toMatchObject({ settings: null })
  })

  it('preflights a fresh-session model change and transfers history instead of resuming', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    transition = { type: 'handoff' }
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    expect(stopped).toBe(1)
    const sent = await say(svc, s.id, 'continue')
    expect(sent.resume).toBeNull()
    expect(sent.prompt).toContain('USER: remember plum')
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({ handoff: true, handoffInfo: { mode: 'full' } })
  })

  it('leaves settings and the live conversation intact when the provider rejects a change', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'remember plum', codex)
    await until(() => idle(svc, s.id))
    transition = { type: 'reject', reason: 'Model switching is unavailable' }
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    expect(refusal(svc, s.id)).toContain('Model switching is unavailable')
    expect(stopped).toBe(0)
    expect(svc.get(s.id).settings.model).toBe(codex.model)
    expect(settingsEvents(svc, s.id)).toHaveLength(0)
    await say(svc, s.id, 'continue')
    expect(stopped).toBe(0)
  })

  it('refuses a same-provider fresh-session change before stopping when its history cannot fit', async () => {
    const svc = make(tinyCatalog())
    const s = svc.start('t', scopeOf(cwd), 'x'.repeat(150_000), codex)
    await until(() => idle(svc, s.id))
    transition = { type: 'handoff' }
    await svc.configure(s.id, { ...codex, model: 'codex-next' })
    expect(refusal(svc, s.id)).toMatch(/^The model change could not be applied: .*too large to carry/)
    expect(stopped).toBe(0)
    expect(svc.get(s.id).settings.model).toBe(codex.model)
    expect(settingsEvents(svc, s.id)).toHaveLength(0)
  })

  it('skips a rejected same-provider fallback before stopping its runner', async () => {
    const svc = make()
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: {
        ...DEFAULT_APP_PREFERENCES.fallback,
        order: [
          { id: 'a', provider: 'codex', model: 'codex-m', effort: null },
          { id: 'b', provider: 'codex', model: 'codex-next', effort: null },
          { id: 'c', provider: 'cursor', model: 'cursor-m', effort: null },
        ],
      },
    })
    svc.usage = { list: () => [], update: () => {} }
    const s = svc.start('t', scopeOf(cwd), 'seed', { ...codex, autoFallback: true })
    await until(() => idle(svc, s.id))
    transition = { type: 'reject', reason: 'Model switching is unavailable' }
    limited.add('codex')
    await svc.send(s.id, 'keep going')
    await until(() => svc.get(s.id).provider === 'cursor' && idle(svc, s.id))
    expect(starts.some((start) => start.model === 'codex-next')).toBe(false)
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({ handoff: true, settings: { provider: 'cursor' } })
  })

  it('sends a cause-specific handoff in a <ramu-handoff> block, separate from the next request', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'plan the migration', codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, cursor)
    const sent = await say(svc, s.id, 'now do step one')
    expect(sent.resume).toBeNull()
    expect(sent.prompt).toMatch(/^<ramu-handoff>/)
    expect(sent.prompt).toContain('</ramu-handoff>\n\nNext request: now do step one')
    expect(sent.prompt).toContain('USER: plan the migration')
    expect(sent.prompt).toContain('switched models')
    expect(sent.prompt).not.toContain('PRIVATE-THOUGHT')
  })

  it('records what was carried on the settings event that asked for it, in place', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'plan the migration', codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, cursor)
    const marker = settingsEvents(svc, s.id).at(-1)!
    expect(marker.handoffInfo).toEqual({ cause: 'switch', mode: 'full', from: 'codex', fromSeq: 1 })
    await say(svc, s.id, 'continue')
    expect(settingsEvents(svc, s.id)).toHaveLength(1)
    const carried = settingsEvents(svc, s.id)[0]!.handoffInfo!
    expect(carried).toMatchObject({ cause: 'switch', mode: 'full', from: 'codex', fromSeq: 1, omitted: 0 })
    expect(carried.toSeq).toBeGreaterThan(2)
    expect(carried.chars).toBeGreaterThan(100)
  })

  it('names the limit as the cause when a provider hits one, and keeps the goal in the state block without guidance', async () => {
    const svc = make()
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: {
        ...DEFAULT_APP_PREFERENCES.fallback,
        order: [
          { id: 'a', provider: 'codex', model: 'codex-m', effort: null },
          { id: 'b', provider: 'cursor', model: 'cursor-m', effort: null },
        ],
      },
    })
    svc.usage = { list: () => [], update: () => {} }
    const s = svc.start('t', scopeOf(cwd), 'seed', { ...codex, autoFallback: true })
    await until(() => idle(svc, s.id))
    svc.setGoal(s.id, 'Ship the release notes', true)
    limited.add('codex')
    await svc.send(s.id, 'keep going')
    await until(() => svc.get(s.id).provider === 'cursor' && starts.at(-1)?.provider === 'cursor')
    const sent = starts.at(-1)!
    expect(sent.prompt).toContain('hit a usage limit')
    // This thread has no guidance connection here, so the goal travels in the handoff itself.
    expect(sent.prompt).toContain('Ship the release notes')
    expect(settingsEvents(svc, s.id).at(-1)?.handoffInfo).toMatchObject({ cause: 'limit', from: 'codex' })
  })

  it('names the MCP connector connections the fallback destination lacks on the settings event, and only then', async () => {
    const svc = make()
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: {
        ...DEFAULT_APP_PREFERENCES.fallback,
        order: [
          { id: 'a', provider: 'codex', model: 'codex-m', effort: null },
          { id: 'b', provider: 'cursor', model: 'cursor-m', effort: null },
        ],
      },
    })
    svc.usage = { list: () => [], update: () => {} }
    const checked: string[] = []
    svc.mcpDestination = async (_session, settings) => {
      checked.push(settings.provider)
      return [{ name: 'Tracker', status: 'approval-needed' }]
    }
    const s = svc.start('t', scopeOf(cwd), 'seed', { ...codex, autoFallback: true })
    await until(() => idle(svc, s.id))
    limited.add('codex')
    await svc.send(s.id, 'keep going')
    await until(() => svc.get(s.id).provider === 'cursor' && starts.at(-1)?.provider === 'cursor')
    expect(checked).toEqual(['cursor'])
    expect(settingsEvents(svc, s.id).at(-1)?.mcpAttention).toEqual([{ name: 'Tracker', status: 'approval-needed' }])
  })

  it('carries the goal through guidance, not twice, when the provider receives guidance', async () => {
    const svc = make()
    svc.toolConnection = () => ({ url: 'http://127.0.0.1:1', token: 't' })
    const s = svc.start('t', scopeOf(cwd), 'seed', codex)
    await until(() => idle(svc, s.id))
    svc.setGoal(s.id, 'Ship the release notes', true)
    await svc.configure(s.id, cursor)
    const sent = await say(svc, s.id, 'go on')
    const first = sent.prompt.indexOf('Ship the release notes')
    expect(first).toBeGreaterThan(-1)
    // The guidance block names the goal; the state block must not repeat it for a provider that already has it.
    expect(sent.prompt.slice(first + 1)).not.toContain('Ship the release notes\n')
  })
})

describe('a hardening: a launch without a native session always carries the conversation', () => {
  it('hands the earlier conversation to a provider that never reported a session id', async () => {
    nativeIds = false
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'remember the word plum', codex)
    await until(() => idle(svc, s.id))
    await svc.stopAndWait(s.id)
    const sent = await say(svc, s.id, 'what was the word?')
    expect(sent.resume).toBeNull()
    expect(sent.prompt).toContain('remember the word plum')
    expect(sent.prompt).toContain('</ramu-handoff>\n\nNext request: what was the word?')
    // Nothing had asked for it, so the launch says so on a settings row of its own.
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({ handoff: true, handoffInfo: { mode: 'full' } })
  })

  it('a brand new thread gets no handoff', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'first message', codex)
    await until(() => idle(svc, s.id))
    expect(starts[0]!.prompt).toBe('first message')
    expect(settingsEvents(svc, s.id)).toHaveLength(0)
  })
})

describe('a returning provider', () => {
  const roundTrip = async (svc: AgentService) => {
    const s = svc.start('t', scopeOf(cwd), 'ALPHA plan the work', codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, cursor)
    await say(svc, s.id, 'BRAVO do the cursor part')
    await svc.configure(s.id, codex)
    return s
  }

  it('resumes its own session and gets only what it missed', async () => {
    const svc = make()
    const s = await roundTrip(svc)
    const sent = await say(svc, s.id, 'CHARLIE and back')
    expect(sent.provider).toBe('codex')
    expect(sent.resume).toBe('codex-1')
    expect(sent.prompt).toContain('continuing your own earlier session')
    expect(sent.prompt).toContain('BRAVO do the cursor part')
    // Codex already saw the first request in its own session.
    expect(sent.prompt).not.toContain('ALPHA plan the work')
    const info = settingsEvents(svc, s.id).at(-1)!.handoffInfo!
    expect(info).toMatchObject({ mode: 'delta', cause: 'switch', from: 'cursor' })
    expect(info.fromSeq).toBeGreaterThan(2)
    expect(info.toSeq).toBeGreaterThanOrEqual(info.fromSeq!)
  })

  it('falls back to a full handoff when the provider cannot resume its session', async () => {
    const svc = make()
    const s = await roundTrip(svc)
    unresumable.add('codex-1')
    const before = starts.length
    await svc.send(s.id, 'CHARLIE and back')
    await until(() => starts.length === before + 2 && idle(svc, s.id))
    const [failedResume, full] = starts.slice(before)
    expect(failedResume).toMatchObject({ provider: 'codex', resume: 'codex-1' })
    expect(full!.resume).toBeNull()
    expect(full!.prompt).toContain('ALPHA plan the work')
    expect(full!.prompt).toContain('could not resume your saved session')
    // The session that cannot be resumed is forgotten, so the next switch back does not try it again.
    const row = db
      .prepare("SELECT 1 FROM session_provider_sessions WHERE session_id = ? AND provider = 'codex'")
      .get(s.id)
    expect(row).toBeUndefined()
  })

  it('never resumes a session that still remembers rewound turns', async () => {
    const svc = make()
    const s = await roundTrip(svc)
    await svc.stopAndWait(s.id)
    const user = svc
      .changes(s.id, 0, 0)
      .events.find((e) => e.event.kind === 'user' && e.event.text.startsWith('BRAVO'))!
    await svc.rewind(s.id, user.seq)
    expect(db.prepare('SELECT COUNT(*) AS n FROM session_provider_sessions WHERE session_id = ?').get(s.id)).toEqual({
      n: 0,
    })
    const sent = await say(svc, s.id, 'DELTA after the rewind')
    expect(sent.resume).toBeNull()
    expect(sent.prompt).toContain('ALPHA plan the work')
    expect(sent.prompt).not.toContain('BRAVO do the cursor part')
    expect(sent.prompt).toContain('rewound')
  })
})

describe('moving a thread into another folder', () => {
  it('works in the new folder with a fresh provider session that is handed the conversation', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'ALPHA plan the work', codex)
    await until(() => idle(svc, s.id))
    const moved = realpathSync(mkdtempSync(join(tmp, 'project-')))
    await svc.relocate(s.id, scopeOf(moved), 'Moved into the new project shop')
    expect(svc.get(s.id)).toMatchObject({ cwd: moved, covers: [moved], state: 'idle' })
    expect(db.prepare('SELECT COUNT(*) AS n FROM session_provider_sessions WHERE session_id = ?').get(s.id)).toEqual({
      n: 0,
    })
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({
      reason: 'Moved into the new project shop',
      handoffInfo: { cause: 'move' },
    })
    const sent = await say(svc, s.id, 'DELTA build it here')
    expect(sent.resume).toBeNull()
    expect(sent.prompt).toContain('ALPHA plan the work')
    expect(sent.prompt).toContain('moved into a new repository folder')
  })
})

describe('changing the folder of a thread', () => {
  const folder = (name: string) => realpathSync(mkdtempSync(join(tmp, name)))

  it('goes on in the new folder on the same provider session, which is told where it works now', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'ALPHA plan the work', codex)
    await until(() => idle(svc, s.id))
    const to = folder('other-')
    expect(await svc.changeFolder(s.id, () => ({ ...scopeOf(to), branch: 'feat/other' }))).toBe(true)
    expect(svc.get(s.id)).toMatchObject({ cwd: to, covers: [to], state: 'idle' })
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({
      movedTo: to,
      movedBranch: 'feat/other',
      handoffInfo: { cause: 'move' },
    })
    const sent = await say(svc, s.id, 'BRAVO go on here')
    expect(sent).toMatchObject({ cwd: to, resume: 'codex-1' })
    expect(sent.prompt).toContain('which is now your working directory')
    // It has the conversation already, so none of it is sent again.
    expect(sent.prompt).toContain('everything before that is already in your session')
    // Told once, and the line in the conversation still names the folder.
    expect((await say(svc, s.id, 'CHARLIE and on')).prompt).not.toContain('<ramu-handoff>')
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({ movedTo: to })
  })

  it('hands the conversation over when the provider has no session to go on with there', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'ALPHA plan the work', codex)
    await until(() => idle(svc, s.id))
    unresumable.add('codex-1')
    const to = folder('other-')
    await svc.changeFolder(s.id, () => scopeOf(to))
    const sent = await say(svc, s.id, 'BRAVO go on here')
    expect(sent).toMatchObject({ cwd: to, resume: null })
    expect(sent.prompt).toContain('ALPHA plan the work')
  })

  it('changes nothing while its agent works, or when the folder cannot be used', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'ALPHA', codex)
    await until(() => idle(svc, s.id))
    const place = vi.fn(() => scopeOf(folder('other-')))
    db.prepare("UPDATE agent_sessions SET state = 'running' WHERE id = ?").run(s.id)
    expect(await svc.changeFolder(s.id, place)).toBe(false)
    expect(place).not.toHaveBeenCalled()
    db.prepare("UPDATE agent_sessions SET state = 'idle' WHERE id = ?").run(s.id)
    await expect(
      svc.changeFolder(s.id, () => {
        throw new Error('gone')
      }),
    ).rejects.toThrow('gone')
    expect(svc.get(s.id).cwd).toBe(cwd)
    expect(await say(svc, s.id, 'BRAVO still here')).toMatchObject({ cwd, resume: 'codex-1' })
  })

  it('moves before a message queued behind the turn goes out', async () => {
    const svc = make()
    let finish = () => {}
    hold = new Promise((resolve) => (finish = resolve))
    const s = svc.start('t', scopeOf(cwd), 'ALPHA', codex)
    await until(() => svc.get(s.id).state === 'running')
    const to = folder('other-')
    svc.folderDue = (id) =>
      svc.get(id).cwd === to ? null : svc.changeFolder(id, () => scopeOf(to)).then(() => undefined)
    expect(await svc.submit(s.id, 'BRAVO in the new folder', 'queue')).toBe('queued')
    finish()
    await until(() => starts.some((start) => start.prompt.includes('BRAVO')) && idle(svc, s.id))
    expect(starts.find((start) => start.prompt.includes('BRAVO'))!.cwd).toBe(to)
  })
})

describe('following a renamed chat folder', () => {
  const rename = (from: string, name: string) => () => {
    const to = join(tmp, name)
    renameSync(from, to)
    return { realTo: realpathSync(to) }
  }

  it('starts the next turn in the new folder on the same provider session, with nothing handed over', async () => {
    const svc = make()
    const folder = realpathSync(mkdtempSync(join(tmp, 'New chat ')))
    const s = svc.start('t', scopeOf(folder), 'ALPHA plan the trip', codex)
    await until(() => idle(svc, s.id))
    const before = stopped
    const moved = await svc.followFolder('t', folder, rename(folder, 'Plan the trip'))
    const to = moved!.realTo
    // The resting process closed so the next turn starts where the folder is now.
    expect(stopped).toBe(before + 1)
    expect(svc.get(s.id)).toMatchObject({ cwd: to, covers: [to], state: 'idle' })
    const sent = await say(svc, s.id, 'BRAVO book the hotel')
    expect(sent).toMatchObject({ cwd: to, resume: 'codex-1' })
    expect(sent.prompt).not.toContain('<ramu-handoff>')
    expect(settingsEvents(svc, s.id)).toEqual([])
  })

  it('changes nothing while a turn runs or a message waits to go', async () => {
    const svc = make()
    const folder = realpathSync(mkdtempSync(join(tmp, 'New chat ')))
    const s = svc.start('t', scopeOf(folder), 'ALPHA', codex)
    const move = vi.fn(rename(folder, 'Plan'))
    await until(() => idle(svc, s.id))
    for (const state of ['running', 'needs-input'] as const) {
      db.prepare('UPDATE agent_sessions SET state = ? WHERE id = ?').run(state, s.id)
      expect(await svc.followFolder('t', folder, move)).toBeNull()
    }
    expect(move).not.toHaveBeenCalled()
    expect(svc.get(s.id).cwd).toBe(folder)
  })

  it('hands the conversation over when the provider cannot carry its session to the new folder', async () => {
    const svc = make()
    const folder = realpathSync(mkdtempSync(join(tmp, 'New chat ')))
    const s = svc.start('t', scopeOf(folder), 'ALPHA plan the trip', codex)
    await until(() => idle(svc, s.id))
    // The resting process closes first, as a rename does; this provider cannot carry its session.
    expect(await svc.followFolder('t', folder, () => null)).toBeNull()
    const { realTo } = rename(folder, 'Plan the trip')()
    followSessionsToFolder(db, 't', folder, realTo, () => false)
    expect(db.prepare('SELECT COUNT(*) AS n FROM session_provider_sessions WHERE session_id = ?').get(s.id)).toEqual({
      n: 0,
    })
    const sent = await say(svc, s.id, 'BRAVO book the hotel')
    expect(sent).toMatchObject({ cwd: realTo, resume: null })
    expect(sent.prompt).toContain('ALPHA plan the trip')
  })
})

describe('a thread whose folder is gone', () => {
  it('says so in plain words, whether its agent rests or closed, and goes on once the folder is back', async () => {
    const svc = make()
    const folder = realpathSync(mkdtempSync(join(tmp, 'work ')))
    const s = svc.start('t', scopeOf(folder), 'ALPHA', codex)
    await until(() => idle(svc, s.id))
    rmSync(folder, { recursive: true })
    const errors = () => svc.events(s.id).flatMap((event) => (event.kind === 'error' ? [event.message] : []))
    await svc.send(s.id, 'BRAVO')
    expect(svc.get(s.id).state).toBe('failed')
    await svc.stopAndWait(s.id)
    await svc.send(s.id, 'CHARLIE')
    expect(errors()).toHaveLength(2)
    for (const message of errors()) expect(message).toContain(`The folder this thread works in is gone: ${folder}.`)
    mkdirSync(folder)
    expect(await say(svc, s.id, 'DELTA')).toMatchObject({ cwd: folder })
  })

  it('makes its worktree again on the next message, says so in one line, and sends the message once', async () => {
    const svc = make()
    const folder = realpathSync(mkdtempSync(join(tmp, 'work ')))
    const s = svc.start('t', scopeOf(folder), 'ALPHA', codex)
    await until(() => idle(svc, s.id))
    svc.restoreFolder = async () => {
      mkdirSync(folder)
      return [{ repoName: 'site', branch: 'ramu/booking', kept: [] }]
    }
    for (const [stop, text] of [
      [false, 'BRAVO'],
      [true, 'CHARLIE'],
    ] as const) {
      if (stop) await svc.stopAndWait(s.id)
      rmSync(folder, { recursive: true })
      const before = svc.events(s.id).length
      expect(await say(svc, s.id, text)).toMatchObject({ cwd: folder, resume: expect.any(String) })
      const added = svc.events(s.id).slice(before)
      expect(added.filter((event) => event.kind === 'user')).toHaveLength(1)
      expect(added.filter((event) => event.kind === 'worktree-restored')).toHaveLength(1)
      expect(added.filter((event) => event.kind === 'error')).toHaveLength(0)
    }
  })

  it('says why it could not be made again, and stays stopped when the person stops it meanwhile', async () => {
    const svc = make()
    const folder = realpathSync(mkdtempSync(join(tmp, 'work ')))
    const s = svc.start('t', scopeOf(folder), 'ALPHA', codex)
    await until(() => idle(svc, s.id))
    rmSync(folder, { recursive: true })
    svc.restoreFolder = async () => {
      throw new Error('The folder this thread works in is gone: the branch ramu/booking is no longer in site.')
    }
    await svc.send(s.id, 'BRAVO')
    expect(svc.get(s.id).state).toBe('failed')
    expect(svc.events(s.id).at(-2)).toMatchObject({ kind: 'error', message: expect.stringContaining('ramu/booking') })

    const ran = starts.length
    let restore = () => {}
    svc.restoreFolder = () =>
      new Promise((resolve) => {
        restore = () => {
          mkdirSync(folder)
          resolve([{ repoName: 'site', branch: 'ramu/booking', kept: [] }])
        }
      })
    const sent = svc.send(s.id, 'CHARLIE')
    await until(() => svc.get(s.id).state === 'starting')
    await svc.interrupt(s.id)
    restore()
    await sent
    expect(svc.get(s.id).state).toBe('stopped')
    expect(starts).toHaveLength(ran)
  })

  it('goes on in its own folder when only another repository’s cannot be made again, and asks once', async () => {
    const svc = make()
    const folder = realpathSync(mkdtempSync(join(tmp, 'work ')))
    const s = svc.start('t', scopeOf(folder), 'ALPHA', codex)
    await until(() => idle(svc, s.id))
    svc.worktreeMissing = () => true
    svc.restoreFolder = vi.fn(async () => {
      throw new Error('gone')
    })
    await say(svc, s.id, 'BRAVO')
    await say(svc, s.id, 'CHARLIE')
    expect(svc.restoreFolder).toHaveBeenCalledOnce()
    expect(svc.events(s.id).some((event) => event.kind === 'error')).toBe(false)
  })
})

describe('a thread that has compacted many times', () => {
  it('continues in a fresh session seeded with a summary, once, and keeps its history', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'ALPHA always run the tests at low concurrency', codex)
    await until(() => idle(svc, s.id))
    await say(svc, s.id, 'BRAVO second request')
    compactions = 4
    await say(svc, s.id, 'CHARLIE third request')
    compactions = 0
    const before = stopped
    const sent = await say(svc, s.id, 'DELTA next request')
    // The idle provider process closed and the turn started a new session, not a resumed one.
    expect(stopped).toBe(before + 1)
    expect(sent.resume).toBeNull()
    expect(sent.prompt).toContain('compacted many times')
    // The person's standing instruction from the start reaches it through the summary.
    expect(sent.prompt).toContain("The person's messages")
    expect(sent.prompt).toContain('ALPHA always run the tests at low concurrency')
    expect(sent.prompt).toContain('DELTA next request')
    expect(settingsEvents(svc, s.id).at(-1)).toMatchObject({
      reason: 'Continued in a fresh session',
      handoffInfo: { cause: 'continued', mode: 'full' },
    })
    // The transcript keeps every earlier message.
    expect(svc.events(s.id).filter((e) => e.kind === 'user')).toHaveLength(4)
    // The count starts over in the new session: the next turn resumes it.
    const next = await say(svc, s.id, 'ECHO after that')
    expect(next.prompt).not.toContain('compacted many times')
    expect(settingsEvents(svc, s.id).filter((e) => e.handoffInfo?.cause === 'continued')).toHaveLength(1)
  })

  it('leaves a thread with fewer compactions to compact as before', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'ALPHA plan', codex)
    await until(() => idle(svc, s.id))
    compactions = 3
    await say(svc, s.id, 'BRAVO next')
    compactions = 0
    const sent = await say(svc, s.id, 'CHARLIE next')
    expect(sent.prompt).not.toContain('compacted many times')
    expect(settingsEvents(svc, s.id).some((e) => e.handoffInfo?.cause === 'continued')).toBe(false)
  })
})

describe('a conversation that does not fit whole', () => {
  const huge = 'x'.repeat(130_000)

  it('is shortened for a model switch, saying what was left out', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), huge, codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, cursor)
    expect(svc.get(s.id).provider).toBe('cursor')
    const sent = await say(svc, s.id, 'carry on')
    expect(sent.provider).toBe('cursor')
    expect(Buffer.byteLength(sent.prompt, 'utf8')).toBeLessThan(33_000)
    expect(sent.prompt).toMatch(/characters left out here to fit\. Read event 1 whole/)
    expect(sent.prompt).toContain('Next request: carry on')
  })

  it('refuses a model with no room for any handoff before changing anything', async () => {
    const svc = make(tinyCatalog())
    const s = svc.start('t', scopeOf(cwd), huge, codex)
    await until(() => idle(svc, s.id))
    await svc.configure(s.id, cursor)
    expect(refusal(svc, s.id)).toMatch(/too large to carry to Grok Build/)
    expect(svc.get(s.id).provider).toBe('codex')
    expect(settingsEvents(svc, s.id)).toHaveLength(0)
    expect(starts).toHaveLength(1)
  })

  it('still switches when an old message carries a large attachment, since only the attachment is collapsed', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), `review this\n\n<ramu-context>\n${huge}\n</ramu-context>`, codex)
    await until(() => idle(svc, s.id))
    await say(svc, s.id, 'and then?')
    await svc.configure(s.id, cursor)
    const sent = await say(svc, s.id, 'continue')
    expect(sent.provider).toBe('cursor')
    expect(sent.prompt).toContain('USER: review this')
    expect(sent.prompt).toContain('[attached context omitted:')
    expect(sent.prompt).not.toContain('xxxxxxxxxx')
    expect(sent.prompt.length).toBeLessThan(120_000)
  })

  it('holds a thread at its limit with the reason when no other model has room for any handoff', async () => {
    const svc = make(tinyCatalog())
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: {
        ...DEFAULT_APP_PREFERENCES.fallback,
        order: [
          { id: 'a', provider: 'codex', model: 'codex-m', effort: null },
          { id: 'b', provider: 'cursor', model: 'cursor-m', effort: null },
        ],
      },
    })
    svc.usage = { list: () => [], update: () => {} }
    const s = svc.start('t', scopeOf(cwd), huge, { ...codex, autoFallback: true })
    await until(() => idle(svc, s.id))
    limited.add('codex')
    await svc.send(s.id, 'next')
    await until(() => !!svc.providerWait(s.id))
    expect(starts.every((entry) => entry.provider === 'codex')).toBe(true)
    expect(svc.providerWait(s.id)?.reason).toMatch(/too large to carry to Grok Build/)
    expect(svc.get(s.id).state).toBe('idle')
    expect(svc.get(s.id).provider).toBe('codex')
  })

  it('is shortened after a rewind or a lost session', async () => {
    nativeIds = false
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), huge, codex)
    await until(() => idle(svc, s.id))
    await svc.stopAndWait(s.id)
    const lost = await say(svc, s.id, 'again')
    expect(lost.resume).toBeNull()
    expect(lost.prompt).toContain('Next request: again')
    const again = svc.changes(s.id, 0, 0).events.find((e) => e.event.kind === 'user' && e.event.text === 'again')!
    await svc.rewind(s.id, again.seq)
    const rewound = await say(svc, s.id, 'instead')
    expect(rewound.prompt).toContain('rewound')
    expect(rewound.prompt).toContain('Next request: instead')
    expect(refusal(svc, s.id)).toBeNull()
  })

  it('gives a message sent as its session is found lost only once', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'ALPHA plan', codex)
    await until(() => idle(svc, s.id))
    await svc.stopAndWait(s.id)
    unresumable.add('codex-1')
    await svc.send(s.id, 'BRAVO-ONCE do it')
    await until(() => starts.length === 3 && idle(svc, s.id))
    expect(starts[2]!.prompt).toContain('ALPHA plan')
    expect(starts[2]!.prompt.split('BRAVO-ONCE')).toHaveLength(2)
    expect(svc.events(s.id).filter((e) => e.kind === 'user')).toHaveLength(2)
  })
})

describe('a fresh session Ramu starts by itself', () => {
  const FROM: MessageOrigin = { kind: 'thread-message', taskId: 'parent', title: 'Parent' }
  const script = (n: number) => `python3 - <<'E'\n${`edit ${n};`.repeat(2000)}`
  /** A thread due to continue fresh whose newest turn ran shell commands with scripts of about 15 KB each. */
  const longThread = async (window = 400_000) => {
    nativeContext = { used: window * 0.5, max: window }
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'ALPHA the first request', codex)
    await until(() => idle(svc, s.id))
    compactions = 4
    await say(svc, s.id, 'BRAVO the long work')
    compactions = 0
    for (let n = 0; n < 12; n++)
      svc['record'](s.id, {
        kind: 'agent',
        agentId: `c${n}`,
        name: script(n),
        summary: script(n),
        status: 'completed',
        taskType: 'local_bash',
      })
    return { svc, id: s.id }
  }
  const delivered = (text: string) => starts.filter((start) => start.prompt.includes(text)).length
  const recorded = (svc: AgentService, id: string, text: string) =>
    svc.events(id).filter((e) => e.kind === 'user' && e.text.includes(text)).length

  it('fits after a turn of long shell scripts, and gives it the waiting message once', async () => {
    const { svc, id } = await longThread()
    expect(await svc.submit(id, 'CHARLIE from the other thread', 'queue', [], undefined, false, FROM)).toBe('started')
    await until(() => starts.length === 3 && idle(svc, id))
    expect(refusal(svc, id)).toBeNull()
    expect(starts[2]!.resume).toBeNull()
    expect(starts[2]!.prompt).toContain('compacted many times')
    expect(Buffer.byteLength(starts[2]!.prompt, 'utf8')).toBeLessThan(101_000)
    expect(delivered('CHARLIE')).toBe(1)
    expect(recorded(svc, id, 'CHARLIE')).toBe(1)
    expect(svc.queued(id)).toHaveLength(0)
  })

  it('stays in the working session when nothing fits beside the message', async () => {
    const { svc, id } = await longThread(32_000)
    const before = stopped
    const message = `DELTA ${'d'.repeat(60_000)}`
    await svc.submit(id, message, 'queue', [], undefined, true)
    await until(() => starts.length === 3 && idle(svc, id))
    expect(stopped).toBe(before)
    // The live session got the message itself, with no handoff and no line saying it started over.
    expect(starts[2]!.prompt).not.toContain('<ramu-handoff>')
    expect(starts[2]!.prompt).toContain(message)
    expect(settingsEvents(svc, id)).toHaveLength(0)
    expect(refusal(svc, id)).toBeNull()
    // The next message that leaves room starts fresh.
    const next = await say(svc, id, 'ECHO short')
    expect(next.prompt).toContain('compacted many times')
  })

  it('goes on with the next message after an older version stopped there', async () => {
    const { svc, id } = await longThread()
    await svc.stopAndWait(id)
    db.prepare('UPDATE agent_sessions SET provider_session_id = NULL WHERE id = ?').run(id)
    const settings = svc.get(id).settings
    svc['record'](id, {
      kind: 'settings',
      settings,
      reason: 'Continued in a fresh session',
      handoff: true,
      previous: settings,
      handoffInfo: { cause: 'continued', mode: 'full', from: 'codex', fromSeq: 1 },
    })
    svc['record'](id, { kind: 'user', text: 'LOST by the error', from: FROM })
    svc['record'](id, { kind: 'error', message: 'The conversation is too large to carry to Claude in one handoff.' })
    db.prepare("UPDATE agent_sessions SET state = 'failed' WHERE id = ?").run(id)
    const sent = await say(svc, id, 'go on')
    expect(sent.prompt).toContain('USER: LOST by the error')
    expect(sent.prompt).toContain('Next request: go on')
  })

  it('carries the last exchanges and marks its own event after old rows were cleared', async () => {
    const { svc, id } = await longThread()
    // What clearing old tool details does: numbers keep their gaps.
    db.prepare(
      "DELETE FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') IN ('thinking', 'init', 'state')",
    ).run(id)
    const sent = await say(svc, id, 'GOLF next')
    expect(sent.prompt).toContain('USER: ALPHA the first request')
    expect(sent.prompt).toContain('USER: BRAVO the long work')
    expect(settingsEvents(svc, id)).toMatchObject([{ handoffInfo: { cause: 'continued', toSeq: expect.any(Number) } }])
    expect(recorded(svc, id, 'GOLF')).toBe(1)
    // Nothing else was written over.
    expect(svc.events(id).filter((e) => e.kind === 'agent')).toHaveLength(12)
    expect(svc.events(id).filter((e) => e.kind === 'user')).toHaveLength(3)
    expect(svc.events(id).filter((e) => e.kind === 'text')).toHaveLength(3)
  })

  it('lets a later short message past one too large to start a session with, and gives each once', async () => {
    nativeIds = false
    const { svc, id } = await longThread(32_000)
    await svc.stopAndWait(id)
    const count = starts.length
    const large = `HOTEL ${'h'.repeat(80_000)}`
    await svc.submit(id, large, 'queue', [], undefined, false, FROM)
    expect(svc.get(id).state).toBe('failed')
    await svc.submit(id, 'INDIA short', 'queue', [], undefined, true)
    await until(() => starts.length === count + 2 && idle(svc, id))
    expect(starts[count]!.prompt).toContain('Next request: INDIA short')
    expect(starts[count + 1]!.prompt).toContain(large)
    expect(recorded(svc, id, 'HOTEL')).toBe(1)
    expect(recorded(svc, id, 'INDIA')).toBe(1)
    expect(svc.queued(id)).toHaveLength(0)
  })

  it('sends nothing past a message the person is editing', async () => {
    nativeIds = false
    const { svc, id } = await longThread(32_000)
    await svc.stopAndWait(id)
    const count = starts.length
    await svc.submit(id, `NOVEMBER ${'n'.repeat(80_000)}`, 'queue', [], undefined, true)
    const edited = { id: 'edited', text: 'OSCAR', held: true }
    svc['updateQueue'](id, [...svc.queued(id), edited, { id: 'later', text: 'PAPA' }], true)
    svc.resumeQueue(id)
    await until(() => svc.queuePaused(id))
    expect(starts).toHaveLength(count)
    expect(svc.queued(id).map((message) => message.text.split(' ')[0])).toEqual(['NOVEMBER', 'OSCAR', 'PAPA'])
  })

  it('holds the queue, each message once, when none of several can go out', async () => {
    nativeIds = false
    const { svc, id } = await longThread(32_000)
    await svc.stopAndWait(id)
    const count = starts.length
    for (const name of ['JULIET', 'KILO', 'LIMA'])
      await svc.submit(id, `${name} ${'j'.repeat(80_000)}`, 'queue', [], undefined, true)
    await until(() => svc.queuePaused(id) && svc.get(id).state === 'failed' && svc.queued(id).length === 3)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(starts).toHaveLength(count)
    const order = () => svc.queued(id).map((message) => message.text.split(' ')[0])
    expect(order()).toEqual(['JULIET', 'KILO', 'LIMA'])
    // A short one goes first; the others follow in the order they were sent.
    await svc.submit(id, 'MIKE', 'queue', [], undefined, true)
    await until(() => starts.length === count + 4 && idle(svc, id))
    const sent = svc.events(id).flatMap((e) => (e.kind === 'user' ? [e.text.split(' ')[0]] : []))
    expect(sent.slice(-4)).toEqual(['MIKE', 'JULIET', 'KILO', 'LIMA'])
  })

  it('keeps a message no session can take waiting, for a person and for another thread', async () => {
    for (const from of [undefined, FROM]) {
      nativeIds = false
      const { svc, id } = await longThread(32_000)
      await svc.stopAndWait(id)
      const count = starts.length
      const message = `FOXTROT ${'f'.repeat(80_000)}`
      expect(await svc.submit(id, message, 'queue', [], undefined, !from, from)).toBe('queued')
      expect(starts).toHaveLength(count)
      expect(svc.get(id).state).toBe('failed')
      expect(refusal(svc, id)).toMatch(/This message is too large.*waits in the queue/)
      expect(recorded(svc, id, 'FOXTROT')).toBe(0)
      expect(svc.queued(id)).toMatchObject([{ text: message, ...(from ? { from } : {}) }])
      expect(svc.queuePaused(id)).toBe(true)
      // Shortened in the queue, it goes out once.
      const waiting = svc.queued(id)[0]!
      svc.holdQueued(id, waiting.id, true)
      svc.editQueued(id, waiting.id, 'FOXTROT short')
      svc.resumeQueue(id)
      await until(() => starts.length === count + 1 && idle(svc, id))
      expect(starts.at(-1)!.prompt.split('FOXTROT')).toHaveLength(2)
      expect(recorded(svc, id, 'FOXTROT')).toBe(1)
      expect(svc.queued(id)).toHaveLength(0)
      svc.stopAll()
      starts = []
      db.exec('DELETE FROM agent_events; DELETE FROM agent_sessions')
    }
  })
})
