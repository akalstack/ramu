import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { sharedModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
const say = (text, values) => text.replace(/\{(\d)\}/g, (_, key) => String(values[key]))
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const entry = (id, status = 'open') => ({ id, note: id, status, category: 'other', count: 1, at: 1, lastAt: 1 })

/** The Problems screen with just enough of React to render it, read it and press what it shows. */
function screen({ log, access, remove }) {
  const slots = []
  let cursor = 0
  let effects = []
  const slot = (make) => (slots[cursor++] ??= make())
  const alerts = []
  const calls = []
  const errors = []
  const store = {
    computers: [{ id: 'mac', name: 'Studio', status: 'online', access }],
    invoke: async (_host, method, arg) => {
      calls.push([method, arg])
      if (method !== 'problems.remove') return log
      if (remove) throw remove
      return (log = log.filter((item) => !arg.includes(item.id)))
    },
  }
  const modules = {
    react: {
      useState: (initial) => {
        const held = slot(() => ({ value: initial }))
        return [held.value, (next) => (held.value = typeof next === 'function' ? next(held.value) : next)]
      },
      useCallback: (run) => slot(() => ({ run })).run,
      useEffect: (run) => void slot(() => (effects.push(run), {})),
    },
    'react-native': { View: 'View', Alert: { alert: (...args) => alerts.push(args) } },
    'expo-router': { useRouter: () => ({ push() {} }), useLocalSearchParams: () => ({}) },
    '@ramu/shared/problems': sharedModule('problems'),
    '@ramu/shared/unknownMethod': sharedModule('unknownMethod'),
    '../i18n': { ago: () => 'now', useSay: () => say },
    '../theme': { space: { l: 16, m: 8, s: 4 } },
    '../runtime/store': { useStoreFields: (f) => f(store) },
    '../runtime/feedback': { copyText() {}, failed: (error) => errors.push(error.message) },
    '../runtime/useLoadState': { useLoadState: () => ({ state: 'ready' }) },
    '../runtime/useHostChanges': { useHostChanges() {} },
    '../components/Screen': {
      Header: 'Header',
      LargeTitle: 'LargeTitle',
      PageScrollView: 'PageScrollView',
      Screen: 'Screen',
      useScrolledUnderBar: () => ({}),
    },
    '../components/LoadingLine': { LoadingLine: 'LoadingLine' },
    '../components/StatusGlyph': { StatusGlyph: 'StatusGlyph' },
    '../components/ui': { Button: 'Button', InsetGroup: 'InsetGroup', T: 'T', TextField: 'TextField' },
    '../components/ListRow': { GroupRow: 'GroupRow' },
    '../icons': {},
    '../components/FloatingActionButton': { FloatingActionButton: 'FloatingActionButton' },
    '../components/SettingsChrome': { useHostChoice: () => ({ host: 'mac' }) },
    '../components/PullRefresh': { PullRefresh: 'PullRefresh' },
    '../components/usePaged': { usePaged: (items) => ({ shown: items }) },
  }
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/app/problems.tsx', import.meta.url), 'utf8')
  runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } })
      .outputText,
    {
      exports: module.exports,
      Error,
      require: (id) => {
        if (id in modules) return modules[id]
        if (id === 'react/jsx-runtime') return require(id)
        throw new Error(`unexpected import ${id}`)
      },
    },
  )
  const Log = module.exports.default()
  const render = () => {
    cursor = 0
    const tree = Log.type(Log.props)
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
  const button = (tree, title) => find(tree, 'Button').find((item) => item.props.title === title)
  return { alerts, calls, errors, shown, button, rows: (tree) => find(tree, 'GroupRow') }
}
const removed = (f) => f.calls.filter(([method]) => method === 'problems.remove').map(([, ids]) => Array.from(ids))

test('Clear asks once, with how many each choice takes and from which host', async () => {
  const f = screen({ log: [entry('a'), entry('b', 'fixed'), entry('c', 'fixed')] })
  f.button(await f.shown(), 'Clear').props.onPress()
  const [title, , buttons] = f.alerts[0]
  assert.equal(title, 'Clear problems on Studio?')
  assert.deepEqual(
    Array.from(buttons, (item) => item.text),
    ['Cancel', 'Clear fixed (2)', 'Clear all (3)'],
  )
  assert.deepEqual(removed(f), [])
  buttons[1].onPress()
  await settle()
  assert.deepEqual(removed(f), [['b', 'c']])
  const tree = await f.shown()
  assert.equal(f.rows(tree).length, 1)
  f.button(tree, 'Clear').props.onPress()
  assert.equal(f.alerts[1][0], 'Clear 1 problem on Studio?')
  assert.deepEqual(
    Array.from(f.alerts[1][2], (item) => item.text),
    ['Cancel', 'Clear all'],
  )
})

test('an opened problem can be removed, after a question', async () => {
  const f = screen({ log: [entry('a'), entry('b')] })
  f.rows(await f.shown())[0].props.onPress()
  f.button(await f.shown(), 'Remove').props.onPress()
  assert.equal(f.alerts[0][0], 'Remove this problem from Studio?')
  f.alerts[0][2][1].onPress()
  await settle()
  assert.deepEqual(removed(f), [['a']])
  assert.equal(f.rows(await f.shown()).length, 1)
})

test('a host too old to remove problems says to update it', async () => {
  const f = screen({ log: [entry('a')], remove: new Error('Unknown method problems.remove') })
  f.button(await f.shown(), 'Clear').props.onPress()
  f.alerts[0][2][1].onPress()
  await settle()
  assert.deepEqual(f.errors, ['Update Ramu on Studio to remove problems from its log.'])
  assert.equal(f.rows(await f.shown()).length, 1)
})

test('a view-only device is offered nothing to clear', async () => {
  const f = screen({ log: [entry('a')], access: 'viewer' })
  assert.equal(f.button(await f.shown(), 'Clear'), undefined)
})
