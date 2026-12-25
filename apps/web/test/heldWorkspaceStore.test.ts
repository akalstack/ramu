// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createElement, memo } from 'react'
import { afterEach, expect, it } from 'vitest'
import { usePaneLive } from '../src/lib/paneLive'
import { HeldWorkspaceStore, useWorkspace, WorkspaceStore } from '../src/workspace/workspace'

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
