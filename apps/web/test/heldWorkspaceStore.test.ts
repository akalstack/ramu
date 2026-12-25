// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createElement, memo } from 'react'
import { afterEach, expect, it } from 'vitest'
import { usePaneLive } from '../src/lib/paneLive'
import { HeldWorkspaceStore, ShellStore, useWorkspace, WorkspaceStore } from '../src/workspace/workspace'

afterEach(cleanup)

const store = (name: string) => ({ name }) as unknown as ReturnType<typeof useWorkspace>
const seen: string[] = []
const Pane = memo(function Pane() {
  seen.push(`${(useWorkspace() as unknown as { name: string }).name} ${usePaneLive() ? 'live' : 'kept'}`)
  return null
})
const pane = createElement(Pane)
const tree = (name: string, live: boolean) =>
  createElement(WorkspaceStore, {
    store: store(name),
    children: createElement(HeldWorkspaceStore, { live, children: pane }),
  })

it('leaves a kept pane alone while the store changes, and gives it the newest one as it is shown', async () => {
  seen.length = 0
  const view = render(tree('first', true))
  await act(async () => view.rerender(tree('second', true)))
  await act(async () => view.rerender(tree('third', false)))
  const drawn = seen.length
  expect(seen.at(-1)).toBe('second kept')
  for (const name of ['fourth', 'fifth', 'sixth']) await act(async () => view.rerender(tree(name, false)))
  expect(seen).toHaveLength(drawn)
  await act(async () => view.rerender(tree('seventh', true)))
  // Never drawn on screen with what it held.
  expect(seen[drawn]).toBe('seventh live')
})

it('never reaches the readers inside a kept pane when the shell above it is drawn with a new store', async () => {
  // As in the window: the shell makes the pane anew each time, and its unchanged props stop it from being drawn again.
  const Contents = memo(function Contents() {
    return pane
  })
  const shell = (name: string) =>
    createElement(ShellStore, {
      store: store(name),
      children: createElement(HeldWorkspaceStore, { live: false, children: createElement(Contents) }),
    })
  seen.length = 0
  const view = render(shell('first'))
  const drawn = seen.length
  for (const name of ['second', 'third']) await act(async () => view.rerender(shell(name)))
  expect(seen).toHaveLength(drawn)
})
