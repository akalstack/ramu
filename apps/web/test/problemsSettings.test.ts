// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ProblemSummary } from '@ramu/shared/problems'

vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
  useLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({ copyText: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/problems/reportProblem', () => ({ openReportProblem: vi.fn() }))
vi.mock('../src/workspace/hostChanges', () => ({ onHostChanges: () => () => {} }))
vi.mock('../src/settings/SettingsScope', () => ({ useSettingsEvents: () => () => () => {} }))
vi.mock('@/components/growing-rows', () => ({
  GrowingRows: ({ items, children }: { items: unknown[]; children: (item: unknown) => unknown }) => items.map(children),
}))
vi.mock('../src/Menu', () => ({
  timeAgo: () => 'now',
  Dialog: (props: Record<string, any>) =>
    createElement(
      'div',
      { role: 'alertdialog' },
      createElement('h3', {}, props.title),
      props.children,
      props.error,
      props.footerLeading,
      createElement('button', { onClick: props.onConfirm }, `Confirm ${props.confirmLabel}`),
    ),
}))

const { ProblemsSettings } = await import('../src/settings/ProblemsSettings')

const entry = (id: string, status: 'open' | 'fixed' = 'open'): ProblemSummary => ({
  id,
  at: 1,
  lastAt: 1,
  category: 'other',
  note: `Note ${id}`,
  status,
  source: 'person',
  count: 1,
  screenshot: false,
})
let log: ProblemSummary[]
const invoke = vi.fn(async (method: string, arg?: unknown) => {
  if (method === 'problems.remove') log = log.filter((item) => !(arg as string[]).includes(item.id))
  if (method === 'problems.read') return { ...log.find((item) => item.id === arg), diagnostics: { log: [] } }
  return log
})
const show = async (viewOnly = false) => {
  render(createElement(ProblemsSettings, { invoke: invoke as never, hostName: 'Studio', viewOnly }))
  await act(async () => {})
}
const press = (name: string) => act(async () => void fireEvent.click(screen.getAllByRole('button', { name })[0]!))
const question = () => screen.getByRole('alertdialog').querySelector('h3')!.textContent

beforeEach(() => {
  // jsdom animates nothing.
  Element.prototype.animate ??= () => ({ finished: Promise.resolve(), cancel() {}, addEventListener() {} }) as never
  log = [entry('a'), entry('b', 'fixed'), entry('c', 'fixed')]
  invoke.mockClear()
})
afterEach(cleanup)

it('clears the fixed problems after a question that says how many and where', async () => {
  await show()
  await press('Clear fixed')
  expect(question()).toBe('Clear 2 fixed problems on Studio?')
  expect(invoke).not.toHaveBeenCalledWith('problems.remove', expect.anything())
  await press('Confirm Clear fixed')
  expect(invoke).toHaveBeenCalledWith('problems.remove', ['b', 'c'])
  expect(screen.queryByText('Note b')).toBeNull()
  expect(screen.getByText('Note a')).toBeTruthy()
  // None is fixed any more, so there is nothing for it to clear.
  expect(screen.queryByRole('button', { name: 'Clear fixed' })).toBeNull()
})

it('clears the whole log, and removes one from its row or its dialog', async () => {
  await show()
  await press('Remove')
  expect(question()).toBe('Remove this problem from Studio?')
  await press('Confirm Remove')
  expect(invoke).toHaveBeenCalledWith('problems.remove', ['a'])
  await act(async () => void fireEvent.click(screen.getByText('Note b')))
  const dialog = screen.getByRole('alertdialog')
  await act(
    async () => void fireEvent.click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Remove')!),
  )
  expect(question()).toBe('Remove this problem from Studio?')
  await press('Confirm Remove')
  expect(invoke).toHaveBeenCalledWith('problems.remove', ['b'])
  await press('Clear all')
  expect(question()).toBe('Clear 1 problem on Studio?')
  await press('Confirm Clear all')
  expect(log).toEqual([])
  expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
})

it('says to update a host that cannot remove problems yet, and keeps them listed', async () => {
  await show()
  await press('Clear all')
  invoke.mockRejectedValueOnce(new Error('Unknown method problems.remove'))
  await press('Confirm Clear all')
  expect(screen.getByRole('alertdialog').textContent).toContain('Update it')
  expect(screen.getByText('Note a')).toBeTruthy()
})

it('offers a view-only device no way to clear', async () => {
  await show(true)
  expect(screen.getByText('Note a')).toBeTruthy()
  for (const name of ['Clear fixed', 'Clear all', 'Remove']) expect(screen.queryByRole('button', { name })).toBeNull()
})
