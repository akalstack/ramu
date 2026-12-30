// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TidySuggestion } from '@ramu/shared/chat/tidyUp'
import type { ProjectGroup } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  sources: [] as unknown[],
  calls: [] as unknown[][],
  answer: (_host: string): unknown => null,
  toast: null as { title: string; actionProps: { onClick: () => void } } | null,
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'a' }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({
    computers: [
      { id: 'a', name: 'Studio' },
      { id: 'b', name: 'Laptop' },
    ],
  }),
}))
vi.mock('../src/navigation/hostGroups', () => ({ ramuHosts: (hosts: unknown) => hosts }))
vi.mock('../src/work/hostThreads', () => ({ useHostThreads: () => state.sources }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('@/components/app-toaster', () => ({ notify: { add: (toast: typeof state.toast) => (state.toast = toast) } }))
vi.mock('../src/ipc', () => ({
  invokerFor:
    (host: string) =>
    async (...args: unknown[]) => {
      state.calls.push([host, ...args])
      if (args[0] === 'routines.ofThreads') return { routines: [], reminders: 0 }
      return args[0] === 'projects.suggestGroups' ? state.answer(host) : undefined
    },
}))
const { TidyUpHost } = await import('../src/navigation/TidyUpDialog')
const { openTidyUp } = await import('../src/navigation/openTidyUp')

const work: ProjectGroup = { id: 'w', name: 'Work', place: 0, at: 1 }
const project = (id: string, group?: ProjectGroup | null) => ({
  id,
  title: id,
  projectId: 'no-project',
  status: 'idle',
  channel: { id: 'ramu-chat', name: 'Ramu', inApp: true },
  ...(group === undefined ? {} : { group }),
})
const source = (host: string, tasks: unknown[]) => ({
  host,
  tasks,
  store: { changeThread: (_id: string, _patch: unknown, call: () => Promise<unknown>) => call() },
})
const open = async () => {
  render(createElement(TidyUpHost))
  await act(async () => openTidyUp())
}
const apply = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Apply' })
const saved = () =>
  state.calls.filter((call) => !['projects.suggestGroups', 'routines.ofThreads'].includes(String(call[1])))

beforeEach(() => {
  state.calls = []
  state.toast = null
  state.sources = [
    source('a', [project('Rome', null), project('Oslo', null), project('Tax', null), project('Site', work)]),
  ]
  state.answer = (): TidySuggestion => ({
    groups: [
      { name: 'Trips', projects: ['Rome', 'Oslo'] },
      { name: 'Work', projects: ['Tax'] },
    ],
    archive: ['Tax'],
  })
})
afterEach(cleanup)

it('changes nothing until Apply, takes the person’s edits, and one Undo puts all back', async () => {
  await open()
  expect(state.calls).toEqual([['a', 'projects.suggestGroups']])
  const [, trips] = screen.getAllByLabelText<HTMLInputElement>('Group name')
  fireEvent.change(trips!, { target: { value: 'Travel' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Oslo' }))
  const [move, archive] = screen.getAllByRole('checkbox', { name: 'Tax' })
  expect(move!.getAttribute('aria-checked')).toBe('true')
  expect(archive!.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(archive!)
  expect(saved()).toEqual([])
  await act(async () => fireEvent.click(apply()))
  const [groups, archived] = saved()
  expect(groups).toEqual([
    'a',
    'tasks.group',
    [
      ['Rome', expect.objectContaining({ name: 'Travel' })],
      ['Tax', work],
    ],
  ])
  expect(archived).toEqual(['a', 'tasks.archive', 'Tax', true])
  expect(screen.queryByRole('dialog')).toBeNull()
  state.calls = []
  await act(async () => state.toast!.actionProps.onClick())
  expect(saved()).toEqual([
    [
      'a',
      'tasks.group',
      [
        ['Rome', null],
        ['Tax', null],
      ],
    ],
    ['a', 'tasks.archive', 'Tax', false],
  ])
})

it('says so when no model answers, changes nothing and can try again', async () => {
  state.answer = () => {
    throw new Error('Usage limit reached')
  }
  await open()
  expect(screen.getByRole('alert').textContent).toContain('Nothing was changed')
  expect(document.body.textContent).toContain('Usage limit reached')
  expect(apply().disabled || apply().getAttribute('aria-disabled') === 'true').toBe(true)
  state.answer = () => ({ groups: [{ name: 'Trips', projects: ['Rome', 'Oslo'] }], archive: [] })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
  expect(screen.getByRole('checkbox', { name: 'Rome' })).toBeTruthy()
})

it('leaves out an older host and still suggests for the others', async () => {
  state.sources.push(source('b', [project('Old')]))
  await open()
  expect(state.calls).toEqual([['a', 'projects.suggestGroups']])
  expect(document.body.textContent).toContain('Laptop: Update Ramu')
  expect(screen.getByRole('checkbox', { name: 'Rome' })).toBeTruthy()
})
