// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { IssueRow, IssueThreadLink } from '@ramu/shared/issues'
import { createElement, Fragment } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MenuEntry } from '../src/Menu'
import { projectIssues } from '../src/chat/issueProject'
import { IssueBrief, IssueRowStart, IssueStart, useIssueStart, type IssuePlaces } from '../src/work/IssueStart'

const calls = vi.hoisted(() => ({
  select: vi.fn(),
  begin: vi.fn(),
  clone: vi.fn(),
  menus: {} as Record<string, unknown>,
}))
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {}, copyText: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/chat/newChat', () => ({ openedChatOn: vi.fn(), useIssueProjectHost: vi.fn() }))
vi.mock('../src/navigation/SidebarChats', () => ({ useIssueProjectHosts: vi.fn() }))
vi.mock('../src/NewThread', () => ({ newThreadFromIssue: calls.begin }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => async () => ({ prompt: 'Fix the pump' }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: calls.select }) }))
vi.mock('../src/workspace/addProject', () => ({
  useAddProject: () => ({ busy: false, add: vi.fn(), cloneProject: calls.clone }),
}))
vi.mock('../src/Menu', () => ({
  afterMenuCloses: (open: () => void) => open(),
  Menu: ({ items, label }: { items: MenuEntry[]; label: string }) => {
    calls.menus[label] = items
    return null
  },
}))

const garden = { id: 'garden', name: 'garden-app', repository: 'github.com/example/garden-app' }
const kitchen = { id: 'kitchen', name: 'kitchen-site', repository: 'github.com/example/kitchen-site' }
const rowOf = (projectId: string | null, threads: IssueThreadLink[] = [], issue: object = {}) =>
  ({
    host: 'local',
    projectId,
    projectName: projectId,
    issue: {
      id: 'i4',
      tracker: 'github',
      key: 'example/garden-app#4',
      url: 'https://github.com/example/garden-app/issues/4',
      title: 'Pump leaks',
      threads,
      pullRequests: [],
      ...issue,
    },
  }) as unknown as IssueRow
const placesOf = (projects: object[], change: object = {}, others: object[] = []) =>
  ({
    project: 'local',
    hosts: [{ host: 'local', name: 'This host', online: true, projects, tasks: [] }, ...others],
    ...change,
  }) as unknown as IssuePlaces
const studio = { host: 'studio', name: 'Studio', online: true, projects: [garden], tasks: [] }

const show = (row: IssueRow, places = placesOf([garden, kitchen])) => {
  const Issue = () => {
    const starting = useIssueStart(row, places)
    return createElement(
      Fragment,
      null,
      createElement(IssueStart, { row, starting }),
      createElement(IssueBrief, { row, starting }),
    )
  }
  render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Issue)))
}
type Entry = { label?: string; onSelect?: () => void }
const entry = (label: string) => (calls.menus['More actions'] as Entry[]).find((e) => e.label === label)
const button = (name: string) => screen.getByRole('button', { name })

beforeEach(() => {
  vi.clearAllMocks()
  calls.menus = {}
  projectIssues.set('local', null)
})
afterEach(cleanup)

it('opens a new project with the brief written and nothing sent', async () => {
  show(rowOf('garden'))
  fireEvent.click(button('Start project'))
  await waitFor(() => expect(calls.select).toHaveBeenCalledWith('local', { kind: 'new', projectId: 'new-chat' }))
  expect(projectIssues.get('local')).toMatchObject({ typed: 'Fix the pump', row: { issue: { title: 'Pump leaks' } } })
  expect(calls.begin).not.toHaveBeenCalled()
})

it('keeps Start thread in the menu, in the issue’s repository or one named there', async () => {
  show(rowOf('garden'))
  act(() => entry('Start thread')!.onSelect!())
  await waitFor(() => expect(calls.begin).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'garden' })))
  act(() => entry('kitchen-site')!.onSelect!())
  await waitFor(() => expect(calls.begin).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'kitchen' })))
})

it('offers no thread where the repository is not known, and still starts a project', async () => {
  show(rowOf(null), placesOf([kitchen]))
  expect(entry('Start thread')).toBeUndefined()
  expect(entry('Start with plan first')).toBeUndefined()
  expect(entry('kitchen-site')).toBeDefined()
  fireEvent.click(button('Start project'))
  await waitFor(() => expect(projectIssues.get('local')).not.toBeNull())
  expect(calls.begin).not.toHaveBeenCalled()
  expect(calls.clone).not.toHaveBeenCalled()
})

it('opens the project or thread an issue already has, on its host, and starts another from the menu', () => {
  show(
    rowOf('garden', [
      { taskId: 't1', title: 'Pump' },
      { taskId: 'p1', title: 'Pump leaks', project: true, host: 'studio' },
    ]),
  )
  fireEvent.click(button('Open project'))
  expect(calls.select).toHaveBeenCalledWith('studio', { kind: 'task', taskId: 'p1' })
  expect(screen.queryByRole('button', { name: 'Start project' })).toBeNull()
  expect(entry('Start another project')).toBeDefined()
})

it('starts with the edited brief, and Cancel drops the edit', async () => {
  show(rowOf('garden'))
  act(() => entry('Edit brief…')!.onSelect!())
  const box = await screen.findByDisplayValue('Fix the pump')
  fireEvent.change(box, { target: { value: 'Fix the north pump' } })
  fireEvent.keyDown(box, { key: 'Enter', metaKey: true })
  await waitFor(() => expect(projectIssues.get('local')).toMatchObject({ typed: 'Fix the north pump' }))
  fireEvent.click(button('Cancel'))
  expect(screen.queryByRole('textbox')).toBeNull()
})

it('starts the same from the row, and says why when it cannot', async () => {
  const { rerender } = render(createElement(IssueRowStart, { row: rowOf(null), places: placesOf([kitchen]) }))
  fireEvent.click(button('Start project'))
  await waitFor(() => expect(projectIssues.get('local')).not.toBeNull())
  rerender(createElement(IssueRowStart, { row: rowOf(null), places: placesOf([kitchen], { project: null }) }))
  const blocked = button('Start thread')
  expect(blocked.title).toBe('Open the issue to choose a repository')
  fireEvent.click(blocked)
  expect(calls.begin).not.toHaveBeenCalled()
})

describe('on hosts that start only threads', () => {
  const only = { project: null }

  it('starts the thread in the issue’s repository, here or on the host that has it', async () => {
    show(rowOf(null), placesOf([kitchen], only, [studio]))
    fireEvent.click(button('Start thread'))
    await waitFor(() =>
      expect(calls.begin).toHaveBeenCalledWith(
        expect.objectContaining({ host: 'studio', projectId: 'garden', known: expect.anything() }),
      ),
    )
  })

  it('offers to clone a repository no host has, even beside other repositories', () => {
    show(rowOf(null), placesOf([kitchen], only))
    fireEvent.click(button('Clone repository'))
    expect(calls.clone).toHaveBeenCalledWith('example/garden-app', undefined)
    expect(calls.begin).not.toHaveBeenCalled()
  })

  it('has the person name the repository of an issue that names none', () => {
    show(rowOf('kitchen', [], { tracker: 'jira', key: 'GAR-4' }), placesOf([kitchen], only))
    expect(screen.queryByRole('button', { name: 'Start thread' })).toBeNull()
    expect((calls.menus['Start in a repository'] as Entry[]).map((e) => e.label)).toEqual(['kitchen-site'])
  })
})
