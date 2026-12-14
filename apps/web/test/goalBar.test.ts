import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ChatGoal } from '@ramu/shared/types'
import { GOAL_LABELS, goalLabel, GOAL_NOTE_LABELS } from '../src/chat/goalLabels'
import { goalChanges } from '@ramu/shared/chat/goalHistory'

vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  formatLocale: () => 'en-US',
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`)),
}))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: { goals: { maxTurns: 10 } } }) }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant, size: _size, ...props }: ComponentProps<'button'> & { variant?: string; size?: string }) =>
    createElement('button', { 'data-variant': variant, ...props }),
}))
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
vi.mock('../src/commands', () => ({ formatKeys: (key: string) => key }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ bindings: {} }) }))
vi.mock('../src/git/reviews', () => ({ openReview: vi.fn(), useReviews: () => ({ reviews: [] }) }))
vi.mock('../src/git/useGitChangeCount', () => ({
  useGitChanges: () => ({ count: 0, added: 0, removed: 0 }),
}))

const { GoalPanel } = await import('../src/chat/GoalBar')
const { GoalStrip, goalStripReason } = await import('../src/chat/GoalStrip')

const goal = (patch: Partial<ChatGoal> = {}): ChatGoal => ({
  id: 'g1',
  objective: 'Login works',
  status: 'active',
  turns: 1,
  reason: '',
  updatedAt: 1,
  ...patch,
})
it('labels the new turning points apart from a usage limit and a pause', () => {
  expect(GOAL_NOTE_LABELS.stalled).toBe('No progress')
  expect(GOAL_NOTE_LABELS.paused).toBe('Goal paused')
  expect(GOAL_LABELS.limit).toBe('Limit reached')
  expect(GOAL_LABELS.paused).toBe('Goal paused')
  const types = goalChanges([
    { kind: 'goal', goal: goal() },
    { kind: 'goal', goal: goal({ status: 'paused', pausedBy: 'provider-limit' }) },
  ])
  expect([...types.values()].map((change) => change.type)).toEqual(['set'])
  // A limit hold and a user pause share `paused`, and still read differently.
  expect(goalLabel(goal({ status: 'paused', pausedBy: 'provider-limit' }))).toBe('Limit reached')
  expect(goalLabel(goal({ status: 'paused', pausedBy: 'user' }))).toBe('Goal paused')
  expect(goalLabel(goal({ status: 'paused' }))).toBe('Goal paused')
  const merged = goalChanges([
    { kind: 'goal', goal: goal() },
    { kind: 'goal', goal: goal({ status: 'paused', pausedBy: 'provider-limit' }) },
    { kind: 'goal', goal: goal({ status: 'paused', pausedBy: 'user' }) },
  ])
  expect([...merged.values()].map((change) => change.type)).toEqual(['set', 'paused'])
})

it('keeps the goal readable while disabling its mutation controls for a viewer', () => {
  const html = renderToStaticMarkup(createElement(GoalPanel, { goal: goal(), onControl: vi.fn(), readOnly: true }))
  expect(html).toContain('Login works')
  for (const label of ['Pause goal', 'Clear goal']) {
    const button = html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0]
    expect(button).toBeDefined()
    expect(button).toContain('disabled=""')
  }
})

it('shows a long objective and reason whole but clamped, with line breaks kept, under the goal state', () => {
  const objective = `Release 1.4:\n${'ship the migration and its rollback, '.repeat(36)}`
  const reason = `Waiting on CI.\n${'the e2e suite is still running, '.repeat(20)}`
  const html = renderToStaticMarkup(
    createElement(GoalPanel, { goal: goal({ objective, reason, status: 'blocked' }), onControl: vi.fn() }),
  )
  expect(html.indexOf('goal-status')).toBeLessThan(html.indexOf(objective))
  expect(html).toContain(objective)
  expect(html).toContain(reason)
  expect(html.match(/-webkit-line-clamp:6/g)).toHaveLength(2)
  expect(html.match(/whitespace-pre-wrap[^"]*select-text/g)).toHaveLength(2)
  expect(html).not.toContain('continuation turns')
})

it('shows the goal as a strip: its objective, its state with why, and its turn of its limit', () => {
  const props = {
    open: false,
    onToggle: vi.fn(),
    onControl: vi.fn(),
    onLimit: vi.fn(),
  }
  const running = renderToStaticMarkup(createElement(GoalStrip, { ...props, goal: goal({ turns: 3 }) }))
  expect(running.replace(/<[^>]*>/g, '')).toBe('GoalLogin worksActiveturn 3 of 10')
  expect(running).toContain('aria-expanded="false"')
  // Folded, it holds no controls.
  expect(running).not.toContain('Pause goal')

  const blocked = renderToStaticMarkup(
    createElement(GoalStrip, {
      ...props,
      goal: goal({ turns: 20, status: 'blocked', reason: 'Needs the API key\nsecond line' }),
    }),
  )
  expect(blocked.replace(/<[^>]*>/g, '')).toContain('Blocked (Needs the API key)')
  expect(blocked).not.toContain('second line')

  const open = renderToStaticMarkup(createElement(GoalStrip, { ...props, open: true, goal: goal({ turns: 3 }) }))
  expect(open).toContain('aria-expanded="true"')
  expect(open).toContain('Pause goal')
  expect(open).toContain('Clear goal')
  expect(open).toContain('3 of 10 turns used · 7 left')
})

it('keeps a strip reason to one short line', () => {
  expect(goalStripReason({ reason: `${'x'.repeat(200)}\nmore` })).toHaveLength(80)
  expect(goalStripReason({ reason: '' })).toBe('')
})
