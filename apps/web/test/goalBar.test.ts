import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ChatGoal } from '@ramu/shared/types'
import {
  GOAL_LABELS,
  goalLabel,
  GOAL_NOTE_LABELS,
  VERIFY_LIMIT,
  checkOutcomeCopy,
  verifyDraft,
} from '../src/chat/goalLabels'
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

const { GoalFacts, GoalVerifyEditor, GoalPanel } = await import('../src/chat/GoalBar')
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
const failed = {
  command: 'pnpm test',
  ok: false,
  code: 1,
  at: 5,
  output: 'Command exited with code 1.\nFAIL login.test.ts\nexpected 200, got 500',
}

it('shows a failed verification with its command, exit and the end of its output', () => {
  const html = renderToStaticMarkup(createElement(GoalFacts, { goal: goal({ verify: 'pnpm test', check: failed }) }))
  expect(html).toContain('Verification failed')
  expect(html).toContain('Exit code 1')
  expect(html).toContain('pnpm test')
  expect(html).toContain('expected 200, got 500')
  expect(html).not.toContain('Command exited with code')
})

it('shows the verification result without the completion evidence, and nothing for a goal that has none', () => {
  const html = renderToStaticMarkup(
    createElement(GoalFacts, {
      goal: goal({
        status: 'completed',
        check: { ...failed, ok: true, code: 0, output: '' },
        evidence: {
          checks: [
            { name: 'pnpm test', passed: true },
            { name: 'lint', passed: false },
          ],
          changedFiles: Array.from({ length: 10 }, (_, i) => `src/f${i}.ts`),
        },
      }),
    }),
  )
  expect(html).toContain('Verified')
  expect(html).not.toContain('lint')
  expect(html).not.toContain('src/f0.ts')
  expect(renderToStaticMarkup(createElement(GoalFacts, { goal: goal() }))).toBe('')
})

it('labels the new turning points apart from a usage limit and a pause', () => {
  expect(GOAL_NOTE_LABELS.stalled).toBe('No progress')
  expect(GOAL_NOTE_LABELS['verify-failed']).toBe('Verification failed')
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
  expect(checkOutcomeCopy({ kind: 'exit', code: 2 })).toEqual(['Exit code {0}', { '0': 2 }])
  expect(checkOutcomeCopy({ kind: 'timed-out' })).toEqual(['Timed out'])
})

it('reads the verification field: blank and off remove, an unchanged value saves nothing', () => {
  expect(verifyDraft(' pnpm test ', undefined)).toEqual({ command: 'pnpm test', changed: true, tooLong: false })
  expect(verifyDraft('pnpm test', 'pnpm test').changed).toBe(false)
  expect(verifyDraft('', 'pnpm test')).toEqual({ command: null, changed: true, tooLong: false })
  expect(verifyDraft('OFF', 'pnpm test').command).toBeNull()
  expect(verifyDraft('', undefined).changed).toBe(false)
  expect(verifyDraft('x'.repeat(VERIFY_LIMIT + 1), undefined).tooLong).toBe(true)
})

it('offers Save for a command, Remove for a blank field over a command, and no save while unchanged', () => {
  const html = (current?: string) =>
    renderToStaticMarkup(createElement(GoalVerifyEditor, { current, onSave: () => {}, onClose: () => {} }))
  expect(html()).toContain('Save')
  expect(html()).toContain('disabled')
  expect(html('pnpm test')).toContain('value="pnpm test"')
  expect(html()).toContain('Only you can set it')
})

it('keeps the goal readable while disabling its mutation controls for a viewer', () => {
  const html = renderToStaticMarkup(
    createElement(GoalPanel, { goal: goal(), onControl: vi.fn(), onVerify: vi.fn(), readOnly: true }),
  )
  expect(html).toContain('Login works')
  for (const label of ['Set verification command', 'Pause goal', 'Clear goal']) {
    const button = html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0]
    expect(button).toBeDefined()
    expect(button).toContain('disabled=""')
  }
  const editor = renderToStaticMarkup(
    createElement(GoalVerifyEditor, { current: 'pnpm test', onSave: vi.fn(), onClose: vi.fn(), readOnly: true }),
  )
  expect(editor).toMatch(/<input[^>]*disabled=""/)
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

it('shows the goal as a strip: its objective, its state with why, and its turn', () => {
  const props = {
    open: false,
    onToggle: vi.fn(),
    onControl: vi.fn(),
    onVerify: vi.fn(),
    onLimit: vi.fn(),
    onQuickCheck: vi.fn(),
  }
  const running = renderToStaticMarkup(createElement(GoalStrip, { ...props, goal: goal({ turns: 3 }) }))
  expect(running.replace(/<[^>]*>/g, '')).toBe('GoalLogin worksActiveturn 3')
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
  // No list of checks: the goal says only how its own verification went.
  expect(open).not.toContain('Checks')
})

it('keeps a strip reason to one short line', () => {
  expect(goalStripReason({ reason: `${'x'.repeat(200)}\nmore` })).toHaveLength(80)
  expect(goalStripReason({ reason: '' })).toBe('')
})
