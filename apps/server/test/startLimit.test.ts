import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AgentProvider,
  type AgentSettings,
  type AppPreferences,
  type FallbackStep,
  type ProviderCatalog,
  type UsageReading,
} from '@ramu/shared/types'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { AgentService } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import type { CatalogService } from '../src/agent/catalogService'
import { openDb, type Db } from '../src/db'
import { configureProviderBinaries } from '../src/providers/providerBinaries'
import { UsageService } from '../src/providers/usage'

const BRIEF = 'Fix the cart rounding.\n\nKeep the tests green.'
const catalogs: ProviderCatalog[] = AGENT_PROVIDERS.map((provider) => ({
  provider,
  models: [{ provider, id: 'main', name: 'Main', isDefault: true, efforts: ['high'], defaultEffort: 'high' }],
}))
const settings = (provider: AgentProvider, extra: Partial<AgentSettings> = {}): AgentSettings => ({
  ...DEFAULT_AGENT_SETTINGS,
  provider,
  model: 'main',
  accountId: 'default',
  effort: 'high',
  autoFallback: true,
  ...extra,
})
const row = (provider: AgentProvider): FallbackStep => ({ id: provider, provider, model: 'main', effort: 'high' })
const RESET = Date.now() + 3_600_000
const full = (provider: AgentProvider, accountId = 'default'): UsageReading => ({
  provider,
  ...(accountId !== 'default' ? { accountId } : {}),
  window: 'five_hour',
  usedPercent: 100,
  status: 'limited',
  source: 'notice',
  updatedAt: Date.now(),
  resetsAt: RESET,
})
// Claude Code keeps its own SDK loop; the others share the runner this test scripts.
const RUNNERS = ['codex', 'opencode', 'cursor', 'antigravity'] as const
const after = (provider: AgentProvider) => RUNNERS[(RUNNERS.indexOf(provider as 'codex') + 1) % RUNNERS.length]!

let db: Db
let cwd: string
let service: AgentService
let usage: UsageService
let prefs: AppPreferences
let keys: Set<string>
let starts: { provider: AgentProvider; accountId?: string; prompt: string; resume: string | null }[]
/** Logins (`provider:account`) that refuse whatever is sent, and what they did first. */
let refuses: Map<string, 'nothing' | 'worked'>

const until = async (done: () => boolean) => {
  for (let i = 0; i < 500 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
  expect(done()).toBe(true)
}
const factory: AgentRunnerFactory = (_scope, chosen, emit) => {
  const run = async (prompt: string, resume: string | null) => {
    starts.push({ provider: chosen.provider, accountId: chosen.accountId, prompt, resume })
    emit({ kind: 'init', providerSessionId: `native-${starts.length}`, model: 'main', cwd })
    emit({ kind: 'state', state: 'running' })
    const refusal = refuses.get(`${chosen.provider}:${chosen.accountId ?? 'default'}`)
    if (refusal === 'worked') emit({ kind: 'text', text: 'I read the cart and changed the rounding helper.' })
    if (refusal) {
      emit({ kind: 'result', text: "You've hit your usage limit.", isError: true, costUsd: null }, true)
      return
    }
    emit({ kind: 'text', text: 'Fixed the rounding in the cart total.' })
    emit({ kind: 'result', text: 'done', isError: false, costUsd: null })
  }
  return {
    start: run,
    send: (prompt) => run(prompt, null),
    steer: async () => {},
    interrupt: async () => {},
    stop: async () => {},
    replyPermission: () => {},
    replyQuestion: () => {},
  }
}
const begin = (chosen: AgentSettings) =>
  service.startReviewed('t', { cwd, additionalDirs: [], covers: [cwd] }, BRIEF, chosen)
const order = (...providers: AgentProvider[]) => {
  prefs = { ...prefs, fallback: { ...prefs.fallback, order: providers.map(row) } }
}
const agentStarted = () =>
  db.exec(
    "INSERT INTO thread_links (id, group_id, source_task_id, target_task_id, depth, created_at) VALUES ('l', 'g', 'chat', 't', 1, 0)",
  )

beforeEach(() => {
  db = openDb(':memory:')
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-start-limit-')))
  db.exec(`INSERT INTO projects (id,name,created_at) VALUES ('p','P',0);
    INSERT INTO tasks (id,project_id,title,mode,status,created_at) VALUES ('t','p','T','current','idle',0);`)
  starts = []
  refuses = new Map()
  keys = new Set()
  prefs = {
    ...DEFAULT_APP_PREFERENCES,
    providerBinaries: Object.fromEntries(
      AGENT_PROVIDERS.map((provider) => [
        provider,
        { binary: '', accountId: 'default', accounts: [{ id: 'work', name: 'Work' }] },
      ]),
    ),
  }
  configureProviderBinaries(prefs.providerBinaries)
  usage = new UsageService(
    () => [],
    () => {},
    () => {},
  )
  service = new AgentService(
    db,
    () => {},
    () => {
      throw new Error('Not used')
    },
    factory,
  )
  vi.spyOn(service, 'catalog').mockResolvedValue(catalogs)
  const models = (service as unknown as { parts: { catalogs: CatalogService } }).parts.catalogs
  vi.spyOn(models, 'knownCatalogs').mockReturnValue(catalogs)
  // Another login's models are read from its CLI, which this test has none of.
  vi.spyOn(models, 'validateSettings').mockImplementation((chosen) => models.validateLaunch(chosen))
  service.preferences = () => prefs
  service.usage = usage
  service.apiKeyLogins = () => keys
  service.signedOutLogins = () => new Set()
})
afterEach(() => {
  service.stopAll()
  configureProviderBinaries({})
  db.close()
  rmSync(cwd, { recursive: true, force: true })
})

it.each(RUNNERS)(
  '%s: a login that fills up while the thread waits in line is found out just before it starts',
  async (provider) => {
    order(provider, after(provider))
    expect(service.startLimit(settings(provider), 't')).toBeNull()
    usage.update([full(provider)])
    // It moves by itself when it starts, so nothing is asked of the person.
    expect(service.startLimit(settings(provider), 't')).toBeNull()
    const session = await begin(settings(provider))
    await until(() => service.get(session.id).state === 'idle')
    expect(starts).toEqual([expect.objectContaining({ provider: after(provider) })])
    expect(starts[0]!.prompt).toContain(BRIEF)
    expect(service.startMove('t', service.get(session.id).settings)).toMatchObject({
      from: { provider, accountId: 'default' },
      to: { provider: after(provider) },
      limit: { window: 'five_hour' },
    })
  },
)

it.each(RUNNERS)(
  '%s: a thread refused before it did anything starts over elsewhere, brief intact',
  async (provider) => {
    order(provider, after(provider))
    refuses.set(`${provider}:default`, 'nothing')
    const session = await begin(settings(provider))
    await until(() => starts.length === 2 && service.get(session.id).state === 'idle')
    expect(starts[1]).toMatchObject({ provider: after(provider), resume: null })
    expect(starts[1]!.prompt).toBe(starts[0]!.prompt)
    const moved = service.events(session.id).filter((event) => event.kind === 'settings')
    expect(moved).toEqual([expect.objectContaining({ limitMove: true, handoff: false })])
    expect(service.startMove('t', service.get(session.id).settings)).toMatchObject({
      to: { provider: after(provider) },
    })
  },
)

it('a thread that already replied carries its conversation, and says nothing about its start', async () => {
  order('codex', 'cursor')
  refuses.set('codex:default', 'worked')
  const session = await begin(settings('codex'))
  await until(() => starts.length === 2 && service.get(session.id).state === 'idle')
  expect(starts[1]!.prompt).toContain('<ramu-handoff')
  expect(service.startMove('t', service.get(session.id).settings)).toBeNull()
})

it('moves a started thread only to providers the person allows for them', async () => {
  agentStarted()
  order('codex', 'opencode', 'cursor')
  prefs = { ...prefs, startedThreads: { providers: ['codex', 'cursor'] } } as AppPreferences
  usage.update([full('codex')])
  const session = await begin(settings('codex'))
  await until(() => service.get(session.id).state === 'idle')
  expect(starts.map((start) => start.provider)).toEqual(['cursor'])
})

it.each(['codex', 'opencode'] as const)(
  '%s: another subscription login is offered, never taken, until the person moves the thread',
  async (provider) => {
    order(provider)
    usage.update([full(provider)])
    refuses.set(`${provider}:default`, 'nothing')
    const offered = {
      on: { provider, model: 'main', accountId: 'default' },
      until: RESET,
      moveTo: { accountId: 'work' },
    }
    expect(service.startLimit(settings(provider), 't')).toMatchObject(offered)

    const session = await begin(settings(provider))
    await until(() => !!service.providerWait(session.id))
    expect(starts.every((start) => start.accountId === 'default')).toBe(true)
    expect(service.unsent(session.id)).toMatchObject({ text: expect.stringContaining(BRIEF) })
    expect(service.startLimit(settings(provider), 't', { held: { retryAt: null } })).toMatchObject(offered)

    await service.configureForBulk(session.id, settings(provider, { accountId: 'work' }))
    await until(() => service.get(session.id).state === 'idle' && !service.providerWait(session.id))
    expect(starts.at(-1)).toMatchObject({ provider, accountId: 'work', resume: null })
    expect(starts.at(-1)!.prompt).toBe(starts[0]!.prompt)
  },
)

it('takes another login by itself when it runs on an API key', async () => {
  order('codex')
  usage.update([full('codex')])
  keys.add('codex:work')
  expect(service.startLimit(settings('codex'), 't')).toBeNull()
  const session = await begin(settings('codex'))
  await until(() => service.get(session.id).state === 'idle')
  expect(starts).toEqual([expect.objectContaining({ provider: 'codex', accountId: 'work' })])
})

it('waits on its model when the person chose to wait, and offers the login its chat is on first', async () => {
  order('codex', 'cursor')
  prefs.providerBinaries.codex!.accounts!.push({ id: 'team', name: 'Team' })
  usage.update([full('codex')])
  const waits = settings('codex', { autoFallback: false })
  expect(service.startLimit(waits, 't')).toMatchObject({ moveTo: { provider: 'codex', accountId: 'work' } })
  expect(service.startLimit(waits, 't', { prefer: 'team' })).toMatchObject({
    moveTo: { provider: 'codex', accountId: 'team' },
  })
  usage.update([full('codex', 'team')])
  expect(service.startLimit(waits, 't', { prefer: 'team' })).toMatchObject({
    moveTo: { provider: 'codex', accountId: 'work' },
  })
})

it('skips logins that are off or signed out, for a move and for a row of the order alike', async () => {
  order('codex', 'cursor')
  usage.update([full('codex')])
  prefs.providerBinaries.codex!.accounts![0]!.enabled = false
  service.signedOutLogins = () => new Set(['cursor:default'])
  // Ramu takes no other subscription login on the row's provider, but the person may.
  expect(service.startLimit(settings('codex'), 't')).toMatchObject({
    moveTo: { provider: 'cursor', accountId: 'work' },
  })
  service.signedOutLogins = () => new Set(['cursor:default', 'cursor:work'])
  const limit = service.startLimit(settings('codex'), 't')
  expect(limit).toMatchObject({ until: RESET, limit: { window: 'five_hour' }, noFallback: 'signed-out' })
  expect(limit).not.toHaveProperty('moveTo')
})

it('says why no fallback takes over', () => {
  prefs.providerBinaries.codex!.accounts = []
  const why = (extra: Partial<AgentSettings> = {}) => service.startLimit(settings('codex', extra), 't')?.noFallback
  usage.update([full('codex'), full('cursor')])
  order('codex', 'cursor')
  expect(why()).toBe('limited')
  order('codex')
  expect(why()).toBe('empty')
  prefs.fallback.order = []
  expect(why()).toBe('empty')
  // What the person chose for a limit comes before whatever the order holds.
  expect(why({ autoFallback: false })).toBe('wait')
  expect(why({ autoFallback: false, autoResume: false })).toBe('stop')

  usage.update([{ ...full('cursor'), usedPercent: 0, status: 'ok' }])
  prefs.providerBinaries.cursor = {
    binary: '',
    accounts: [
      { id: 'work', name: 'Work' },
      { id: 'old', name: 'Old', enabled: false },
    ],
  }
  const pinned = (accountId: string) => {
    prefs = { ...prefs, fallback: { ...prefs.fallback, order: [row('codex'), { ...row('cursor'), accountId }] } }
  }
  pinned('work')
  expect(why()).toBe('subscription')
  pinned('old')
  expect(why()).toBe('off')
  service.signedOutLogins = () => new Set(['cursor:default'])
  pinned('default')
  expect(why()).toBe('signed-out')
  service.signedOutLogins = () => new Set()
  // A row with room takes it, so nothing is left to explain.
  expect(service.startLimit(settings('codex'), 't')).toBeNull()
  prefs = { ...prefs, fallback: { ...prefs.fallback, order: [row('codex'), { ...row('cursor'), model: 'gone' }] } }
  expect(why()).toBe('unavailable')
})

it('says so when the only fallback is on a provider kept off for started threads', () => {
  prefs.providerBinaries.codex!.accounts = []
  order('codex', 'cursor')
  usage.update([full('codex')])
  agentStarted()
  prefs = { ...prefs, startedThreads: { ...prefs.startedThreads, providers: ['codex'] } } as AppPreferences
  expect(service.startLimit(settings('codex'), 't')).toMatchObject({ noFallback: 'not-allowed' })
  // One with work done may still move there.
  expect(service.startLimit(settings('codex'), 't', { held: { retryAt: null }, begun: true })).not.toHaveProperty(
    'noFallback',
  )
})

it('a held thread that has not begun goes as soon as a row it may use has room', async () => {
  prefs.providerBinaries.codex!.accounts = []
  order('codex')
  usage.update([full('codex')])
  refuses.set('codex:default', 'nothing')
  const session = await begin(settings('codex'))
  await until(() => !!service.providerWait(session.id))
  const waits = (
    service as unknown as { parts: { providerWaits: { check(id: string, c: ProviderCatalog[]): unknown } } }
  ).parts.providerWaits
  expect(waits.check(session.id, catalogs)).toBeTypeOf('number')
  order('codex', 'cursor')
  expect(waits.check(session.id, catalogs)).toBe('go')
})

it('offers a chat held at a limit the best place with room, and nothing while it is not held', async () => {
  order('codex', 'cursor')
  usage.update([full('codex')])
  refuses.set('codex:default', 'worked')
  const waits = settings('codex', { autoFallback: false })
  const session = await begin(waits)
  await until(() => !!service.providerWait(session.id))
  expect(await service.nextRoute(session.id)).toMatchObject({
    state: 'stays',
    choice: { provider: 'codex', model: 'main', accountId: 'work' },
    noFallback: 'wait',
  })
  // With its other login full too, the next row of the order.
  usage.update([full('codex'), full('codex', 'work')])
  expect((await service.nextRoute(session.id)).choice).toMatchObject({ provider: 'cursor', accountId: 'default' })
  expect(await service.configureForBulk(session.id, settings('cursor'))).toMatchObject({
    changed: true,
    previous: { provider: 'codex' },
    applied: { provider: 'cursor' },
  })
  await until(() => service.get(session.id).state === 'idle' && !service.providerWait(session.id))
  expect(starts.at(-1)).toMatchObject({ provider: 'cursor' })
  expect(await service.nextRoute(session.id)).not.toHaveProperty('choice')
  expect(await service.nextRoute(session.id)).not.toHaveProperty('noFallback')
})

it('opens a project’s conversation with why it was started, above its first message', () => {
  const repositories = [
    { id: 'r', name: 'ramu' },
    { id: 'a', name: 'account' },
  ]
  service.recordProjectChosen('t', repositories)
  const session = service.openIdle('t', { cwd, additionalDirs: [], covers: [] } as never, settings('codex'))
  expect(service.eventsOfKinds(session.id, ['project-chosen'])).toMatchObject([
    { kind: 'project-chosen', repositories },
  ])
  // Another conversation in the same thread later does not say it again.
  expect(
    service.eventsOfKinds(
      service.openIdle('t', { cwd, additionalDirs: [], covers: [] } as never, settings('codex')).id,
      ['project-chosen'],
    ),
  ).toEqual([])
})
