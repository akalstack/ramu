import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

/**
 * The hook with React reduced to what it uses: refs that live for the test, and effects run as a commit would run them,
 * when `commit()` is called. Frames and timers run when `frames()` and `settle()` are called.
 */
function load() {
  const calls = { hook: [], scroll: [], listScroll: [] }
  const freeze = { value: false }
  const module = { exports: {} }
  const refs = []
  let effects = []
  let frameQueue = []
  let timerQueue = []
  let render = 0
  const code = ts.transpileModule(readFileSync(new URL('../src/components/sendScroll.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  runInNewContext(code, {
    exports: module.exports,
    module,
    Date,
    requestAnimationFrame: (fn) => frameQueue.push(fn),
    cancelAnimationFrame: () => {},
    setTimeout: (fn) => timerQueue.push(fn),
    clearTimeout: () => {},
    require: (id) => {
      if (id === 'react')
        return {
          useRef: (initial) => {
            const index = render++
            refs[index] ??= { current: initial }
            return refs[index]
          },
          useEffect: (effect, deps) => {
            if (!deps || deps.length) effects.push(effect)
          },
        }
      if (id !== '@legendapp/list/keyboard') throw new Error(`unexpected import ${id}`)
      return {
        useKeyboardScrollToEnd: (options) => {
          calls.hook.push(options)
          return {
            freeze,
            scrollMessageToEnd: async (request) => {
              // Copied into this realm: the module runs in its own.
              calls.scroll.push({ ...request })
            },
          }
        },
      }
    },
  })
  const list = { current: { scrollToEnd: (request) => calls.listScroll.push({ ...request }) } }
  const sentRows = { current: 0 }
  /** Draws the screen once: the hook, then its effects after the commit. */
  const draw = (keyboardOpen = false) => {
    render = 0
    effects = []
    const hook = module.exports.useSendScroll(list, keyboardOpen, sentRows)
    for (const effect of effects) effect()
    return hook
  }
  const frames = () => (frameQueue.splice(0).forEach((fn) => fn()), undefined)
  const settle = () => (timerQueue.splice(0).forEach((fn) => fn()), undefined)
  return { ...module.exports, calls, freeze, list, sentRows, draw, frames, settle }
}

test('sending with the keyboard open lets the list close it while it holds the end, without a glide', () => {
  const { calls, freeze, list, draw } = load()
  const send = draw(true)
  // The list gets the same hold the send uses, so it stops lifting for the keyboard while the keys go down.
  assert.equal(send.freeze, freeze)
  assert.equal(calls.hook[0].listRef, list)
  send.toEnd()
  assert.deepEqual(calls.scroll, [{ animated: false, closeKeyboard: true }])
})

test('sending with the keyboard closed only brings the end into view', () => {
  const { calls, draw } = load()
  draw(false).toEnd()
  assert.deepEqual(calls.scroll, [{ animated: false, closeKeyboard: false }])
})

test('an idle send scrolls to the end again once its row is drawn, and after the layout settles', () => {
  const { calls, sentRows, draw, frames, settle } = load()
  sentRows.current = 3
  draw().toEnd()
  // The row is not in the list yet: nothing more until it is.
  draw()
  frames()
  assert.deepEqual(calls.listScroll, [])
  sentRows.current = 4
  draw()
  frames()
  assert.deepEqual(calls.listScroll, [{ animated: false }])
  settle()
  assert.deepEqual(calls.listScroll, [{ animated: false }, { animated: false }])
  // Done: later rows (the reply) are the list's to follow, not the send's.
  sentRows.current = 5
  draw()
  frames()
  assert.equal(calls.listScroll.length, 2)
})

test('a send while the agent works waits through the streaming rows for its own', () => {
  const { calls, sentRows, draw, frames } = load()
  sentRows.current = 1
  draw().toEnd()
  // The reply grows and a tool row joins before the sent message reaches the list.
  draw()
  draw()
  frames()
  assert.deepEqual(calls.listScroll, [])
  sentRows.current = 2
  draw()
  frames()
  assert.deepEqual(calls.listScroll, [{ animated: false }])
})

test('a send with the keyboard open closes it and still lands on the sent row', () => {
  const { calls, sentRows, draw, frames, settle } = load()
  draw(true).toEnd()
  assert.deepEqual(calls.scroll, [{ animated: false, closeKeyboard: true }])
  sentRows.current = 1
  draw(false)
  frames()
  settle()
  assert.deepEqual(calls.listScroll, [{ animated: false }, { animated: false }])
})
