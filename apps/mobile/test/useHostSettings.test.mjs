import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as settingsCatalog from '../../../packages/shared/src/settingsCatalog.ts'
import * as settingsCompatibility from '../../../packages/shared/src/settingsCompatibility.ts'
import * as settingsModel from '../src/runtime/settingsModel.ts'

const require = createRequire(import.meta.url)

function loadTs(relativePath, mocks = {}) {
  const mod = { exports: {} }
  const code = ts.transpileModule(readFileSync(new URL(relativePath, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  runInNewContext(code, { exports: mod.exports, require: (id) => mocks[id] ?? require(id) })
  return mod.exports
}

const settingScopes = loadTs('../../../packages/shared/src/settingScopes.ts', {
  './settingsCatalog': settingsCatalog,
  './settingsCompatibility': settingsCompatibility,
})
const settingScopeWrites = loadTs('../src/runtime/settingScopeWrites.ts', {
  '@ramu/shared/settingScopes': settingScopes,
})

function harness(initialStore) {
  let store = initialStore
  const slots = []
  const effects = []
  let cursor = 0
  const calls = []

  const react = {
    useRef(initial) {
      const i = cursor++
      return (slots[i] ??= { current: initial })
    },
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [
        slots[i],
        (value) => {
          slots[i] = typeof value === 'function' ? value(slots[i]) : value
        },
      ]
    },
    useMemo(fn, deps) {
      const i = cursor++
      const prev = slots[i]
      if (prev && prev.deps.length === deps.length && prev.deps.every((d, idx) => Object.is(d, deps[idx])))
        return prev.value
      const value = fn()
      slots[i] = { deps, value }
      return value
    },
    useEffect(fn, deps) {
      const i = cursor++
      const prev = slots[i]
      const changed =
        !prev || !deps || prev.deps.length !== deps.length || !prev.deps.every((d, idx) => Object.is(d, deps[idx]))
      if (changed) {
        slots[i] = { deps, cleanup: prev?.cleanup }
        effects.push(() => {
          slots[i].cleanup?.()
          slots[i].cleanup = fn() || undefined
        })
      }
    },
  }

  const mod = loadTs('../src/runtime/useHostSettings.ts', {
    react,
    '../i18n': { useSay: () => (text) => text },
    '@ramu/shared/settingScopes': settingScopes,
    '@ramu/shared/settingsCatalog': settingsCatalog,
    './store': {
      useStore: () => ({
        ...store,
        invoke: async (hostId, method, ...args) => {
          calls.push([hostId, method, ...args])
          return store.invoke(hostId, method, ...args)
        },
      }),
    },
    './toast': { showError() {}, showToast() {} },
    './settingsModel': settingsModel,
    './settingScopeWrites': settingScopeWrites,
  })

  return {
    calls,
    setStore(next) {
      store = next
    },
    render(computerId, only = false, enabled = true) {
      cursor = 0
      const result = mod.useHostSettings(computerId, only, enabled)
      while (effects.length) effects.shift()()
      return result
    },
  }
}

const snapshot = (value) => ({
  protocol: 1,
  settings: [{ path: 'threadsStartThreads', value, schema: { type: 'boolean' }, agentMayChange: true }],
})

test('useHostSettings skips fetching when disabled (e.g. on phone-only pages like Hosts)', async () => {
  const h = harness({
    computers: [
      { id: 'a', name: 'Studio', status: 'online' },
      { id: 'b', name: 'Mini', status: 'online' },
    ],
    appPreferences: {},
    drafts: {},
    setDraft() {},
    invoke: async () => snapshot(true),
  })
  h.render('a', false, false)
  h.render('b', false, false)
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(h.calls, [])
})

test('useHostSettings keeps rendered settings visible when the same host reconnects instead of flashing loading', async () => {
  let resolveSecond
  let reads = 0
  const baseStore = {
    computers: [{ id: 'a', name: 'Studio', status: 'online' }],
    appPreferences: {},
    drafts: {},
    setDraft() {},
    invoke: async () => {
      reads++
      if (reads === 1) return snapshot(true)
      return new Promise((resolve) => {
        resolveSecond = () => resolve(snapshot(false))
      })
    },
  }
  const h = harness(baseStore)
  h.render('a', false, true)
  await new Promise((resolve) => setTimeout(resolve, 0))
  const ready = h.render('a', false, true)
  assert.equal(ready.state.status, 'ready')

  // Host drops offline briefly.
  h.setStore({ ...baseStore, computers: [{ id: 'a', name: 'Studio', status: 'offline' }] })
  h.render('a', false, true)
  assert.equal(h.render('a', false, true).state.status, 'offline')

  // Host comes back online: keeps last-ready settings visible while refreshing in the background.
  h.setStore({ ...baseStore, computers: [{ id: 'a', name: 'Studio', status: 'online' }] })
  h.render('a', false, true)
  const reconnecting = h.render('a', false, true)
  assert.equal(reconnecting.state.status, 'ready')
  assert.equal(reconnecting.read('threadsStartThreads'), true)

  resolveSecond()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const refreshed = h.render('a', false, true)
  assert.equal(refreshed.state.status, 'ready')
  assert.equal(refreshed.read('threadsStartThreads'), false)
})

test('useHostSettings saves both halves of Needs you when its switch changes', async () => {
  const half = (path) => ({ path, value: true, schema: { type: 'boolean' }, agentMayChange: true })
  const settings = [half('notifications.notifyApprovals'), half('notifications.notifyQuestions')]
  const h = harness({
    computers: [{ id: 'a', name: 'Studio', status: 'online' }],
    appPreferences: {},
    drafts: {},
    setDraft() {},
    invoke: async () => ({ protocol: 1, settings }),
  })
  h.render('a')
  await new Promise((resolve) => setTimeout(resolve, 0))
  h.render('a').set('notifications.notifyQuestions', false)
  await new Promise((resolve) => setTimeout(resolve, 0))
  const saved = JSON.stringify(h.calls.filter(([, method]) => method !== 'settings.portable'))
  assert.match(saved, /notifyApprovals/)
  assert.match(saved, /notifyQuestions/)
})
