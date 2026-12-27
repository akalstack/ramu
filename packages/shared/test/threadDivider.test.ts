import { expect, it } from 'vitest'
import {
  compactionsAtWork,
  dividerEvent,
  dividerShown,
  threadDivider,
  withoutOpeningChanges,
  type DividerEvent,
  type DividerNames,
} from '../src/chat/threadDivider'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent, type AgentSettings } from '../src/types'

const opus: AgentSettings = {
  ...DEFAULT_AGENT_SETTINGS,
  provider: 'claude-code',
  model: 'Opus 5.6',
  effort: 'medium',
  access: 'auto',
}
const high: AgentSettings = { ...opus, effort: 'high' }
const gpt: AgentSettings = { ...opus, provider: 'codex', model: 'GPT-5.5', effort: 'high' }
const names: DividerNames = {
  model: (settings) => settings.model,
  effort: (settings) => (settings.effort ? settings.effort[0]!.toUpperCase() + settings.effort.slice(1) : ''),
  login: (settings) => (settings.accountId === 'hidden' ? null : (settings.accountId ?? 'Main')),
  access: (settings) => ({ edits: 'Allow edits', auto: 'Auto', full: 'Full access' })[settings.access],
  time: (at) => `${at}:00`,
}
const say = (text: string, values: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const change = (previous: AgentSettings | undefined, settings: AgentSettings, extra = {}): DividerEvent => ({
  kind: 'settings',
  settings,
  ...(previous ? { previous } : {}),
  reason: 'Changed conversation settings',
  handoff: false,
  ...extra,
})
const compacted = (extra = {}): DividerEvent => ({
  kind: 'compaction',
  state: 'completed',
  beforeTokens: 373_000,
  afterTokens: 16_000,
  ...extra,
})
const line = (...events: DividerEvent[]) => threadDivider(events, names, say)

it('names a model once when only its effort changed, with the provider mark on it', () => {
  const divider = line(change(opus, high))!
  expect(divider.text).toBe('Opus 5.6 · Medium → High')
  expect(divider.parts[0]).toEqual([{ text: 'Opus 5.6', provider: 'claude-code' }])
  expect(divider.back).toEqual({ settings: opus, label: 'Medium' })
})

it('marks both providers of a move between them, and nothing else that has no model in it', () => {
  const divider = line(change(high, gpt, { handoff: true, reason: 'Claude usage limit reached' }))!
  expect(divider.text).toBe('Opus 5.6 → GPT-5.5')
  expect(divider.parts[0]!.map((word) => word.provider)).toEqual(['claude-code', undefined, 'codex'])
  expect(divider.facts).toEqual(['Claude usage limit reached'])
  const access = line(change(opus, { ...opus, access: 'full' }))!
  expect(access.text).toBe('Auto → Full access')
  expect(access.parts.flat().some((word) => word.provider)).toBe(false)
})

it('says a login changed, by name where names show', () => {
  expect(line(change(opus, { ...opus, accountId: 'Work' }))!.text).toBe('Main → Work')
  const hidden = line(change(opus, { ...opus, accountId: 'hidden' }))!
  expect(hidden.text).toBe('Login changed')
  expect(hidden.back!.label).toBe('the earlier login')
})

it('reads several events with nothing between them as one line', () => {
  expect(line(change(opus, high), compacted())!.text).toBe('Opus 5.6 · Medium → High · Compacted 373K → 16K')
  expect(line(compacted())!.text).toBe('Compacted · 373K → 16K')
  expect(line(compacted({ automatic: true }))!.text).toBe('Compacted automatically · 373K → 16K')
  expect(line(change(opus, opus, { movedTo: '/work/other' }), compacted())!.text).toBe(
    'Moved to other · Compacted 373K → 16K',
  )
})

it('shows only the first and last of a setting changed again, and nothing once it is back', () => {
  const max: AgentSettings = { ...opus, effort: 'max' }
  expect(line(change(opus, high), change(high, max))!.text).toBe('Opus 5.6 · Medium → Max')
  expect(dividerShown([change(opus, high), change(high, opus)])).toBe(false)
  expect(line(change(opus, high), change(high, opus))).toBeNull()
  // What else happened between the two still shows.
  expect(line(change(opus, high), compacted(), change(high, opus))!.text).toBe('Compacted · 373K → 16K')
})

it('keeps a handoff with the same settings, and what a compaction kept to read', () => {
  const resumed = line(change(opus, opus, { handoff: true, reason: 'Could not resume the saved session' }))!
  expect(resumed.text).toBe('Context handoff')
  expect(resumed.facts).toEqual(['Could not resume the saved session'])
  expect(resumed.back).toBeNull()
  expect(line(compacted({ summary: [{ type: 'text', text: 'We fixed the menu.' }] }))!.summary).toBe(
    'We fixed the menu.',
  )
})

it('leaves work, failures and what the person must act on to rows', () => {
  const failed = { kind: 'compaction', state: 'failed' } as AgentEvent
  const omitted = { kind: 'recovery', setupOmissions: [{}] } as unknown as AgentEvent
  for (const event of [{ kind: 'text', text: 'Hi' }, { kind: 'error', message: 'No' }, failed, omitted] as AgentEvent[])
    expect(dividerEvent(event)).toBeNull()
  expect(dividerEvent({ kind: 'recovery' } as AgentEvent)).not.toBeNull()
})

it('drops a change made before anything was said, unless something needs the person', () => {
  const rows: (DividerEvent | string)[] = [change(opus, high), 'Hello', change(high, opus)]
  const eventsOf = (row: DividerEvent | string) => (typeof row === 'string' ? null : [row])
  expect(withoutOpeningChanges(rows, eventsOf)).toEqual(rows.slice(1))
  expect(withoutOpeningChanges(rows.slice(0, 1), eventsOf)).toEqual([])
  const asks = change(opus, high, { mcpAttention: [{ name: 'Jira', status: 'sign-in-required' }] })
  expect(withoutOpeningChanges([asks, 'Hello'], eventsOf)).toEqual([asks, 'Hello'])
})

it('folds a compaction only when the agent went on after it', () => {
  const is = { compaction: (item: string) => item.startsWith('c'), work: (item: string) => item.startsWith('w') }
  expect([...compactionsAtWork(['w1', 'c1', 'w2', 'c2'], is)]).toEqual(['c1'])
  expect(compactionsAtWork(['c1'], is).size).toBe(0)
})
