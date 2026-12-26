// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { IssueRow } from '@ramu/shared/issues'
import { createElement, Fragment } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { MenuEntry } from '../src/Menu'
import type { HostThreads } from '../src/work/hostThreads'
import { IssueBrief, IssueStart, useIssueStart } from '../src/work/IssueStart'

const calls = vi.hoisted(() => ({ select: vi.fn(), begin: vi.fn(), clone: vi.fn(), items: [] as unknown[] }))
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {}, copyText: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/NewThread', () => ({ newThreadFromIssue: calls.begin }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => async () => ({ prompt: 'Fix the pump' }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: calls.select }) }))
vi.mock('../src/workspace/addProject', () => ({
  useAddProject: () => ({ busy: false, add: vi.fn(), cloneProject: calls.clone }),
}))
vi.mock('../src/Menu', () => ({
  afterMenuCloses: (open: () => void) => open(),
  Menu: ({ items }: { items: MenuEntry[] }) => {
    calls.items = items
    return null
  },
}))

const repository = { id: 'garden', name: 'garden-app' }
const rowOf = (projectId: string | null, threads: { taskId: string; title: string }[] = []) =>
  ({
    host: 'local',
    projectId,
    projectName: projectId,
    issue: {
      id: 'i4',
      tracker: 'github',
      key: 'example/garden-app#4',
      url: 'https://github.com/example/garden-app/issues/4',
      threads,
      pullRequests: [],
    },
  }) as unknown as IssueRow

const show = (row: IssueRow, projects: object[] = [repository, { id: 'kitchen', name: 'kitchen-site' }]) => {
  const source = { projects, tasks: [] } as unknown as HostThreads
  const Issue = () => {
    const starting = useIssueStart(row, source, true)
    return createElement(
      Fragment,
      null,
      createElement(IssueStart, { row, source, online: true, hostName: 'This host', starting }),
      createElement(IssueBrief, { row, online: true, starting }),
    )
  }
  render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Issue)))
}
const entry = (label: string) =>
  (calls.items as { label?: string; onSelect?: () => void }[]).find((e) => e.label === label)

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

it('starts in the issue’s repository, and in another one from the menu', async () => {
  show(rowOf('garden'))
  fireEvent.click(screen.getByRole('button', { name: 'Start thread' }))
  await waitFor(() => expect(calls.begin).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'garden' })))
  entry('kitchen-site')!.onSelect!()
  await waitFor(() => expect(calls.begin).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'kitchen' })))
})

it('opens the thread an issue already has, and starts another only from the menu', () => {
  show(rowOf('garden', [{ taskId: 't1', title: 'Pump' }]))
  fireEvent.click(screen.getByRole('button', { name: 'Open thread' }))
  expect(calls.select).toHaveBeenCalledWith('local', { kind: 'task', taskId: 't1' })
  expect(screen.queryByRole('button', { name: 'Start thread' })).toBeNull()
  expect(entry('Start another thread')).toBeDefined()
})

it('offers to clone a repository the host does not have', () => {
  show(rowOf(null), [])
  fireEvent.click(screen.getByRole('button', { name: 'Clone repository' }))
  expect(calls.clone).toHaveBeenCalledWith('example/garden-app')
})

it('starts with the edited brief, and Cancel drops the edit', async () => {
  show(rowOf('garden'))
  act(() => entry('Edit brief…')!.onSelect!())
  const box = await screen.findByDisplayValue('Fix the pump')
  fireEvent.change(box, { target: { value: 'Fix the north pump' } })
  fireEvent.keyDown(box, { key: 'Enter', metaKey: true })
  await waitFor(() =>
    expect(calls.begin).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'Fix the north pump' })),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('textbox')).toBeNull()
})
