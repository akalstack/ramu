// @vitest-environment jsdom
import { createElement, useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { olderDoneThreads } from '@ramu/shared/doneThreads'
import { threadMatches, type DoneFilter } from '@ramu/shared/donePages'

const thread = (id: string, title: string, doneAt: number | null) =>
  ({ id, title, projectId: 'p', status: 'idle', doneAt, lastActiveAt: doneAt ?? 1_000 }) as unknown as Task
/** Everything the host has; the window starts with the open threads alone. */
let host: Task[] = []
let held: Task[] = []
let hits: { taskId: string; sessionId: string; seq: number; role: 'user'; snippet: string }[] = []
let listed = 0
const opened = vi.fn()
const invoke = vi.fn(async (method: string, ...args: unknown[]) => {
  if (method === 'agent.searchMessagesPage') return { items: hits, next: null }
  if (method === 'tasks.list') {
    listed++
    const keep = (args[0] as { keep: string[] }).keep
    return host.filter((task) => !task.doneAt || keep.includes(task.id))
  }
  throw new Error(method)
})
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke }) }))
vi.mock('../src/components/project-icon', () => ({
  ProjectIcon: ({ project }: { project: { id: string } }) => createElement('i', { 'data-project-icon': project.id }),
}))
vi.mock('../src/navigation/openThread', () => ({ openThread: (_ws: unknown, id: string) => opened(id) }))
vi.mock('../src/work/showArchivedThreads', () => ({ showArchivedThreads: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => {
    const [tasks, setTasks] = useState(held)
    const add = (more: Task[]) =>
      setTasks((now) => [...now, ...more.filter((task) => !now.some((other) => other.id === task.id))])
    return {
      tasks,
      projects: [{ id: 'p', name: 'Shop' }],
      showTask: (task: Task) => add([task]),
      openView: vi.fn(),
      readDone: async (cursor: { doneAt: number; id: string }, limit: number, filter: DoneFilter) => {
        const { page, remaining } = olderDoneThreads(
          host.filter((task) => threadMatches(task, 'Shop', filter.query)),
          cursor,
          limit,
        )
        add(page)
        return { tasks: page.map((task) => ({ id: task.id, doneAt: task.doneAt! })), remaining }
      },
    }
  },
}))
import { SearchChats } from '../src/chat/SearchChats'

beforeEach(() => {
  vi.useFakeTimers()
  Element.prototype.scrollIntoView = () => {}
  listed = 0
  hits = []
  held = [thread('open', 'Deploy now', null)]
  host = [...held, ...Array.from({ length: 45 }, (_, at) => thread(`d${at}`, `Deploy ${at}`, 900 - at))]
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})
const type = async (query: string) => {
  fireEvent.change(screen.getByLabelText('Search projects and threads', { selector: 'input' }), {
    target: { value: query },
  })
  await act(() => vi.advanceTimersByTimeAsync(400))
}
const rows = () => screen.queryAllByRole('option').map((row) => row.textContent)

it('finds every finished thread by title, twenty more at a press, until none is left', async () => {
  render(createElement(SearchChats, { onClose: vi.fn() }))
  await type('deploy')
  expect(rows()).toHaveLength(20)
  expect(rows()[0]).toContain('Deploy now')
  expect(rows()[1]).toContain('Deploy 0')
  for (const count of [40, 46]) {
    fireEvent.click(screen.getByText('Show more threads'))
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(rows()).toHaveLength(count)
  }
  expect(rows().at(-1)).toContain('Deploy 44')
  expect(screen.queryByText('Show more threads')).toBeNull()
})

it('shows a matching message of a thread this window did not hold, and reads that thread once', async () => {
  hits = [{ taskId: 'd44', sessionId: 's', seq: 1, role: 'user', snippet: 'the rollback plan' }]
  render(createElement(SearchChats, { onClose: vi.fn() }))
  await type('rollback')
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toContain('Deploy 44')
  await type('rollback plan')
  expect(listed).toBe(1)
  fireEvent.click(screen.getByRole('option'))
  expect(opened).toHaveBeenCalledWith('d44')
})
