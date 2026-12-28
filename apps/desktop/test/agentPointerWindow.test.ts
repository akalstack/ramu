import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { agentPointer, POINTER_PRESS_MS } from '@ramu/shared/agentPointer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const made = vi.hoisted(() => ({ windows: [] as any[], images: 0, pixels: null as Buffer | null }))
vi.mock('electron', () => ({
  BaseWindow: class {
    bounds: unknown
    opacity = 1
    destroyed = false
    ignores = false
    shows = 0
    constructor(readonly options: Record<string, unknown>) {
      this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height }
      made.windows.push(this)
    }
    setIgnoreMouseEvents = (value: boolean) => void (this.ignores = value)
    setContentView() {}
    setBounds = (bounds: unknown) => void (this.bounds = bounds)
    setOpacity = (value: number) => void (this.opacity = value)
    showInactive = () => void this.shows++
    isDestroyed = () => this.destroyed
    destroy = () => void (this.destroyed = true)
  },
  ImageView: class {
    setImage() {
      made.images++
    }
  },
  nativeImage: {
    createFromBitmap: (pixels: Buffer, options: unknown) => {
      made.pixels = pixels
      return options
    },
  },
}))
const { AgentPointerWindow, pointerRectangle } = await import('../src/main/agentPointerWindow')

const view = { x: 300, y: 80, width: 800, height: 600 }
function shell(focused = true) {
  const state = { focused, color: '#9d90ff', content: { x: 50, y: 40, width: 1200, height: 800 } }
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isFocused: () => state.focused,
    getContentBounds: () => state.content,
  })
  return {
    state,
    window,
    overlay: new AgentPointerWindow(
      () => window as unknown as BrowserWindow,
      () => state.color,
      'darwin',
    ),
  }
}
beforeEach(() => {
  made.windows.length = 0
  made.images = 0
  vi.useFakeTimers()
})
afterEach(() => void vi.useRealTimers())

it('is centred where the agent acts, at any pane size and on a display left of the main one', () => {
  const middle = (at: { x: number; y: number; width: number; height: number }) => [
    at.x + at.width / 2,
    at.y + at.height / 2,
  ]
  const content = { x: 50, y: 40, width: 1200, height: 800 }
  expect(middle(pointerRectangle(content, view, { x: 0.25, y: 0.5 }))).toEqual([550, 420])
  expect(middle(pointerRectangle(content, { ...view, width: 400 }, { x: 0.25, y: 0.5 }))).toEqual([450, 420])
  expect(middle(pointerRectangle({ ...content, x: -1900 }, view, { x: 0.25, y: 0.5 }))).toEqual([-1400, 420])
})

it('passes clicks through, moves with the window and marks a click for a moment', () => {
  const { overlay, window, state } = shell()
  overlay.show(agentPointer({ x: 0.5, y: 0.5, press: true }), view)
  const [shown] = made.windows
  expect(shown).toMatchObject({ ignores: true, shows: 1, options: { focusable: false, parent: window } })
  state.content = { ...state.content, x: 150 }
  window.emit('move')
  expect(shown.bounds).toMatchObject({ x: 150 + 300 + 400 - 14 })
  const images = made.images
  vi.advanceTimersByTime(POINTER_PRESS_MS)
  expect(made.images).toBe(images + 1)
  expect(vi.getTimerCount()).toBe(0)
  overlay.show(null, view)
  expect(shown.opacity).toBe(0)
  overlay.close()
  expect(shown.destroyed).toBe(true)
  expect(window.eventNames()).toEqual([])
})

it('never opens while another app is in front, since that would raise Ramu over it', () => {
  const { overlay, window, state } = shell(false)
  overlay.show(agentPointer({ x: 0.5, y: 0.5 }), view)
  expect(made.windows).toHaveLength(0)
  state.focused = true
  window.emit('focus')
  expect(made.windows).toHaveLength(1)
  state.focused = false
  overlay.show(agentPointer({ x: 0.1, y: 0.5 }), view)
  expect(made.windows).toHaveLength(1)
  expect(made.windows[0].shows).toBe(1)
})

it('is drawn in the accent of the theme in use at that moment', () => {
  const { state, overlay } = shell()
  // The middle of the dot, as the blue, green, red and alpha the picture is made of.
  const middle = () => [...made.pixels!.subarray((28 * 56 + 28) * 4, (28 * 56 + 28) * 4 + 4)]
  overlay.show(agentPointer({ x: 0.5, y: 0.5 }), view)
  expect(middle()).toEqual([0xff, 0x90, 0x9d, 255])
  state.color = '#0a4'
  overlay.show(agentPointer({ x: 0.6, y: 0.5 }), view)
  expect(middle()).toEqual([0x44, 0xaa, 0x00, 255])
})
