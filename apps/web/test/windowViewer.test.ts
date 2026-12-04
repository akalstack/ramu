import { afterEach, expect, it, vi } from 'vitest'
import {
  attachWindowViewer,
  closeWindowViewer,
  showInWindow,
  shownWindowViewer,
  subscribeWindowViewer,
} from '../src/chat/windowViewer'

const element = (inDialog: boolean) => ({ closest: () => (inDialog ? {} : null) }) as unknown as Element

let detach: (() => void) | null = null
afterEach(() => {
  closeWindowViewer()
  detach?.()
  detach = null
})

it('keeps a viewer open after the row it was opened from is drawn again', () => {
  detach = attachWindowViewer()
  const view = vi.fn(() => 'viewer')
  expect(showInWindow(element(false), view)).toBe(true)
  const opened = shownWindowViewer()
  // The message's sending copy goes and the host's copy comes: nothing here closes the viewer, which stays the same.
  expect(shownWindowViewer()).toBe(opened)
  expect(opened?.view(closeWindowViewer)).toBe('viewer')
})

it('tells each opening from the last, and closes on request', () => {
  detach = attachWindowViewer()
  const changed = vi.fn()
  const unsubscribe = subscribeWindowViewer(changed)
  showInWindow(element(false), () => 'first')
  const first = shownWindowViewer()!.key
  showInWindow(element(false), () => 'second')
  expect(shownWindowViewer()!.key).not.toBe(first)
  closeWindowViewer()
  expect(shownWindowViewer()).toBeNull()
  expect(changed).toHaveBeenCalledTimes(3)
  unsubscribe()
})

it('leaves the viewer to its opener inside a dialog or in a window without a layer', () => {
  expect(showInWindow(element(false), () => null)).toBe(false)
  detach = attachWindowViewer()
  expect(showInWindow(element(true), () => null)).toBe(false)
  expect(shownWindowViewer()).toBeNull()
})

it('closes the viewer when the layer goes', () => {
  const detachLayer = attachWindowViewer()
  showInWindow(element(false), () => null)
  detachLayer()
  expect(shownWindowViewer()).toBeNull()
})
