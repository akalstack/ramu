// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { TaskUiState, ViewDescriptor } from '@ramu/shared/types'
import { Row } from '../src/components/list-row'

const store = vi.hoisted(() => ({ taskUi: {} as Record<string, unknown>, pinView: vi.fn(), setViewPinned: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ ...store, workspaceOf: (id: string) => id }),
}))
import { droppedPin, isPinDrag, Pinnable, PinnedTab, UnpinGone } from '../src/workspace/pinned'
import {
  chatTabs,
  panelTabs,
  pinsAfterClose,
  withMovedView,
  withPin,
  withPinnedView,
} from '../src/workspace/workspaceModel'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  store.taskUi = {}
})
const file = (id: string, preview = false): ViewDescriptor => ({
  kind: 'file',
  id,
  repoId: 'r',
  path: `${id}.ts`,
  preview,
})
const state = (views: ViewDescriptor[], pinnedViewIds?: string[]): TaskUiState => ({
  views,
  activeViewId: views[0]?.id ?? null,
  ...(pinnedViewIds ? { pinnedViewIds } : {}),
})
const order = (ui: TaskUiState) => panelTabs(ui).map(({ id }) => id)

it('puts the pinned tabs first in their own order, after the fixed ones of a project', () => {
  const ui = state([file('a'), file('b'), { kind: 'threads', id: 'threads' }, file('c')], ['c', 'b', 'gone'])
  expect(order(ui)).toEqual(['c', 'b', 'a', 'threads'])
  expect(chatTabs(panelTabs(ui), new Set(['pulls'])).map(({ id }) => id)).toEqual(['threads', 'pulls', 'c', 'b', 'a'])
})

it('pins what is not open yet behind the shown tab, and keeps the tab of what is', () => {
  const artifact = { kind: 'artifact', artifactId: 'plan', title: 'Plan' } as const
  const once = withPinnedView(state([file('a')]), artifact, 'new')
  expect(once).toMatchObject({ activeViewId: 'a', pinnedViewIds: ['new'] })
  expect(withPinnedView(once, artifact, 'other')).toEqual(once)
  // A preview tab would give way to the next file.
  expect(withPin(state([file('a', true)]), 'a', true).views[0]).toMatchObject({ preview: false })
  expect(withPin(once, 'new', false).pinnedViewIds).toEqual([])
})

it('moves pinned tabs among themselves only', () => {
  const ui = state([file('a'), file('b'), file('c'), file('d')], ['a', 'b'])
  expect(order(withMovedView(ui, 'b', 'a', false))).toEqual(['b', 'a', 'c', 'd'])
  expect(order(withMovedView(ui, 'c', 'd', true))).toEqual(['a', 'b', 'd', 'c'])
  expect(withMovedView(ui, 'c', 'a', false)).toBe(ui)
})

it('drops the pin of a closed tab, and hands that of a split terminal to its next pane', () => {
  const terminal = (id: string): ViewDescriptor => ({ kind: 'terminal', id })
  const ui: TaskUiState = {
    ...state([file('a'), terminal('one'), terminal('two')], ['a', 'one']),
    terminalGroups: [{ id: 'one', terminalIds: ['one', 'two'], layout: 'horizontal' }],
  }
  expect(pinsAfterClose(ui, new Set(['one']))).toEqual(['a', 'two'])
  expect(pinsAfterClose(ui, new Set(['a', 'one', 'two']))).toEqual([])
})

const view = { kind: 'routine', routineId: 'nightly', title: 'Nightly' } as const
const row = () =>
  render(
    createElement(Pinnable, {
      taskId: 't',
      view,
      label: 'Routine actions',
      children: (props) => createElement(Row, { ...props, title: 'Nightly', lines: 2, onClick: vi.fn() }),
    }),
  )

it('pins a row from its menu and its right-click, and offers to unpin it after', async () => {
  row()
  fireEvent.click(screen.getByRole('button', { name: 'Routine actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin as tab' }))
  expect(store.pinView).toHaveBeenCalledWith('t', view)
  cleanup()
  store.taskUi = { t: state([{ ...view, id: 'tab' }], ['tab']) }
  row()
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Nightly' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Unpin tab' }))
  expect(store.setViewPinned).toHaveBeenCalledWith('t', 'tab', false)
})

it('hands a dragged row to the strip once', () => {
  row()
  const button = screen.getByRole('button', { name: 'Nightly' })
  const types: string[] = []
  const event = createEvent.dragStart(button)
  Object.defineProperty(event, 'dataTransfer', { value: { types, setData: (type: string) => types.push(type) } })
  fireEvent(button, event)
  expect(isPinDrag(event as never)).toBe(true)
  expect(droppedPin()).toEqual(view)
  fireEvent.dragEnd(button)
  expect(isPinDrag(event as never)).toBe(false)
  expect(droppedPin()).toBeNull()
})

it('offers Unpin where a pinned tab shows something gone, and nothing in an ordinary tab', () => {
  const unpin = vi.fn()
  const { rerender } = render(createElement(PinnedTab.Provider, { value: null }, createElement(UnpinGone)))
  expect(screen.queryByRole('button')).toBeNull()
  rerender(createElement(PinnedTab.Provider, { value: unpin }, createElement(UnpinGone)))
  fireEvent.click(screen.getByRole('button', { name: 'Unpin' }))
  expect(unpin).toHaveBeenCalled()
})
