// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'

const state = vi.hoisted(() => ({
  /** Every read of the host's list still waiting, in order. */
  reads: [] as { task: string; ok: (items: unknown[]) => void; fail: (error: Error) => void }[],
  saved: [] as unknown[][],
  tasks: {} as Record<string, { context?: { items: unknown[]; removed: string[] } }>,
  iconHosts: new Set<string>(),
}))
vi.mock('../src/ipc', () => ({
  invoke: vi.fn(),
  invokeOn: (_host: string, method: string, task: string, items?: unknown[]) => {
    if (method === 'chats.setContext') {
      state.saved.push([task, items])
      return Promise.resolve(items)
    }
    return new Promise((ok, fail) => state.reads.push({ task, ok, fail }))
  },
}))
vi.mock('../src/dataQueries', () => ({ cachedDataOn: () => undefined }))
vi.mock('../src/workspace/addProject', () => ({ pickHostFolder: () => Promise.resolve('/added') }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspaceOf: () => ({
    projects: Array.from({ length: 9 }, (_, at) => ({ id: `r${at}`, name: `repo${at}`, root: `/code/repo${at}` })),
  }),
  useWorkspaceTask: (_host: string, task: string) => state.tasks[task],
}))
vi.mock('../src/workspace/HostProvider', async () => {
  const { createContext, createElement: el } = await import('react')
  const Host = createContext('own')
  return {
    Host,
    HostProvider: ({ hostId, children }: { hostId: string; children: never }) =>
      el(Host.Provider, { value: hostId }, children),
  }
})
vi.mock('../src/components/project-icon', async () => {
  const { useContext } = await import('react')
  const { Host } = (await import('../src/workspace/HostProvider')) as never as { Host: React.Context<string> }
  return {
    ProjectIcon: () => {
      state.iconHosts.add(useContext(Host))
      return null
    },
  }
})
const { ChatContextHost } = await import('../src/chat/ChatContextDialog')

const repo = (at: number): ChatContextItem => ({ kind: 'repository', id: `r${at}` })
const notes: ChatContextItem = { kind: 'folder', path: '/notes' }
const open = (taskId: string) =>
  act(() => window.dispatchEvent(new CustomEvent('ramu:chat-context', { detail: { hostId: 'studio', taskId } })))
const dialog = () => screen.getByRole('alertdialog')
const rows = () => within(dialog()).getAllByRole('checkbox')
const names = () => rows().map((row) => row.getAttribute('aria-label'))
const ticked = () =>
  rows()
    .filter((row) => row.getAttribute('aria-checked') === 'true')
    .map((row) => row.getAttribute('aria-label'))
const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }))
const search = () => within(dialog()).getByRole<HTMLInputElement>('textbox')
const button = (name: string) => within(dialog()).getByRole<HTMLButtonElement>('button', { name })
const answer = (items: ChatContextItem[], at = state.reads.length - 1) =>
  act(async () => state.reads[at]!.ok(items.map((item) => ({ ...item }))))

beforeEach(() => {
  state.reads = []
  state.saved = []
  state.tasks = { known: { context: { items: [repo(5), { ...notes, ctx: 'c' }], removed: [] } }, old: {} }
  state.iconHosts.clear()
  render(createElement(ChatContextHost))
})
afterEach(cleanup)

it('opens with what the window knows, and stays the same dialog with its order when the host answers', async () => {
  open('known')
  const before = { element: dialog(), names: names() }
  expect(names().slice(0, 3)).toEqual(['notes', 'repo5', 'repo0'])
  expect(ticked()).toEqual(['notes', 'repo5'])
  // Each repository's icon is the one of the host that has it.
  expect([...state.iconHosts]).toEqual(['studio'])
  tick('repo5')
  tick('repo2')
  search().focus()
  fireEvent.change(search(), { target: { value: 'o' } })
  await answer([repo(5), notes, repo(7)])
  expect(dialog()).toBe(before.element)
  expect(document.activeElement).toBe(search())
  expect(search().value).toBe('o')
  expect(names()).toEqual(before.names)
  // The answer brings what is new, and what the person ticked stands.
  expect(ticked()).toEqual(['notes', 'repo2', 'repo7'])
})

it('keeps its room and its order while an older host’s answer is on its way', async () => {
  open('old')
  const element = dialog()
  const list = () => rows()[0]!.closest('label')!.parentElement!.className
  const [room, order] = [list(), names()]
  expect(rows().every((row) => row.getAttribute('aria-disabled') === 'true' || row.hasAttribute('data-disabled'))).toBe(
    true,
  )
  expect(button('Save').disabled).toBe(true)
  search().focus()
  fireEvent.change(search(), { target: { value: 'o' } })
  await answer([repo(5), notes])
  expect(dialog()).toBe(element)
  expect([document.activeElement, search().value]).toEqual([search(), 'o'])
  // A fixed height, not one that follows the rows, and the folder nobody knew of comes last.
  expect(room.split(' ')).toContain('h-[min(50vh,420px)]')
  expect(list()).toBe(room)
  expect(names()).toEqual([...order, 'notes'])
  expect(ticked()).toEqual(['repo5', 'notes'])
})

it('says why the list could not be read in the same dialog, and never saves in its place', async () => {
  open('old')
  const element = dialog()
  await act(async () => state.reads[0]!.fail(new Error('Studio is away')))
  expect(dialog()).toBe(element)
  expect(within(element).getByRole('alert').textContent).toContain('Studio is away')
  expect(button('Save').disabled).toBe(true)
  expect(state.saved).toEqual([])
})

it('saves what the person changed over what the host holds then', async () => {
  open('known')
  tick('repo5')
  tick('repo1')
  fireEvent.click(button('Save'))
  expect(state.saved).toEqual([])
  await answer([repo(5), notes, repo(7)])
  await waitFor(() => expect(state.saved).toEqual([['known', [notes, repo(7), repo(1)]]]))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
})

it('gives an answer for an earlier opening to no later one', async () => {
  open('old')
  fireEvent.click(button('Cancel'))
  open('known')
  tick('repo2')
  await answer([repo(8)], 0)
  expect(ticked()).toEqual(['notes', 'repo5', 'repo2'])
  // Opened again, it starts afresh.
  fireEvent.click(button('Cancel'))
  open('known')
  expect(ticked()).toEqual(['notes', 'repo5'])
})
