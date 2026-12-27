import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as artifactPicker from '../../../packages/shared/src/artifactPicker.ts'

/** The panel's elements as plain objects, with Android's Back as the app would get it. */
function panel(props) {
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/ArtifactPickPanel.tsx', import.meta.url), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    },
  ).outputText
  const element = (type, { children, ...rest }) => ({ type, props: rest, children: [children].flat(Infinity) })
  const names = (given = {}) => new Proxy(given, { get: (target, name) => target[name] ?? name })
  let back
  const modules = {
    react: { useEffect: (effect) => effect() },
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'react-native': names({ BackHandler: { addEventListener: (_event, listener) => ((back = listener), {}) } }),
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '@ramu/shared/artifactPicker': artifactPicker,
    '../icons': names(),
    '../i18n': { useSay: () => (text, values) => text.replace('{0}', values?.[0]) },
    '../theme': { font: {}, space: { s: 8, l: 16 }, useTheme: () => ({ c: {} }) },
    './Keyboard': names(),
    './ui': names(),
  }
  const module = { exports: {} }
  runInNewContext(code, { module, exports: module.exports, require: (id) => modules[id] })
  const calls = []
  const on = Object.fromEntries(
    ['onChange', 'onStep', 'onClear', 'onStop', 'onSend'].map((name) => [
      name,
      (value) => calls.push(value === undefined ? name : `${name} ${value}`),
    ]),
  )
  const tree = module.exports.ArtifactPickPanel({ picked: null, change: '', sending: false, ...on, ...props })
  const all = (node) => (node && typeof node === 'object' ? [node, ...node.children.flatMap(all)] : [])
  const find = (label) =>
    all(tree).find((node) => [node.props.label, node.props.title, node.props.accessibilityLabel].includes(label))
  return { calls, find, back: () => back(), text: () => all(tree).flatMap((node) => node.children) }
}
const picked = { kind: 'Card', text: 'Total 42', wider: true, narrower: false }

test('it says how to start, and Back ends choosing', () => {
  const { calls, text, find, back } = panel({})
  assert.ok(text().includes('Tap what you want to change'))
  find('Cancel').props.onPress()
  assert.equal(back(), true)
  assert.deepEqual(calls, ['onStop', 'onStop'])
})

test('it names what is selected, widens it, and Back lets go of it first', () => {
  const { calls, find, back } = panel({ picked })
  assert.ok(find('Selected: Card. Total 42'))
  find('Select the larger part around it').props.onPress()
  assert.equal(find('Select a smaller part inside it').props.disabled, true)
  back()
  assert.deepEqual(calls, ['onStep wider', 'onClear'])
})

test('it sends only a written change, once', () => {
  assert.equal(panel({ picked, change: '  ' }).find('Send').props.disabled, true)
  assert.equal(panel({ picked, change: 'Bigger', sending: true }).find('Send').props.disabled, true)
  assert.equal(panel({ picked, change: 'Bigger' }).find('Send').props.disabled, false)
})
