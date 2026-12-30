import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'
import { appModule, sharedModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
const { indonesian } = sharedModule('locales/id')
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']

/** The row as the phone draws it at one level, with the drag its slider follows and what it was told and felt. */
function draw(props, { width = 390, fontScale = 1, say = (text) => text } = {}) {
  const drag = {}
  const settings = {}
  const pan = new Proxy(
    {},
    {
      get: (_target, key) => (value) => {
        if (key === 'onBegin' || key === 'onUpdate') drag[key] = value
        else settings[key] = value
        return pan
      },
    },
  )
  const chosen = []
  let taps = 0
  const mocks = {
    react: { useRef: (current) => ({ current }) },
    'react-native': {
      View: 'View',
      StyleSheet: { hairlineWidth: 0.5 },
      useWindowDimensions: () => ({ width, fontScale }),
    },
    'react-native-gesture-handler': {
      Gesture: { Pan: () => pan },
      GestureDetector: 'GestureDetector',
      GestureHandlerRootView: 'GestureHandlerRootView',
    },
    '../i18n': { useSay: () => say },
    '../runtime/mediaScrub': appModule('runtime/mediaScrub'),
    '@ramu/shared/providers/providers': sharedModule('providers/providers'),
    '../theme': {
      ...appModule('theme/scale'),
      font: appModule('theme/scale').typeScale,
      TEXT_SCALE: { default: 1 },
      useTheme: () => ({ c: {}, textSize: 'default' }),
    },
    './ui': { T: 'T', tap: () => taps++ },
  }
  const module = { exports: {} }
  new Function(
    'exports',
    'require',
    ts.transpileModule(readFileSync(new URL('../src/components/EffortRow.tsx', import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  )(module.exports, (id) => mocks[id] ?? require(id))
  const tree = module.exports.EffortRow({
    efforts: LEVELS,
    defaultEffort: 'medium',
    onChange: (effort) => chosen.push(effort),
    ...props,
  })
  const nodes = (node) =>
    node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)] : []
  const all = nodes(tree)
  const slider = all.find((node) => node.props?.accessibilityRole === 'adjustable')
  const text = (node) =>
    typeof node === 'string' ? node : [node?.props?.children].flat(Infinity).filter(Boolean).map(text).join('')
  return {
    root: tree,
    slider,
    settings,
    drag,
    chosen,
    taps: () => taps,
    words: all.filter((node) => node.type === 'T').map(text),
    act: (actionName) => slider.props.onAccessibilityAction({ nativeEvent: { actionName } }),
  }
}

test('a touch anywhere on the slider takes the nearest level, and a drag feels each level once', () => {
  const row = draw({ value: 'medium' })
  const { width, height } = row.slider.props.style
  assert.equal(height, 44)
  row.drag.onBegin({ x: width })
  assert.deepEqual(row.chosen, ['max'])
  // Many moves inside one stop, some past the slider's ends.
  for (let x = width + 30; x >= -30; x -= 1) row.drag.onUpdate({ x })
  assert.deepEqual(row.chosen, ['max', 'xhigh', 'high', 'medium', 'low'])
  assert.equal(row.taps(), 5)
})

test('the slider takes a drag from its first point, before the sheet can follow it', () => {
  assert.equal(draw({ value: 'low' }).settings.minDistance, 0)
})

test('touching the level in use changes and feels nothing', () => {
  const row = draw({ value: 'low' })
  row.drag.onBegin({ x: 5 })
  assert.deepEqual([row.chosen, row.taps()], [[], 0])
})

test('a screen reader hears the level with its default mark and steps through them, stopping at the ends', () => {
  const row = draw({ value: 'medium' })
  assert.deepEqual(row.slider.props.accessibilityValue, { text: 'Medium, default' })
  row.act('increment')
  assert.deepEqual(row.chosen, ['high'])
  const first = draw({ value: 'low' })
  first.act('decrement')
  assert.deepEqual(first.chosen, [])
  assert.deepEqual(first.slider.props.accessibilityValue, { text: 'Low' })
  const top = draw({ value: 'max' })
  top.act('increment')
  assert.deepEqual(top.chosen, [])
})

test('the row names the level and marks the default, in either language', () => {
  assert.ok(draw({ value: 'medium' }).words.includes('Medium · default'))
  assert.ok(draw({ value: 'xhigh' }).words.includes('Extra High'))
  const say = (text) => indonesian[text] ?? text
  assert.ok(draw({ value: 'medium' }, { say }).words.includes('Medium · bawaan'))
})

test('leaving the effort to the provider is the first stop, named Default, and can be chosen again', () => {
  const none = { efforts: ['', 'low', 'high'], defaultEffort: '' }
  const row = draw({ ...none, value: '' })
  assert.ok(row.words.includes('Default'))
  assert.deepEqual(row.slider.props.accessibilityValue, { text: 'Default' })
  const set = draw({ ...none, value: 'low' })
  assert.ok(set.words.includes('Low'))
  set.drag.onBegin({ x: 0 })
  assert.deepEqual(set.chosen, [''])
})

test('large text or a narrow phone gives the slider its own line, whatever the level', () => {
  const direction = (value, screen) => draw({ value }, screen).root.props.style.flexDirection
  for (const value of LEVELS) {
    assert.equal(direction(value, { width: 360 }), 'row')
    assert.equal(direction(value, { width: 320 }), 'column')
    assert.equal(direction(value, { width: 390, fontScale: 1.6 }), 'column')
  }
})
