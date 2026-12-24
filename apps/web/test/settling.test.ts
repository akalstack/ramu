import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSettling } from '../src/views/agent/hooks/useSettling'

let root: Root
let settling = false
let frames: FrameRequestCallback[] = []
function Harness({ behind }: { behind: boolean }) {
  settling = useSettling(behind)
  return null
}
const render = (behind: boolean) => act(() => root.render(createElement(Harness, { behind })))
const frame = () => act(() => frames.splice(0).forEach((run) => run(0)))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('window', { event: undefined, HTMLIFrameElement: class {} })
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run))
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
  root = createRoot({
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: { defaultView: globalThis.window, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Element)
})
afterEach(() => {
  act(() => root.unmount())
  frames = []
  vi.unstubAllGlobals()
})

it('settles the first frames of a thread opened mid-reply, then lets new text enter', () => {
  render(false)
  expect(settling).toBe(true)
  frame()
  expect(settling).toBe(true)
  frame()
  expect(settling).toBe(false)
})

it('settles again from the render that shows a hidden thread until what it missed is drawn', () => {
  render(false)
  frame()
  frame()
  render(true)
  expect(settling).toBe(true)
  // Shown: the frame that draws the rows written while away is still settling.
  render(false)
  expect(settling).toBe(true)
  frame()
  frame()
  expect(settling).toBe(false)
})
