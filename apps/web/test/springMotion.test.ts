import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MOTION, MOTION_SPRING_CSS } from '@ramu/shared/tokens'
import { offsetNow, springFrom, springOut } from '../src/lib/spring'
import { glideColumn, slideIn, slideOut } from '../src/workspace/paneMotion'

const state = vi.hoisted(() => ({ reduced: false, keyboard: false }))
vi.mock('../src/workspace/panelMotion', () => ({ reducedMotion: () => state.reduced }))

let finish: (() => void)[]
let shown: { m41: number; m42: number }
const element = () => {
  const cancel = vi.fn()
  const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({
    cancel,
    addEventListener: (_name: string, listener: () => void) => finish.push(listener),
  }))
  return { animate, cancel } as unknown as Element & { animate: typeof animate; cancel: typeof cancel }
}
const start = (target: ReturnType<typeof element>, call = 0) => target.animate.mock.calls[call]![0][0]!.transform

beforeEach(() => {
  Object.assign(state, { reduced: false, keyboard: false })
  finish = []
  shown = { m41: 0, m42: 0 }
  vi.stubGlobal('document', {
    hidden: false,
    documentElement: { hasAttribute: () => state.keyboard },
    querySelectorAll: () => [],
  })
  vi.stubGlobal('getComputedStyle', () => ({ transform: '' }))
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m41 = shown.m41
      m42 = shown.m42
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

it('is one spring, the same in CSS as in script', () => {
  const styles = readFileSync(join(import.meta.dirname, '../src/styles.css'), 'utf8').replace(/\s+/g, ' ')
  expect(styles.replaceAll('( ', '(').replaceAll(' )', ')')).toContain(`--spring: ${MOTION_SPRING_CSS};`)
  expect(styles).toContain(`--spring-duration: ${MOTION.springMs}ms;`)
})

it('turns a pane around from where it is, without jumping', () => {
  const pane = element()
  slideIn([pane, null], { axis: 'x', distance: -280 })
  expect(start(pane)).toBe('translate(-280px, 0px)')
  shown = { m41: -90, m42: 0 }
  const done = vi.fn()
  slideOut(pane, { axis: 'x', distance: -280 }, done)
  expect(start(pane, 1)).toBe('translate(-90px, 0px)')
  shown = { m41: -200, m42: 0 }
  slideIn([pane], { axis: 'x', distance: -280 })
  expect(start(pane, 2)).toBe('translate(-200px, 0px)')
  // The slide out it interrupted must not hide the pane that is open again.
  finish.forEach((listener) => listener())
  expect(done).not.toHaveBeenCalled()
})

it('hides a pane once its slide out has ended', () => {
  const pane = element()
  const done = vi.fn()
  slideOut(pane, { axis: 'y', distance: 200 }, done)
  expect(done).not.toHaveBeenCalled()
  finish.forEach((listener) => listener())
  expect(done).toHaveBeenCalledOnce()
  expect(offsetNow(pane)).toEqual({ x: 0, y: 0 })
})

it('moves nothing with Reduce Motion, or for a change a key made', () => {
  const pane = element()
  const done = vi.fn()
  state.keyboard = true
  slideIn([pane], { axis: 'x', distance: 300 })
  slideOut(pane, { axis: 'x', distance: 300 }, done)
  glideColumn(100)
  state.keyboard = false
  state.reduced = true
  slideOut(pane, { axis: 'x', distance: 300 }, done)
  springFrom(pane, { y: 8 })
  springOut(pane, { y: 8 }, done)
  expect(pane.animate).not.toHaveBeenCalled()
  expect(done).toHaveBeenCalledTimes(3)
})

it('starts a column that grew at the edge of its pane, never behind it', () => {
  const column = element()
  vi.stubGlobal('document', { ...document, querySelectorAll: () => [column] })
  glideColumn(-300)
  expect(start(column)).toBe('translate(max(min(0px, (var(--chat-column-width) - 100%) / 2), -300px), 0px)')
})

it('tells when the panes have arrived, and not when a slide out took over', () => {
  const pane = element()
  const arrived = vi.fn()
  slideIn([element(), pane], { axis: 'x', distance: 300 }, arrived)
  expect(arrived).not.toHaveBeenCalled()
  finish.forEach((listener) => listener())
  expect(arrived).toHaveBeenCalledOnce()
  finish = []
  slideIn([pane], { axis: 'x', distance: 300 }, arrived)
  slideOut(pane, { axis: 'x', distance: 300 }, vi.fn())
  finish.slice(0, 2).forEach((listener) => listener())
  expect(arrived).toHaveBeenCalledOnce()
})
