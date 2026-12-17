import { expect, it } from 'vitest'
import { providerSpare, routeModel, taskSize } from '../src/modelRouting'
import {
  allowedProviders,
  cheaperModelsOnly,
  modelSize,
  orchestrationAllows,
  startedThreadRules,
  switchAllowedProvider,
} from '../src/startedThreads'
import type { AgentModel, ProviderCatalog, UsageReading } from '../src/types'

const model = (provider: AgentModel['provider'], id: string, name = id): AgentModel => ({
  provider,
  id,
  name,
  efforts: ['low', 'medium', 'high'],
  defaultEffort: 'medium',
  isDefault: false,
})
const catalogs: ProviderCatalog[] = [
  {
    provider: 'claude-code',
    models: [
      model('claude-code', 'opus', 'Opus 5.5'),
      model('claude-code', 'sonnet', 'Sonnet 5.5'),
      model('claude-code', 'haiku', 'Haiku 5.5'),
    ],
  },
  {
    provider: 'codex',
    models: [model('codex', 'gpt-6-luna', 'GPT-6-Luna'), model('codex', 'gpt-6-mini', 'GPT-6 mini')],
  },
]
const now = 1_000_000_000
const reading = (
  provider: AgentModel['provider'],
  usedPercent: number,
  hoursLeft: number,
  status: UsageReading['status'] = 'ok',
): UsageReading => ({
  provider,
  window: 'five_hour',
  usedPercent,
  resetsAt: now + hoursLeft * 3_600_000,
  status,
  updatedAt: now,
})

it('sizes the work from the brief', () => {
  expect(taskSize('Design the sync protocol for offline edits')).toBe('strong')
  expect(taskSize('Debug why the login test is flaky')).toBe('strong')
  expect(taskSize('Rename the dueDate field in the docs')).toBe('small')
  expect(taskSize('Add a dueDate column to the tasks table and show it in the list')).toBe('mid')
  expect(taskSize(`Rename it. ${'x'.repeat(5000)}`)).toBe('strong')
})

it('reads a model’s tier from its family name', () => {
  expect(modelSize({ id: 'opus', name: 'Opus 5.5' })).toBe('strong')
  expect(modelSize({ id: 'haiku', name: 'Haiku 5.5' })).toBe('small')
  expect(modelSize({ id: 'gpt-6-mini', name: 'GPT-6 mini' })).toBe('small')
  for (const [id, name, size] of [
    ['fable-5.2', 'Fable 5.2', 'strong'],
    ['mythos-5.2', 'Mythos 5.2', 'strong'],
    ['sonnet-5.5', 'Sonnet 5.5', 'mid'],
    ['gpt-6-astra', 'GPT-6 Astra', 'strong'],
    ['gpt-6.2-sol', 'GPT-6.2-Sol', 'mid'],
    ['gpt-6.1-terra', 'GPT-6.1-Terra', 'mid'],
    ['gpt-6-luna', 'GPT-6-Luna', 'small'],
    ['gemini-4-carbon', 'Gemini 4 Carbon', 'strong'],
    ['gemini-4-neon', 'Gemini 4 Neon', 'strong'],
    ['gemini-pro-orchestrator-argon', 'Orchestrator (Argon)', 'strong'],
    ['gemini-4-hydrogen', 'Gemini 4 Hydrogen', 'mid'],
    ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', 'small'],
    ['minimax-m3', 'MiniMax M3', 'mid'],
  ] as const)
    expect(modelSize({ id, name }), name).toBe(size)
})

it('measures room against the pace that would last until the reset', () => {
  expect(providerSpare([], 'codex', now)).toBeNull()
  // 2 of 5 hours left: 40% left would be on pace.
  expect(providerSpare([reading('codex', 30, 2)], 'codex', now)).toBe(30)
  expect(providerSpare([reading('codex', 80, 2)], 'codex', now)).toBe(-20)
  expect(providerSpare([reading('codex', 99, 2, 'limited')], 'codex', now)).toBe(-Infinity)
})

it('sizes the model on the starter’s provider and moves only for clearly more room', () => {
  expect(routeModel(catalogs, [], 'small', 'claude-code', { switchProviders: 'room', now })).toMatchObject({
    model: { id: 'haiku' },
    effort: 'low',
    why: 'size',
  })
  const tight = [reading('claude-code', 85, 2), reading('codex', 10, 2)]
  expect(routeModel(catalogs, tight, 'mid', 'claude-code', { switchProviders: 'room', now })).toMatchObject({
    model: { id: 'gpt-6-luna' },
    why: 'room',
  })
  expect(routeModel(catalogs, tight, 'mid', 'claude-code', { switchProviders: 'limit', now })?.model.id).toBe('sonnet')
  // A plan at its limit gives way even when balancing is off.
  const limited = [reading('claude-code', 100, 2, 'limited')]
  expect(
    routeModel(catalogs, limited, 'strong', 'claude-code', { switchProviders: 'limit', now })?.model.provider,
  ).toBe('codex')
})

it('never moves a thread onto a login that pays per token', () => {
  const tight = [reading('claude-code', 85, 2), reading('codex', 10, 2)]
  expect(routeModel(catalogs, tight, 'mid', 'claude-code', { switchProviders: 'room', now })?.model.provider).toBe(
    'codex',
  )
  expect(
    routeModel(catalogs, tight, 'mid', 'claude-code', { switchProviders: 'room', now, paid: new Set(['codex']) })?.model
      .id,
  ).toBe('sonnet')
  // A thread already on that login stays there.
  expect(
    routeModel(catalogs, [], 'mid', 'codex', { switchProviders: 'room', now, paid: new Set(['codex']) })?.model.id,
  ).toBe('gpt-6-luna')
})

it('keeps threads on the providers the person allows, however tight they are', () => {
  const tight = [reading('codex', 95, 2), reading('claude-code', 5, 2)]
  expect(
    routeModel(catalogs, tight, 'small', 'claude-code', {
      switchProviders: 'room',
      now,
      allowed: new Set(['codex'] as const),
    })?.model.id,
  ).toBe('gpt-6-luna')
})

const antigravity: ProviderCatalog = {
  provider: 'antigravity',
  models: [
    model('antigravity', 'gemini-3-pro', 'Gemini 3 Pro'),
    model('antigravity', 'claude-sonnet-5', 'Claude Sonnet 5'),
  ],
}
const notice = (
  provider: AgentModel['provider'],
  hoursLeft: number | null,
  scope?: string,
  window: UsageReading['window'] = 'weekly',
): UsageReading => ({
  provider,
  window,
  ...(scope ? { scope } : {}),
  usedPercent: 100,
  ...(hoursLeft === null ? {} : { resetsAt: now + hoursLeft * 3_600_000 }),
  status: 'limited',
  source: 'notice',
  updatedAt: now,
})

it('counts a limit notice as a limit until it resets', () => {
  expect(providerSpare([notice('antigravity', 160)], 'antigravity', now)).toBe(-Infinity)
  expect(providerSpare([notice('antigravity', -1)], 'antigravity', now)).toBeNull()
  // A notice that named no reset holds for a while after it was printed, then lifts.
  expect(providerSpare([notice('antigravity', null)], 'antigravity', now)).toBe(-Infinity)
  expect(providerSpare([notice('antigravity', null)], 'antigravity', now + 6 * 3_600_000)).toBeNull()
  // A full window past its reset no longer counts as hit.
  expect(providerSpare([reading('codex', 100, -1, 'limited')], 'codex', now)).toBeNull()
})

it('limits only the model group a scoped limit meters', () => {
  const gemini = [notice('antigravity', 160, 'Gemini')]
  expect(providerSpare(gemini, 'antigravity', now, 'gemini-3-pro')).toBe(-Infinity)
  expect(providerSpare(gemini, 'antigravity', now, 'claude-sonnet-5')).toBeNull()
  const opus = [{ ...reading('claude-code', 100, 50, 'limited'), window: 'weekly' as const, scope: 'Opus' }]
  expect(providerSpare(opus, 'claude-code', now, 'opus')).toBe(-Infinity)
  expect(providerSpare(opus, 'claude-code', now, 'sonnet')).toBeNull()
  // The starter's provider keeps the thread on a model its limit does not meter.
  expect(routeModel([antigravity], gemini, 'strong', 'antigravity', { switchProviders: 'room', now })).toMatchObject({
    model: { id: 'claude-sonnet-5' },
    why: 'size',
  })
})

it('never moves a thread off a limited plan onto one known only to be limited', () => {
  // The Claude login's weekly window is full and Antigravity printed a limit notice: neither has room, so it stays.
  const full = [
    { ...reading('claude-code', 100, 50, 'limited'), window: 'weekly' as const },
    notice('antigravity', 160),
  ]
  expect(
    routeModel([...catalogs.slice(0, 1), antigravity], full, 'mid', 'claude-code', { switchProviders: 'room', now }),
  ).toMatchObject({ model: { provider: 'claude-code' }, why: 'size' })
})

it('does not let a provider with no readings beat one with known room', () => {
  const known = [reading('claude-code', 85, 2)]
  // Claude runs behind pace but has room; Antigravity is unknown, so it does not count as even.
  expect(
    routeModel([catalogs[0]!, antigravity], known, 'mid', 'claude-code', { switchProviders: 'room', now })?.model
      .provider,
  ).toBe('claude-code')
  // At a certain limit, unknown room is still the better bet.
  const limited = [reading('claude-code', 100, 2, 'limited')]
  expect(
    routeModel([catalogs[0]!, antigravity], limited, 'mid', 'claude-code', { switchProviders: 'room', now })?.model
      .provider,
  ).toBe('antigravity')
})

it('runs on the person’s model for the task’s size while its provider is allowed and has room', () => {
  const pick = { provider: 'codex' as const, model: 'gpt-6-mini', effort: 'high' as const }
  expect(routeModel(catalogs, [], 'small', 'claude-code', { switchProviders: 'room', now, pick })).toMatchObject({
    model: { id: 'gpt-6-mini' },
    effort: 'high',
    why: 'rule',
  })
  // At its limit Automatic takes over, unless the person keeps threads where they are.
  const limited = [reading('codex', 100, 2, 'limited')]
  expect(routeModel(catalogs, limited, 'small', 'claude-code', { switchProviders: 'room', now, pick })).toMatchObject({
    model: { id: 'haiku' },
    why: 'size',
  })
  expect(routeModel(catalogs, limited, 'small', 'claude-code', { switchProviders: 'never', now, pick })?.why).toBe(
    'rule',
  )
  // A pick from a provider no longer allowed, or a model gone from its list, falls back to Automatic.
  const onlyClaude = new Set(['claude-code'] as const)
  expect(
    routeModel(catalogs, [], 'small', 'claude-code', { switchProviders: 'room', now, pick, allowed: onlyClaude })?.why,
  ).toBe('size')
  const gone = { ...pick, model: 'gpt-1' }
  expect(routeModel(catalogs, [], 'small', 'claude-code', { switchProviders: 'room', now, pick: gone })?.why).toBe(
    'size',
  )
})

it('keeps started threads on allowed providers and leaves a starter’s provider that is not allowed', () => {
  const tight = [reading('claude-code', 85, 2), reading('codex', 10, 2)]
  const onlyClaude = new Set(['claude-code'] as const)
  expect(
    routeModel(catalogs, tight, 'mid', 'claude-code', { switchProviders: 'room', now, allowed: onlyClaude })?.model
      .provider,
  ).toBe('claude-code')
  const onlyCodex = new Set(['codex'] as const)
  expect(
    routeModel(catalogs, [], 'mid', 'claude-code', { switchProviders: 'never', now, allowed: onlyCodex }),
  ).toMatchObject({ model: { provider: 'codex' }, why: 'allowed' })
  expect(
    routeModel(catalogs, [], 'mid', 'claude-code', { switchProviders: 'room', now, allowed: new Set(['cursor']) }),
  ).toBeNull()
})

it('stays on the starter’s provider, even at its limit, when switching is off', () => {
  const limited = [reading('claude-code', 100, 2, 'limited'), reading('codex', 5, 2)]
  expect(routeModel(catalogs, limited, 'mid', 'claude-code', { switchProviders: 'never', now })?.model.provider).toBe(
    'claude-code',
  )
})

it('reads rules saved before they existed, and narrows them to a project’s provider', () => {
  expect(startedThreadRules({}).switchProviders).toBe('limit')
  expect(startedThreadRules({ balanceProviders: false }).switchProviders).toBe('limit')
  expect(startedThreadRules({ balanceProviders: true }).switchProviders).toBe('limit')
  expect(
    startedThreadRules({ startedThreads: { ...startedThreadRules({}), switchProviders: 'room' } }).switchProviders,
  ).toBe('room')
  const rules = { ...startedThreadRules({}), providers: ['claude-code' as const], switchProviders: 'never' as const }
  expect(startedThreadRules({ balanceProviders: false, startedThreads: rules }).switchProviders).toBe('never')
  expect(allowedProviders({})).toBeNull()
  expect([...allowedProviders({ startedThreads: rules })!]).toEqual(['claude-code'])
})

it('switches providers on and off in the allowed list, never leaving none', () => {
  const all = ['claude-code', 'codex', 'opencode'] as const
  expect(switchAllowedProvider([], all, 'codex', false)).toEqual(['claude-code', 'opencode'])
  expect(switchAllowedProvider(['claude-code', 'opencode'], all, 'codex', true)).toEqual([])
  expect(switchAllowedProvider(['codex'], all, 'codex', false)).toEqual(['codex'])
  expect(switchAllowedProvider(['codex'], all, 'claude-code', true)).toEqual(['claude-code', 'codex'])
})

it('picks only from Models Ramu may pick, taking the nearest size left', () => {
  const prefs = { startedThreads: { ...startedThreadRules({}), excludedModels: ['claude-code:opus'] } }
  const mayPick = (entry: AgentModel) => orchestrationAllows(prefs, entry)
  // The strongest is off the list: the nearest allowed size takes the large task.
  expect(routeModel(catalogs, [], 'strong', 'claude-code', { switchProviders: 'room', now, mayPick })).toMatchObject({
    model: { id: 'sonnet' },
    why: 'size',
  })
  // A model hidden in Providers is off the list too.
  const hidden = { ...prefs, visibleModels: { 'claude-code': ['haiku'] } }
  expect(
    routeModel(catalogs, [], 'strong', 'claude-code', {
      switchProviders: 'never',
      now,
      mayPick: (entry) => orchestrationAllows(hidden, entry),
    })?.model.id,
  ).toBe('haiku')
  // A provider with nothing left on the list is skipped, as if it offered no models.
  const noClaude = {
    startedThreads: {
      ...startedThreadRules({}),
      excludedModels: ['claude-code:opus', 'claude-code:sonnet', 'claude-code:haiku'],
    },
  }
  expect(
    routeModel(catalogs, [], 'mid', 'claude-code', {
      switchProviders: 'never',
      now,
      mayPick: (entry) => orchestrationAllows(noClaude, entry),
    }),
  ).toMatchObject({ model: { id: 'gpt-6-luna' } })
  // Nothing on the list fits: no pick, so the thread stays on its starter's model.
  expect(
    routeModel(catalogs, [], 'mid', 'claude-code', {
      switchProviders: 'room',
      now,
      allowed: new Set(['claude-code']),
      mayPick: (entry) => orchestrationAllows(noClaude, entry),
    }),
  ).toBeNull()
})

it('never filters the person’s own model for a size by Models Ramu may pick', () => {
  expect(
    routeModel(catalogs, [], 'strong', 'claude-code', {
      switchProviders: 'room',
      now,
      pick: { provider: 'claude-code', model: 'opus', effort: 'high' },
      mayPick: () => false,
    }),
  ).toMatchObject({ model: { id: 'opus' }, why: 'rule' })
})

it('keeps every model but the strongest for Only cheaper models', () => {
  expect(cheaperModelsOnly(catalogs.flatMap((catalog) => catalog.models))).toEqual(['claude-code:opus'])
  // A list of only strong models keeps them all rather than leaving nothing.
  expect(cheaperModelsOnly([model('claude-code', 'opus', 'Opus 5.5')])).toEqual([])
})
