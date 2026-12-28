import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { TerminalGesture, pinchFontSize, terminalFontSize, textHoldMs } from '../src/runtime/terminalGesture.ts'

/** Longer than any phone waits. */
const HELD = 500

test('the hold takes as long as the system waits for text in a chat', () => {
  assert.equal(textHoldMs('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'), 500)
  assert.equal(textHoldMs('Mozilla/5.0 (Linux; Android 16; Pixel 9)'), 400)
})
test('a direction sends its first key at once, then repeats on a full gauge', () => {
  const gesture = new TerminalGesture()
  gesture.begin(100, 100, 0)
  for (let t = 16; t < 2000; t += 16) assert.equal(gesture.tick(t).steps, 0)
  gesture.move(112, 100, 2000)
  assert.equal(gesture.steering, false)
  gesture.move(113, 100, 2000)
  assert.equal(gesture.steering, true)
  assert.equal(gesture.tick(2016).steps, 1)
  let steps = 0,
    partial = false
  for (let t = 2032; t <= 2480; t += 16) {
    const state = gesture.tick(t)
    steps += state.steps
    partial ||= state.progress > 0 && state.progress < 1
    if (state.steps) assert.equal(state.progress, 1)
  }
  assert.ok(partial)
  assert.equal(steps, 1)
})
test('farther dragging repeats faster, diagonal drift is stable, returning to center stops', () => {
  function rate(distance) {
    const gesture = new TerminalGesture()
    gesture.begin(100, 100, 0)
    gesture.move(100 + distance, 100, 0)
    let total = 0
    for (let t = 16; t <= 1000; t += 16) total += gesture.tick(t).steps
    return total
  }
  assert.ok(rate(112) > rate(25) * 3)
  const gesture = new TerminalGesture()
  gesture.begin(100, 100, 0)
  gesture.move(160, 100, 700)
  assert.equal(gesture.tick(720).direction, 'right')
  gesture.move(160, 165, 730)
  assert.equal(gesture.tick(750).direction, 'right')
  gesture.move(160, 180, 760)
  assert.equal(gesture.tick(780).direction, 'down')
  gesture.move(101, 100, 800)
  assert.equal(gesture.tick(10000).steps, 0)
  gesture.cancel()
  gesture.move(200, 100, 11000)
  assert.equal(gesture.tick(11000).direction, null)
})
function surface() {
  let now = 0,
    frame = null
  const events = new Map(),
    windowEvents = new Map(),
    messages = [],
    calls = []
  const document = {
    body: { style: { userSelect: 'text' } },
    hidden: false,
    addEventListener: (name, callback) => events.set(name, callback),
  }
  const window = { addEventListener: (name, callback) => windowEvents.set(name, callback) }
  const context = {
    document,
    window,
    performance: { now: () => now },
    requestAnimationFrame: (callback) => {
      frame = callback
      return 1
    },
    cancelAnimationFrame: () => {
      frame = null
    },
    Set,
  }
  vm.runInNewContext(readFileSync(new URL('../scripts/terminal-gesture.js', import.meta.url), 'utf8'), context)
  const terminal = {
    clearSelection() {},
    options: {},
    blurred: 0,
    blur() {
      this.blurred++
    },
  }
  context.installTerminalGesture(
    terminal,
    (value) => messages.push(value),
    HELD,
    pinchFontSize,
    () => {},
    {
      holdAt: (x, y) => calls.push(['hold', x, y]),
      dragTo: (x, y) => calls.push(['drag', x, y]),
      drop: () => calls.push(['drop']),
    },
  )
  return {
    terminal,
    messages,
    calls,
    event(name, x = 100, id = 1, y = 100) {
      let prevented = false
      events.get(name)?.({
        type: name,
        pointerId: id,
        pointerType: 'touch',
        button: 0,
        clientX: x,
        clientY: y,
        target: { setPointerCapture() {} },
        preventDefault() {
          prevented = true
        },
        stopImmediatePropagation() {},
      })
      return prevented
    },
    advance(time) {
      now = time
      const callback = frame
      frame = null
      callback?.(time)
    },
    control(enabled) {
      windowEvents.get('message')({ data: JSON.stringify({ kind: 'gesture-control', enabled }) })
    },
    blur() {
      windowEvents.get('blur')()
    },
    hide() {
      document.hidden = true
      events.get('visibilitychange')()
    },
  }
}
test('a held finger selects before it lifts, dragging on stretches it, and lifting ends it', () => {
  const view = surface()
  view.event('pointerdown', 140)
  view.advance(HELD - 1)
  assert.deepEqual(view.calls, [])
  view.advance(HELD)
  assert.deepEqual(view.calls, [['hold', 140, 100]])
  view.event('pointermove', 160, 1, 180)
  view.event('pointermove', 120, 1, 20)
  view.event('pointerup', 120, 1, 20)
  assert.deepEqual(view.calls.slice(1), [['drag', 160, 180], ['drag', 120, 20], ['drop']])
  // A light tick for the hold, and never an arrow.
  assert.deepEqual(
    view.messages.map((message) => message.kind),
    ['hold'],
  )
})

test('a tap and a swipe select nothing, and a swipe is left to scroll', () => {
  const view = surface()
  view.event('pointerdown')
  view.advance(100)
  view.event('pointerup')
  view.advance(HELD * 2)
  view.event('pointerdown')
  assert.equal(view.event('pointermove', 100, 1, 130), false)
  assert.equal(view.event('touchmove', 100, 1, 130), false)
  view.advance(HELD * 4)
  assert.equal(view.event('touchmove', 100, 1, 160), false)
  view.event('pointerup', 100, 1, 160)
  assert.deepEqual(view.calls, [])
  assert.deepEqual(view.messages, [])
})

test('a second finger, the background and a lost window end the drag', () => {
  for (const stop of ['multi', 'background', 'blur', 'cancel']) {
    const view = surface()
    view.event('pointerdown')
    view.advance(HELD)
    if (stop === 'multi') view.event('pointerdown', 212, 2)
    if (stop === 'background') view.hide()
    if (stop === 'blur') view.blur()
    if (stop === 'cancel') view.event('pointercancel')
    assert.deepEqual(view.calls.at(-1), ['drop'], stop)
    view.event('pointermove', 212)
    assert.equal(view.calls.length, 2, stop)
  }
})

test('a change of what the terminal takes ends the hold, and a new one still selects without input', () => {
  const view = surface()
  view.event('pointerdown')
  view.advance(HELD)
  view.control(false)
  assert.deepEqual(view.calls.at(-1), ['drop'])
  view.advance(10000)
  view.event('pointerdown', 140)
  view.advance(10000 + HELD)
  assert.deepEqual(view.calls.at(-1), ['hold', 140, 100])
})

test('touch scrolling is prevented only after the hold has activated', () => {
  const view = surface()
  view.event('pointerdown')
  assert.equal(view.event('touchmove'), false)
  view.advance(HELD)
  assert.equal(view.event('touchmove'), true)
  view.event('pointerup')
  assert.equal(view.event('touchmove'), false)
})

test('what a web view makes of the lifted finger never reaches a program that uses the mouse', () => {
  const view = surface()
  view.event('pointerdown', 140)
  view.advance(HELD)
  view.event('pointerup', 140)
  for (const type of ['touchend', 'mousedown', 'mouseup', 'click']) assert.equal(view.event(type, 140), true, type)
  view.advance(HELD + 250)
  assert.equal(view.event('mousedown', 140), false)
})

test('read-only control disables the terminal input and releases focus without blocking ordinary scrolling', () => {
  const view = surface()
  view.control(false)
  assert.equal(view.terminal.options.disableStdin, true)
  assert.equal(view.terminal.blurred, 1)
  view.event('pointerdown')
  assert.equal(view.event('touchmove'), false)
  view.control(true)
  assert.equal(view.terminal.options.disableStdin, false)
})

test('pinching scales the terminal text within its bounds, and a stored size outside them falls back', () => {
  assert.equal(pinchFontSize(13, 100, 150), 20)
  assert.equal(pinchFontSize(13, 100, 50), 9)
  assert.equal(pinchFontSize(13, 100, 400), 22)
  assert.equal(pinchFontSize(13, 0, 120), 13)
  assert.equal(terminalFontSize('16'), 16)
  assert.equal(terminalFontSize(undefined), 13)
  assert.equal(terminalFontSize('40'), 13)
  assert.equal(terminalFontSize('12.5'), 13)
})
