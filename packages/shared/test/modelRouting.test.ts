import { expect, it } from 'vitest'
import { modelSize, providerSpare, routeModel, taskSize } from '../src/modelRouting'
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
  expect(modelSize({ id: 'gpt-6-luna', name: 'GPT-6-Luna' })).toBe('mid')
})

it('measures room against the pace that would last until the reset', () => {
  expect(providerSpare([], 'codex', now)).toBeNull()
  // 2 of 5 hours left: 40% left would be on pace.
  expect(providerSpare([reading('codex', 30, 2)], 'codex', now)).toBe(30)
  expect(providerSpare([reading('codex', 80, 2)], 'codex', now)).toBe(-20)
  expect(providerSpare([reading('codex', 99, 2, 'limited')], 'codex', now)).toBe(-Infinity)
})

it('sizes the model on the starter’s provider and moves only for clearly more room', () => {
  expect(routeModel(catalogs, [], 'small', 'claude-code', { balance: true, now })).toMatchObject({
    model: { id: 'haiku' },
    effort: 'low',
    why: 'size',
  })
  const tight = [reading('claude-code', 85, 2), reading('codex', 10, 2)]
  expect(routeModel(catalogs, tight, 'mid', 'claude-code', { balance: true, now })).toMatchObject({
    model: { id: 'gpt-6-luna' },
    why: 'room',
  })
  expect(routeModel(catalogs, tight, 'mid', 'claude-code', { balance: false, now })?.model.id).toBe('sonnet')
  // A plan at its limit gives way even when balancing is off.
  const limited = [reading('claude-code', 100, 2, 'limited')]
  expect(routeModel(catalogs, limited, 'strong', 'claude-code', { balance: false, now })?.model.provider).toBe('codex')
})

it('never moves a thread onto a login that pays per token', () => {
  const tight = [reading('claude-code', 85, 2), reading('codex', 10, 2)]
  expect(routeModel(catalogs, tight, 'mid', 'claude-code', { balance: true, now })?.model.provider).toBe('codex')
  expect(
    routeModel(catalogs, tight, 'mid', 'claude-code', { balance: true, now, paid: new Set(['codex']) })?.model.id,
  ).toBe('sonnet')
  // A thread already on that login stays there.
  expect(routeModel(catalogs, [], 'mid', 'codex', { balance: true, now, paid: new Set(['codex']) })?.model.id).toBe(
    'gpt-6-luna',
  )
})

it('keeps a project’s threads on the one provider the person chose for it', () => {
  const tight = [reading('codex', 95, 2), reading('claude-code', 5, 2)]
  expect(routeModel(catalogs, tight, 'small', 'claude-code', { balance: true, now, only: 'codex' })?.model.id).toBe(
    'gpt-6-mini',
  )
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
  expect(routeModel([antigravity], gemini, 'strong', 'antigravity', { balance: true, now })).toMatchObject({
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
    routeModel([...catalogs.slice(0, 1), antigravity], full, 'mid', 'claude-code', { balance: true, now }),
  ).toMatchObject({ model: { provider: 'claude-code' }, why: 'size' })
})

it('does not let a provider with no readings beat one with known room', () => {
  const known = [reading('claude-code', 85, 2)]
  // Claude runs behind pace but has room; Antigravity is unknown, so it does not count as even.
  expect(
    routeModel([catalogs[0]!, antigravity], known, 'mid', 'claude-code', { balance: true, now })?.model.provider,
  ).toBe('claude-code')
  // At a certain limit, unknown room is still the better bet.
  const limited = [reading('claude-code', 100, 2, 'limited')]
  expect(
    routeModel([catalogs[0]!, antigravity], limited, 'mid', 'claude-code', { balance: true, now })?.model.provider,
  ).toBe('antigravity')
})
