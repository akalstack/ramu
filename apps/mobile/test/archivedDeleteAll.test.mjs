import { test } from 'node:test'
import * as offlineHosts from '@ramu/shared/offlineHosts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)

/** Runs a source file as the app bundles it, with `modules` standing in for its imports. */
function load(path, modules) {
  const module = { exports: {} }
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } })
      .outputText,
    {
      exports: module.exports,
      setTimeout,
      require: (id) => {
        if (id in modules) return modules[id]
        if (id === 'react/jsx-runtime') return require(id)
        throw new Error(`unexpected import ${id}`)
      },
    },
  )
  return module.exports
}

const archivedThreads = load('../../../packages/shared/src/archivedThreads.ts', {})
const paging = load('../../../packages/shared/src/paging.ts', {})
const say = (text, values) => text.replace(/\{(\d)\}/g, (_, key) => String(values[key]))
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const task = (id) => ({ id, title: id, status: 'archived', archivedAt: 1, createdAt: 1, projectId: 'none' })

/** The Archived screen with just enough of React to render it, read it and press what it shows. */
function screen(hosts) {
  const slots = []
  let cursor = 0
  let effects = []
  const slot = (make) => (slots[cursor++] ??= make())
  const react = {
    useState: (initial) => {
      const held = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }))
      return [held.value, (next) => (held.value = typeof next === 'function' ? next(held.value) : next)]
    },
    useRef: (initial) => slot(() => ({ current: initial })),
    useCallback: (run) => slot(() => ({ run })).run,
    useEffect: (run, deps) => {
      const held = slot(() => ({ deps: null }))
      if (!held.deps || !deps || deps.some((value, index) => value !== held.deps[index])) effects.push(run)
      held.deps = deps ?? null
    },
    useSyncExternalStore: (_subscribe, get) => get(),
  }
  const alerts = []
  const calls = []
  const computers = hosts.map(({ id, status = 'online', access }) => ({ id, name: id, status, access }))
  const invoke = async (host, method, ...args) => {
    calls.push([host, method, ...args])
    const found = hosts.find((entry) => entry.id === host)
    if (method === 'tasks.archived') return { tasks: found.tasks.map(task), remaining: found.remaining ?? 0 }
    if (method === 'tasks.archivedRefs') return found.refs
    if (method === 'tasks.deleteArchived')
      return { running: false, total: args[0].length, handled: args[0].length, left: 0, ...found.result }
    return null
  }
  const store = { computers, projects: [], invoke }
  const Screen = load('../src/app/archived.tsx', {
    react,
    'react-native': { View: 'View', Platform: { OS: 'ios' }, Alert: { alert: (...args) => alerts.push(args) } },
    'expo-router': { useRouter: () => ({ push() {} }) },
    '@ramu/shared/archivedThreads': archivedThreads,
    '@ramu/shared/archivedDeletion': load('../../../packages/shared/src/archivedDeletion.ts', {}),
    '../i18n': { ago: () => 'now', useSay: () => say },
    '../theme': { space: { l: 16, m: 8, xl: 24 } },
    '../runtime/store': {
      scoped: (h, id) => `${h}:${id}`,
      useLatestStore: () => () => store,
      useStoreFields: (f) => f(store),
    },
    '../runtime/types': { STANDALONE: 'none' },
    '@ramu/shared/offlineHosts': offlineHosts,
    '../runtime/useLoadState': { useLoadState: () => ({ state: 'ready' }) },
    '../runtime/toast': { showError() {}, showToast() {}, TOAST_MS: 1 },
    '../runtime/archivedThreads': load('../src/runtime/archivedThreads.ts', {
      '@ramu/shared/archivedThreads': archivedThreads,
      '@ramu/shared/paging': paging,
    }),
    '../components/Screen': {
      Header: 'Header',
      LargeTitle: 'LargeTitle',
      PageScrollView: 'PageScrollView',
      Screen: 'Screen',
      useScrolledUnderBar: () => ({}),
    },
    '../components/LoadingLine': { LoadingLine: 'LoadingLine' },
    '../components/ListRow': { GroupRow: 'GroupRow' },
    '../components/ThreadMark': { RowMark: 'RowMark' },
    '../components/ui': { Button: 'Button', IconButton: 'IconButton', InsetGroup: 'InsetGroup', T: 'T' },
    '../icons': {},
    '../components/threadRoutines': { confirmArchive: async () => null, offerRoutines() {} },
    '../components/PullRefresh': { PullRefresh: 'PullRefresh' },
    '../runtime/useHostChanges': { useHostChanges() {} },
  }).default
  const render = () => {
    cursor = 0
    const tree = Screen()
    for (const run of effects.splice(0)) run()
    return tree
  }
  const find = (node, type) => {
    if (Array.isArray(node)) return node.flatMap((child) => find(child, type))
    if (!node?.props) return []
    const inner = [...find(node.props.children, type), ...find(node.props.right, type)]
    return node.type === type ? [node, ...inner] : inner
  }
  const shown = async () => {
    render()
    await settle()
    return render()
  }
  return {
    alerts,
    calls,
    shown,
    deleteAll: (tree) => find(tree, 'Button').find((button) => button.props.title === 'Delete all'),
    text: (tree) => find(tree, 'T').map((node) => [node.props.children].flat().join('')),
  }
}

test('Delete all asks with the real number per host, then says what was deleted and kept', async () => {
  const f = screen([
    {
      id: 'mac',
      tasks: ['a'],
      remaining: 40,
      refs: Array.from({ length: 41 }, (_, i) => ({ id: `t${i}`, archivedAt: 1 })),
      result: { deleted: 38, kept: { uncommitted: 3 } },
    },
    { id: 'mini', status: 'offline', tasks: [], refs: [] },
  ])
  f.deleteAll(await f.shown()).props.onPress()
  await settle()
  const [title, message, buttons] = f.alerts[0]
  assert.equal(title, 'Delete 41 archived projects and threads?')
  assert.match(message, /cannot be undone/)
  assert.match(message, /mac: 41/)
  assert.match(message, /mini is offline and is skipped/)
  assert.deepEqual(
    Array.from(buttons, (button) => [button.text, button.style]),
    [
      ['Cancel', 'cancel'],
      ['Delete all', 'destructive'],
    ],
  )
  assert.ok(!f.calls.some(([, method]) => method === 'tasks.deleteArchived'), 'nothing goes before confirming')
  buttons[1].onPress()
  await settle()
  const sent = f.calls.filter(([, method]) => method === 'tasks.deleteArchived')
  assert.equal(sent.length, 1)
  assert.equal(sent[0][2].length, 41)
  const said = f.text(await f.shown())
  assert.ok(said.includes('Deleted 38. 3 were kept because they have uncommitted work.'), said.join('|'))
})

test('Delete all is not offered when nothing is archived, or only view-only hosts answer', async () => {
  const empty = screen([{ id: 'mac', tasks: [], refs: [] }])
  assert.equal(empty.deleteAll(await empty.shown()), undefined)
  assert.ok(empty.text(await empty.shown()).includes('Nothing archived'))
  const viewer = screen([{ id: 'mac', access: 'viewer', tasks: ['a'], refs: [] }])
  assert.equal(viewer.deleteAll(await viewer.shown()), undefined)
})
