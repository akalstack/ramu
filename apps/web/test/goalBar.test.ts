// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ChatGoal } from '@ramu/shared/types'
import { GOAL_NOTE_LABELS, goalChanges } from '@ramu/shared/chat/goalHistory'

vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
const { GoalPanel } = await import('../src/chat/GoalBar')
const { GoalChip, goalChipReason } = await import('../src/chat/GoalChip')

afterEach(cleanup)

const goal = (patch: Partial<ChatGoal> = {}): ChatGoal => ({
  id: 'g1',
  objective: 'Login works',
  status: 'active',
  turns: 1,
  reason: '',
  updatedAt: 1,
  ...patch,
})
function Chip(props: { goal: ChatGoal; onControl?: () => void; waitingOnThreads?: boolean }) {
  const [open, onOpenChange] = useState(false)
  return createElement(GoalChip, { onControl: () => {}, ...props, open, onOpenChange })
}
const row = () => screen.getByRole('button', { name: /^Goal: / })

it('labels the turning points of a goal apart from a usage limit and a pause', () => {
  expect(GOAL_NOTE_LABELS.stalled).toBe('No progress')
  expect(GOAL_NOTE_LABELS.paused).toBe('Goal paused')
  const types = goalChanges([
    { kind: 'goal', goal: goal() },
    { kind: 'goal', goal: goal({ status: 'paused', pausedBy: 'provider-limit' }) },
    { kind: 'goal', goal: goal({ status: 'paused', pausedBy: 'user' }) },
  ])
  expect([...types.values()].map((change) => change.type)).toEqual(['set', 'paused'])
})

it('shows the goal as a row: its own words and its state, never the word Goal', () => {
  const states: [Partial<ChatGoal>, string][] = [
    [{}, 'Running'],
    [{ waiting: { on: 'checks' } }, 'Waiting for checks'],
    [{ waiting: { on: 'thread', title: 'Billing' } }, 'Waiting for Billing'],
    [{ status: 'paused', pausedBy: 'user' }, 'Paused'],
    // A limit hold shares `paused` with the person's pause and still reads differently.
    [{ status: 'paused', pausedBy: 'provider-limit' }, 'Limit reached'],
    [{ status: 'blocked' }, 'Blocked'],
    [{ status: 'completed' }, 'Done'],
  ]
  for (const [patch, state] of states) {
    render(createElement(Chip, { goal: goal(patch) }))
    expect(row().textContent).toBe(`Login works${state}`)
    cleanup()
  }
  render(createElement(Chip, { goal: goal({ status: 'blocked' }), waitingOnThreads: true }))
  expect(row().textContent).toContain('Waiting on threads')
})

it('says why a goal needs the person on hover, in one line', () => {
  render(createElement(Chip, { goal: goal({ status: 'blocked', reason: 'Needs the API key\nsecond line' }) }))
  expect(row().title).toBe('Login works\n\nNeeds the API key')
  expect(goalChipReason(goal({ reason: `${'x'.repeat(200)}\nmore` }))).toHaveLength(80)
  expect(goalChipReason(goal({ reason: '' }))).toBe('')
})

it('opens the goal with worded actions only, and asks before clearing', async () => {
  const onControl = vi.fn()
  render(createElement(Chip, { goal: goal(), onControl }))
  fireEvent.click(row())
  const popover = within(await screen.findByRole('dialog', { name: 'Thread goal' }))
  // No bare X: it would read as closing the popover, and used to clear the goal.
  expect(popover.getAllByRole('button').map((button) => button.textContent)).toEqual(['Pause goal', 'Clear goal'])
  expect(popover.queryByText('Working toward goal')).toBeNull()
  expect(popover.getByText('Running')).toBeTruthy()
  fireEvent.click(popover.getByRole('button', { name: 'Clear goal' }))
  const confirm = within(await screen.findByRole('alertdialog'))
  expect(confirm.getByText('Clear this goal?')).toBeTruthy()
  expect(confirm.getByText(/A turn already running finishes/)).toBeTruthy()
  expect(onControl).not.toHaveBeenCalled()
  fireEvent.click(confirm.getByRole('button', { name: 'Clear goal' }))
  expect(onControl).toHaveBeenCalledExactlyOnceWith('clear')
})

it('offers Resume for a paused goal and only Clear for a finished one', () => {
  const onControl = vi.fn()
  const { rerender } = render(createElement(GoalPanel, { goal: goal({ status: 'paused' }), onControl }))
  fireEvent.click(screen.getByRole('button', { name: 'Resume goal' }))
  expect(onControl).toHaveBeenCalledExactlyOnceWith('resume')
  rerender(createElement(GoalPanel, { goal: goal({ status: 'completed' }), onControl }))
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Clear goal'])
})

it('never offers Resume for a waiting goal, and says its state in the panel', () => {
  render(createElement(GoalPanel, { goal: goal({ waiting: { on: 'checks' } }), onControl: vi.fn() }))
  expect(screen.getByText('Waiting for checks')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Resume goal' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Pause goal' })).toBeTruthy()
})

it('shows the newest reason, with the other behind Show more', () => {
  const native = { provider: 'claude-code' as const, armed: false, reason: 'Main is not updated', reasonAt: 1 }
  render(
    createElement(GoalPanel, {
      goal: goal({ status: 'blocked', reason: 'Which account?', updatedAt: 2, native }),
      onControl: vi.fn(),
    }),
  )
  expect(screen.getByText('Blocked')).toBeTruthy()
  expect(screen.getByText('Which account?')).toBeTruthy()
  expect(screen.queryByText('Main is not updated')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
  expect(screen.getByText('Main is not updated')).toBeTruthy()
})

it('keeps the goal readable while disabling its controls for a viewer', () => {
  render(createElement(GoalPanel, { goal: goal(), onControl: vi.fn(), readOnly: true }))
  expect(screen.getByText('Login works')).toBeTruthy()
  for (const button of screen.getAllByRole('button')) expect(button.hasAttribute('disabled')).toBe(true)
})

it('shows a long objective and reason whole, in a part that scrolls above the actions', () => {
  const objective = `Release 1.4: ${'ship the migration and its rollback, '.repeat(36)}`.trim()
  const reason = `Waiting on CI. ${'the e2e suite is still running, '.repeat(20)}`.trim()
  render(createElement(GoalPanel, { goal: goal({ objective, reason, status: 'blocked' }), onControl: vi.fn() }))
  const scroller = screen.getByText(objective).closest('.overflow-y-auto')
  expect(scroller?.contains(screen.getByText(reason))).toBe(true)
  expect(scroller?.contains(screen.getByRole('button', { name: 'Clear goal' }))).toBe(false)
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
})
