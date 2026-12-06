import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function load() {
  const calls = { hook: [], scroll: [] }
  const freeze = { value: false }
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(new URL('../src/components/sendScroll.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  runInNewContext(code, {
    exports: module.exports,
    module,
    require: (id) => {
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
  return { ...module.exports, calls, freeze }
}

test('sending with the keyboard open lets the list close it while it holds the end, without a glide', () => {
  const { useSendScroll, calls, freeze } = load()
  const list = { current: { scrollToEnd() {} } }
  const send = useSendScroll(list, true)
  // The list gets the same hold the send uses, so it stops lifting for the keyboard while the keys go down.
  assert.equal(send.freeze, freeze)
  assert.equal(calls.hook[0].listRef, list)
  send.toEnd()
  assert.deepEqual(calls.scroll, [{ animated: false, closeKeyboard: true }])
})

test('sending with the keyboard closed only brings the end into view', () => {
  const { useSendScroll, calls } = load()
  useSendScroll({ current: null }, false).toEnd()
  assert.deepEqual(calls.scroll, [{ animated: false, closeKeyboard: false }])
})
