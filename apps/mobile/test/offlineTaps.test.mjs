import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const load = (path, mocks) => {
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      setTimeout,
      clearTimeout,
      require: (id) => mocks[id] ?? new Proxy({}, { get: (_, name) => name }),
    },
  )
  return module.exports
}
const settle = () => new Promise((resolve) => setImmediate(resolve))
/** Hooks that keep their values between draws. */
const hooks = () => {
  const slots = []
  let cursor = 0
  const slot = (make) => (slots[cursor++] ??= make())
  return {
    redraw: () => (cursor = 0),
    react: {
      useState: (initial) => {
        const held = slot(() => ({ value: initial }))
        return [held.value, (next) => (held.value = next)]
      },
      useRef: (initial) => slot(() => ({ current: initial })),
      useEffect: (effect, deps) => {
        const held = slot(() => ({}))
        if (deps && held.deps?.every((value, index) => Object.is(value, deps[index]))) return
        held.stop?.()
        held.deps = deps
        held.stop = effect()
      },
    },
  }
}

test('a permission request that did not reach the host says so and can be asked again', async () => {
  const { react, redraw } = hooks()
  const errors = []
  const store = { language: 'en', invoke: () => Promise.reject(Error('This host is offline.')) }
  const jsx = (type, props) => ({ type, props })
  const { RequestPermission } = load('../src/components/DevicePermissions.tsx', {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@ramu/shared/i18n': { translate: (_language, text) => text },
    '@ramu/shared/devicePermissions': { DEVICE_PERMISSIONS: [] },
    '../runtime/store': { useStore: () => store },
    '../runtime/toast': { showError: (error) => errors.push(error.message) },
  })
  const draw = () => (redraw(), RequestPermission({ computerId: 'server', permission: 'browser' }).props)
  draw().onPress()
  await settle()
  assert.deepEqual(errors, ['This host is offline.'])
  assert.equal(draw().title, 'Request access')
  assert.equal(draw().disabled, false)
})

test('a card is gone only when its host says so, and is read again once the host is back', async () => {
  const { react, redraw } = hooks()
  let online = false
  const store = { isOnline: () => online, subscribe: () => () => {} }
  const { useHostCard } = load('../src/runtime/useHostCard.ts', {
    react,
    './store': { useStore: () => store },
    './hostSubscription': { saysChanged: () => false },
  })
  let answer = () => Promise.reject(Error('offline'))
  const draw = () => (redraw(), useHostCard('server', 'card', () => answer()))
  draw()
  await settle()
  assert.deepEqual([draw().card, draw().failed], [undefined, true])
  online = true
  answer = () => Promise.resolve({ id: 'card' })
  draw()
  await settle()
  assert.deepEqual([draw().card, draw().failed], [{ id: 'card' }, false])
  online = false
  answer = () => Promise.resolve(null)
  draw()
  await settle()
  assert.equal(draw().card, null)
})
