import { expect, it } from 'vitest'
import { threadBoard } from '../src/chat/threadBoard'
import {
  BOARD_VIEW,
  boardChoices,
  boardDoneFilter,
  narrowing,
  showsListTools,
  viewBoard,
  WORK_ARTIFACT_VIEW,
  WORK_PULL_VIEW,
  workArtifactChoices,
  workPullChoices,
  workPullFilter,
} from '../src/chat/workViews'
import { NO_REPOSITORY } from '../src/routineList'
import type { Task } from '../src/types'

const thread = (id: string, projectId: string, host = 'mac', more: Partial<Task> = {}) => ({
  ...({ id, title: `Fix ${id}`, projectId, status: 'idle', createdAt: 1, lastActiveAt: 1, ...more } as Task),
  host,
})
type Thread = ReturnType<typeof thread>
const NAMES: Record<string, string> = { p1: 'api', p2: 'web', q1: 'api' }
const read = (entry: Thread) => ({ host: entry.host, repository: NAMES[entry.projectId], task: entry })
const board = threadBoard([
  thread('login', 'p1', 'mac', { status: 'running' }),
  thread('search', 'q1', 'mini'),
  thread('notes', 'no-project'),
  thread('styles', 'p2', 'mac', { doneAt: 5 }),
])
const ids = (view: Partial<typeof BOARD_VIEW>) =>
  viewBoard(board, { ...BOARD_VIEW, ...view }, read).flatMap(({ threads }) => threads.map(({ id }) => id))
const t = (text: string) => text

it('narrows a project’s threads by words, state, repository and host, and drops the groups left empty', () => {
  expect(ids({})).toHaveLength(4)
  expect(ids({ query: 'FIX lo' })).toEqual(['login'])
  expect(ids({ query: 'web' })).toEqual(['styles'])
  expect(ids({ state: 'done' })).toEqual(['styles'])
  // The same repository on two hosts is one choice.
  expect(ids({ repository: 'api' }).sort()).toEqual(['login', 'search'])
  expect(ids({ repository: NO_REPOSITORY })).toEqual(['notes'])
  expect(ids({ host: 'mini' })).toEqual(['search'])
})

it('asks a host for the same done threads, naming the repository by its id there', () => {
  const mac = [
    { id: 'p1', name: 'api' },
    { id: 'p2', name: 'web' },
  ]
  expect(boardDoneFilter({ ...BOARD_VIEW, query: ' fix ', repository: 'web' }, mac)).toEqual({
    query: 'fix',
    projects: ['p2'],
  })
  expect(boardDoneFilter({ ...BOARD_VIEW, repository: 'gone' }, mac)).toEqual({ projects: [] })
  expect(boardDoneFilter({ ...BOARD_VIEW, repository: NO_REPOSITORY }, mac)).toEqual({ projects: ['no-project'] })
  expect(boardDoneFilter(BOARD_VIEW, mac)).toEqual({})
})

it('offers a filter only where its values differ, and one that is on for as long as it is', () => {
  const keys = (sections: typeof board, view = BOARD_VIEW) =>
    boardChoices(sections, view, read, t, t).map(({ key, options }) => [key, options.length - 1])
  expect(keys(board)).toEqual([
    ['state', board.length],
    ['repository', 3],
    ['host', 2],
  ])
  const alone = threadBoard([thread('login', 'p1')])
  expect(keys(alone)).toEqual([])
  expect(keys(alone, { ...BOARD_VIEW, host: 'mini' })).toEqual([['host', 2]])
  const values = { states: ['open', 'merged'], checks: ['success'], repositories: ['acme/api'] } as never
  const kinds = (kinds: string[], pinned: boolean) =>
    workArtifactChoices({ kinds, pinned } as never, WORK_ARTIFACT_VIEW, t).flatMap(({ options }) =>
      options.map(({ label }) => label),
    )
  expect(kinds(['page'], false)).toEqual([])
  expect(kinds(['page'], true)).toEqual(['All kinds', 'Pinned'])
  expect(kinds(['doc', 'page'], false)).toEqual(['All kinds', 'Page', 'Doc'])
  expect(workPullChoices(values, WORK_PULL_VIEW, t).map(({ key }) => key)).toEqual(['state'])
})

it('counts what narrows a list, and keeps its tools while anything does', () => {
  expect(narrowing({ ...WORK_PULL_VIEW, query: '  ', state: 'open' })).toBe(1)
  expect(narrowing({ ...BOARD_VIEW, repository: NO_REPOSITORY })).toBe(1)
  expect(showsListTools(5, WORK_PULL_VIEW)).toBe(false)
  expect(showsListTools(6, WORK_PULL_VIEW)).toBe(true)
  expect(showsListTools(1, { ...WORK_PULL_VIEW, checks: 'failure' })).toBe(true)
  expect(workPullFilter({ ...WORK_PULL_VIEW, query: ' a ', checks: 'failure' })).toEqual({
    query: 'a',
    checks: 'failure',
  })
})
