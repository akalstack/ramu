import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = ts.transpileModule(readFileSync(new URL('../src/runtime/hardwareKeys.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

/** Loads the key hook against a stand-in native module, running each effect as it is declared. */
function load(os, native) {
  const cleanups = []
  const react = {
    useRef: (current) => ({ current }),
    useEffect(effect) {
      const cleanup = effect()
      if (cleanup) cleanups.push(cleanup)
    },
  }
  const module = { exports: {} }
  runInNewContext(source, {
    exports: module.exports,
    require: (id) =>
      id === 'react'
        ? react
        : id === 'react-native'
          ? { Platform: { OS: os }, findNodeHandle: () => 42 }
          : { requireOptionalNativeModule: (name) => (name === 'RamuKeys' ? native : null) },
  })
  return { ...module.exports, unmount: () => cleanups.splice(0).forEach((run) => run()) }
}

function nativeKeys() {
  const listeners = new Set()
  const watched = []
  return {
    watched,
    watch: async (tag) => watched.push(tag),
    addListener: (_event, listener) => {
      listeners.add(listener)
      return { remove: () => listeners.delete(listener) }
    },
    press: (event) => listeners.forEach((listener) => listener(event)),
    listeners,
  }
}

for (const os of ['ios', 'android']) {
  test(`${os}: Enter and Command-Enter reach the focused message box, and nothing reaches it once it loses focus`, () => {
    const native = nativeKeys()
    const keys = load(os, native)
    let focused = true
    const received = []
    keys.useHardwareSendKeys({ current: { isFocused: () => focused } }, (send) => received.push(send))
    assert.deepEqual(native.watched, [42])
    native.press({ command: false })
    native.press({ command: true })
    focused = false
    native.press({ command: false })
    assert.deepEqual(received, ['send', 'alternate'])
    keys.unmount()
    assert.equal(native.listeners.size, 0)
  })
}

test('a build without the key module, and the web, leave Enter to the field', () => {
  for (const [os, native] of [
    ['ios', null],
    ['web', nativeKeys()],
  ]) {
    const keys = load(os, native)
    const received = []
    keys.useHardwareSendKeys({ current: { isFocused: () => true } }, (send) => received.push(send))
    native?.press({ command: true })
    assert.deepEqual(received, [])
    assert.deepEqual(native?.watched ?? [], [])
  }
})

test('only a native report of Command-Enter is the alternate send', () => {
  const { keySend } = load('ios', null)
  assert.equal(keySend({ command: true }), 'alternate')
  assert.equal(keySend({ command: 'true' }), 'send')
  assert.equal(keySend(null), 'send')
})
