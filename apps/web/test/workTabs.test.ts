// @vitest-environment jsdom
import { createElement, type ComponentProps, type ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { heldPulls, workArtifactList, workPullList, type WorkCall } from '@ramu/shared/chat/workList'
import { listWorkPulls, type WorkArtifactFilter, type WorkPullFilter } from '@ramu/shared/chat/workPages'
import type { Routine, Task } from '@ramu/shared/types'

const state = vi.hoisted(() => ({ openView: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    openView: state.openView,
    projects: [{ id: 'p', name: 'api' }],
    bindings: {},
    taskUi: {},
    workspaceOf: (id: string) => id,
  }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/git/PullRequestsPage', () => ({ showPullRequest: vi.fn() }))
vi.mock('../src/workspace/BorrowedCheckout', () => ({
  BorrowedCheckout: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/git/PullRequestView', async () => {
  const { useKeptState } = await import('../src/lib/folds')
  return {
    PullRequestView: ({ taskId, view }: { taskId: string; view: { url: string; repoId: string } }) => {
      const [draft, setDraft] = useKeptState(`draft:${view.url}`, '')
      return createElement(
        'article',
        { 'data-read': `${taskId} ${view.repoId}` },
        view.url,
        createElement('textarea', {
          'aria-label': 'Comment',
          value: draft,
          onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
        }),
      )
    },
  }
})
vi.mock('../src/routines/RoutineBeside', () => ({
  RoutineBeside: ({ id }: { id: string }) => createElement('article', null, id),
}))
vi.mock('../src/routines/RoutinesPage', async () => {
  const { Row } = await import('../src/components/list-row')
  return {
    RoutineRow: ({ routine, selected, onSelect }: { routine: Routine; selected?: boolean; onSelect: () => void }) =>
      createElement(Row, { title: routine.name, lines: 2, selected, onClick: onSelect }),
  }
})
import { OutputsTab, PullRequestsTab, RoutinesTab } from '../src/workspace/WorkTabs'

beforeEach(() => {
  vi.useFakeTimers()
  Element.prototype.getAnimations = () => []
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const settle = () => act(() => vi.advanceTimersByTimeAsync(300))
const search = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
const titles = () => [...document.querySelectorAll('.row-title')].map((row) => row.textContent)

const made = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `a${index}`,
    title: `Page ${index}`,
    icon: '📦',
    kind: 'page',
    pinned: index === 3,
    changedAt: 1000 - index,
  }))
let answer: () => Promise<unknown> | null = () => null
function artifacts(all: ReturnType<typeof made>) {
  const call = vi.fn(async (_host: string, _method: string, ...args: unknown[]) => {
    const failing = answer()
    if (failing) return failing
    const { query, pinned } = args[1] as WorkArtifactFilter
    const items = all.filter((item) => (!pinned || item.pinned) && item.title.includes(query ?? ''))
    return { items, next: null, total: all.length, values: { pinned: all.length > 3, kinds: ['page'] } }
  })
  const list = workArtifactList(call as unknown as WorkCall, () => ({ threads: [], sessions: {} }))
  const items = { list, hosts: [{ id: 'local', scope: { chat: 't' }, online: true, held: [] }], total: all.length }
  return { items: items as ComponentProps<typeof OutputsTab>['items'], call }
}
afterEach(() => void (answer = () => null))

it('lists the artifacts and opens one beside the thread; a short list has no tools', async () => {
  render(createElement(OutputsTab, { taskId: 'short', items: artifacts(made(2)).items }))
  await settle()
  expect(titles()).toEqual(['Page 0', 'Page 1'])
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Page 1/ }))
  expect(state.openView).toHaveBeenCalledWith('short', { kind: 'artifact', artifactId: 'a1', title: 'Page 1' })
})

it('says so when a tab kept open has no artifacts', async () => {
  render(createElement(OutputsTab, { taskId: 'none', items: artifacts([]).items }))
  await settle()
  expect(screen.getByText('No artifacts yet')).toBeTruthy()
})

it('searches on the host once typing rests, keeps the rows meanwhile, and clears when nothing fits', async () => {
  const { items, call } = artifacts(made(8))
  const view = render(createElement(OutputsTab, { taskId: 'long', items }))
  await settle()
  const before = call.mock.calls.length
  search('Pa')
  search('Page 5')
  expect(titles()).toHaveLength(8)
  await settle()
  expect(call.mock.calls.length).toBe(before + 1)
  expect(titles()).toEqual(['Page 5'])
  // Another tab, then back: the search is as it was left.
  view.unmount()
  render(createElement(OutputsTab, { taskId: 'long', items }))
  await settle()
  expect(titles()).toEqual(['Page 5'])
  search('nothing')
  await settle()
  expect(screen.getByText('No artifacts match these filters')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  await settle()
  expect(titles()).toHaveLength(8)
})

it('offers another try when the first read fails', async () => {
  answer = () => Promise.reject(new Error('Host is busy'))
  render(createElement(OutputsTab, { taskId: 'fails', items: artifacts(made(2)).items }))
  await settle()
  expect(screen.getByRole('status').textContent).toContain('Host is busy')
  answer = () => null
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await settle()
  expect(titles()).toHaveLength(2)
})

const pulls = heldPulls(
  Array.from({ length: 7 }, (_, index) => ({
    id: `t${index}`,
    title: `Thread ${index}`,
    doneAt: 100 + index,
    lastActiveAt: 0,
    pullRequest: {
      url: `https://github.com/acme/${index % 2 ? 'web' : 'api'}/pull/${index}`,
      number: index,
      title: `Change ${index}`,
      state: index === 2 ? 'open' : 'merged',
      checks: 'success',
    },
  })) as unknown as Task[],
)
const pullItems = () => {
  const list = workPullList((async (_host: string, _method: string, _scope: unknown, filter: WorkPullFilter) => {
    const { listed, ...rest } = listWorkPulls(pulls, filter)
    return { items: listed, next: null, ...rest }
  }) as unknown as WorkCall)
  // The window holds one of the threads; the others are done and only the host knows them.
  return { list, hosts: [{ id: 'local', scope: { chat: 't' }, online: true, held: pulls.slice(0, 1) }], total: 7 }
}

const shownPull = () => screen.queryByRole('article')?.textContent ?? null
const number = () => shownPull()?.split('/').at(-1)
const place = (words: string) => screen.getByRole('button', { name: `Switch pull request, ${words}` })
const step = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('lists pull requests of threads the window does not hold, open first, and narrows them by repository', async () => {
  render(createElement(PullRequestsTab, { taskId: 't', items: pullItems() }))
  await settle()
  expect(titles()).toEqual([2, 6, 5, 4, 3, 1, 0].map((n) => `Change ${n}`))
  // A row has its repository and number, not the thread it came from, which a search still finds it by.
  expect(screen.getByRole('button', { name: /Change 5/ }).textContent).toContain('acme/web#5')
  expect(screen.queryByText(/Thread \d/)).toBeNull()
  search('Thread 5')
  await settle()
  expect(titles()).toEqual(['Change 5'])
  search('')
  await settle()
  // Only the open one has checks to tell, and one value would change nothing.
  expect(screen.queryByRole('button', { name: /^Checks/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^State/ }))
  fireEvent.click(await vi.waitFor(() => screen.getByRole('menuitemradio', { name: 'Open' })))
  await settle()
  expect(titles()).toEqual(['Change 2'])
  fireEvent.click(screen.getByRole('button', { name: /Change 2/ }))
  expect(shownPull()).toBe('https://github.com/acme/api/pull/2')
  expect(screen.getByRole('article').dataset.read).toBe('t2 outside:acme/api')
})

it('keeps a row’s number whole, and leaves out a repository that every row has', async () => {
  render(createElement(PullRequestsTab, { taskId: 'names', items: pullItems() }))
  await settle()
  expect(screen.getByText('#5').className).toContain('flex-none')
  expect(screen.getByText('#5').previousElementSibling!.className).toContain('truncate')
  // Narrowed to one repository, the list still holds two.
  search('acme/web')
  await settle()
  expect(screen.getAllByText('acme/web').length).toBeGreaterThan(0)
  cleanup()
  const all = pullItems()
  const one = pulls.filter(({ url }) => url.includes('/api/'))
  const list = workPullList((async (_host: string, _method: string, _scope: unknown, filter: WorkPullFilter) => {
    const { listed, ...rest } = listWorkPulls(one, filter)
    return { items: listed, next: null, ...rest }
  }) as unknown as WorkCall)
  render(
    createElement(PullRequestsTab, {
      taskId: 'one',
      items: { ...all, list, hosts: [{ ...all.hosts[0]!, held: one.slice(0, 1) }], total: one.length },
    }),
  )
  await settle()
  expect(screen.getByText('#2')).toBeTruthy()
  expect(screen.queryByText('acme/api')).toBeNull()
})

it('goes through the finished pull requests from one of them, in the list order, each keeping what was typed', async () => {
  render(createElement(PullRequestsTab, { taskId: 'steps', items: pullItems() }))
  await settle()
  fireEvent.click(screen.getByRole('button', { name: /Change 5/ }))
  expect(place('2 of 6')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Comment'), { target: { value: 'Not sent yet' } })
  step('Next pull request')
  expect(number()).toBe('4')
  expect((screen.getByLabelText('Comment') as HTMLTextAreaElement).value).toBe('')
  step('Previous pull request')
  expect((screen.getByLabelText('Comment') as HTMLTextAreaElement).value).toBe('Not sent yet')
  step('Previous pull request')
  expect(number()).toBe('6')
  expect(screen.getByRole('button', { name: 'Previous pull request' }).getAttribute('aria-disabled')).toBe('true')
  // The open one stays the open one when the panel is drawn again, and closing leaves the list.
  cleanup()
  render(createElement(PullRequestsTab, { taskId: 'steps', items: pullItems() }))
  await settle()
  expect(number()).toBe('6')
  fireEvent.keyDown(screen.getByRole('article'), { key: 'Escape' })
  expect(shownPull()).toBeNull()
  expect(titles()).toHaveLength(7)
})

it('opens the place between the arrows as a list to search, with the finished ones under their fold', async () => {
  render(createElement(PullRequestsTab, { taskId: 'choose', items: pullItems() }))
  await settle()
  fireEvent.click(screen.getByRole('button', { name: /Change 2/ }))
  // One open pull request has no other to step to, but there are finished ones to pick.
  expect(screen.queryByRole('button', { name: 'Next pull request' })).toBeNull()
  fireEvent.click(place('1 of 1'))
  await settle()
  const options = () => screen.getAllByRole('option').map((option) => option.textContent)
  expect(options().filter((text) => text?.startsWith('Change'))).toHaveLength(1)
  fireEvent.click(screen.getByRole('option', { name: /Merged and closed/ }))
  expect(options().filter((text) => text?.startsWith('Change'))).toHaveLength(7)
  fireEvent.change(document.querySelector('[cmdk-input]')!, { target: { value: '#4' } })
  await settle()
  await settle()
  expect(options().filter((text) => text?.startsWith('Change'))).toEqual([expect.stringContaining('Change 4')])
  fireEvent.click(screen.getByRole('option', { name: /Change 4/ }))
  expect(number()).toBe('4')
  // The list itself was not searched.
  expect(titles()).toHaveLength(7)
})

it('reads a long list on for the arrows, and says how many there are before all are read', async () => {
  const all = heldPulls(
    Array.from({ length: 5 }, (_, index) => ({
      id: `t${index}`,
      title: 'Thread',
      doneAt: 100 - index,
      lastActiveAt: 0,
      pullRequest: {
        url: `https://github.com/acme/api/pull/${index}`,
        number: index,
        title: `Long ${index}`,
        state: 'merged',
      },
    })) as unknown as Task[],
  )
  const list = workPullList((async (
    _h: string,
    _m: string,
    _s: unknown,
    filter: WorkPullFilter,
    cursor: string | null,
  ) => {
    const { listed, ...rest } = listWorkPulls(all, filter)
    const from = Number(cursor ?? 0)
    return {
      items: listed.slice(from, from + 2),
      next: from + 2 < all.length ? { at: 99 - from, id: all[from + 1]!.url, cursor: String(from + 2) } : null,
      ...rest,
    }
  }) as unknown as WorkCall)
  const hosts = [{ id: 'local', scope: { chat: 't' }, online: true, held: [] }]
  render(createElement(PullRequestsTab, { taskId: 'paged', items: { list, hosts, total: 5 } }))
  await settle()
  expect(titles()).toEqual(['Long 0', 'Long 1'])
  fireEvent.click(screen.getByRole('button', { name: /Long 0/ }))
  expect(place('1 of 5')).toBeTruthy()
  for (const next of ['1', '2', '3', '4']) {
    step('Next pull request')
    await settle()
    expect(number()).toBe(next)
  }
  expect(place('5 of 5')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Next pull request' }).getAttribute('aria-disabled')).toBe('true')
})

const routines = Array.from({ length: 6 }, (_, index) => ({
  id: `r${index}`,
  name: `Routine ${index}`,
  prompt: 'Work',
  projectId: 'p',
  state: index ? 'active' : 'paused',
  rule: { kind: 'daily', time: '09:00' },
})) as Routine[]

const px = (element: Element, side: 'l' | 'r') => {
  const at = element.className.match(new RegExp(`(?:^|\\s)p[x${side}]-(\\d+)(?:\\s|$)`))
  return at ? Number(at[1]) * 4 : 0
}

it('starts and ends the tools and the rows of every tab at the same edges, across the whole panel', async () => {
  const tabs = [
    createElement(PullRequestsTab, { taskId: 'edges', items: pullItems() }),
    createElement(OutputsTab, { taskId: 'edges', items: artifacts(made(8)).items }),
    createElement(RoutinesTab, { taskId: 'edges', items: { routines, runs: [] } }),
  ]
  for (const tab of tabs) {
    const { container, unmount } = render(tab)
    await settle()
    const toolbar = screen.getByRole('textbox').closest('.h-11')!
    const row = container.querySelector('.list-row')!
    for (const side of ['l', 'r'] as const) {
      let inset = 0
      for (let at: Element | null = row; at && at !== container; at = at.parentElement) inset += px(at, side)
      expect(inset).toBe(px(toolbar, side))
    }
    for (let at: Element | null = row; at && at !== container; at = at.parentElement)
      expect(at.className).not.toMatch(/mx-auto|max-w-/)
    unmount()
  }
})

it('opens a routine beside the list, which stays, and Esc closes it', async () => {
  render(createElement(RoutinesTab, { taskId: 'beside', items: { routines, runs: [] } }))
  fireEvent.click(screen.getByRole('button', { name: /Routine 2/ }))
  expect(screen.getByRole('article').textContent).toBe('r2')
  expect(titles()).toHaveLength(6)
  fireEvent.click(screen.getByRole('button', { name: /Routine 3/ }))
  expect(screen.getAllByRole('article').map((routine) => routine.textContent)).toEqual(['r3'])
  fireEvent.keyDown(screen.getByRole('article'), { key: 'Escape' })
  expect(screen.queryByRole('article')).toBeNull()
  expect(titles()).toHaveLength(6)
})
