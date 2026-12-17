import * as tokens from '../../../packages/shared/src/tokens.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const palette = { run: 'run', need: 'need', needWash: 'needWash', bad: 'bad', ok: 'ok', text3: 'text3' }

// Loads StatusGlyph with Reanimated and the theme stubbed, so each state's drawing and the ring's loop can be read.
function load({ reduced = false } = {}) {
  const loops = []
  const transpile = (file) =>
    ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    }).outputText
  const physics = { exports: {} }
  runInNewContext(transpile('../src/runtime/motionPhysics.ts'), {
    exports: physics.exports,
    require: (id) => ({ '@ramu/shared/tokens': tokens })[id] ?? {},
  })
  const module = { exports: {} }
  runInNewContext(transpile('../src/components/StatusGlyph.tsx'), {
    exports: module.exports,
    require: (id) =>
      ({
        '@ramu/shared/tokens': tokens,
        'react-native': { View: 'View' },
        'react-native-reanimated': {
          __esModule: true,
          default: { View: 'ReanimatedView' },
          Easing: { linear: 'linear', ease: 'ease', inOut: (curve) => curve },
          useAnimatedStyle: (style) => style(),
          withRepeat: (value) => value,
          withTiming: (value) => value,
        },
        'react-native-svg': { __esModule: true, default: 'Svg', Circle: 'Circle', Path: 'Path' },
        '../i18n': { useSay: () => (text) => `id:${text}` },
        '../runtime/motionPhysics': physics.exports,
        '../theme': { useTheme: () => ({ c: palette }) },
        './Motion': {
          useReducedMotion: () => reduced,
          sharedLoop: () => ({ value: { value: 0.25 }, useRunning: (active) => active && loops.push(true) }),
        },
        './screenCovered': { useScreenCovered: () => false },
        'react/jsx-runtime': require('react/jsx-runtime'),
      })[id] ?? {},
  })
  return { StatusGlyph: module.exports.StatusGlyph, loops }
}

/** Renders function components down to host elements. */
function expand(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function') return expand(node.type(node.props))
  const children = node.props?.children
  return { ...node, props: { ...node.props, children: children === undefined ? undefined : expand(children) } }
}
const flat = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(flat)
      : [node, ...flat(node.props?.children)]

test('every state draws in the same box, so a row that changes state never moves', () => {
  const { StatusGlyph } = load()
  for (const status of tokens.STATUS_KINDS) {
    const tree = StatusGlyph({ status, size: 14 })
    assert.equal(tree.props.style.width, 14, status)
    assert.equal(tree.props.style.height, 14, status)
  }
})

test('each state has its own shape and colour', () => {
  const { StatusGlyph } = load()
  const shapes = (status) =>
    flat(expand(StatusGlyph({ status }))).filter((n) => n.type === 'Circle' || n.type === 'Path')
  assert.deepEqual(
    shapes('needs-you').map((n) => n.props.fill),
    ['needWash', 'need'],
  )
  assert.deepEqual(
    shapes('failed').map((n) => n.props.fill),
    ['bad'],
  )
  assert.equal(shapes('done')[0].type, 'Path')
  assert.equal(shapes('done')[0].props.stroke, 'ok')
  assert.equal(shapes('idle')[0].props.fill, 'none')
  assert.equal(shapes('idle')[0].props.stroke, 'text3')
  assert.deepEqual(
    shapes('running').map((n) => n.props.fill),
    ['run'],
  )
})

test('the running mark breathes on the shared pulse, and holds still under Reduce Motion', () => {
  const moving = load()
  const glyph = (h) => flat(expand(h.StatusGlyph({ status: 'running' }))).find((n) => n.type === 'ReanimatedView')
  const [, breathing] = glyph(moving).props.style
  // A quarter in it sits halfway down the shared range, opacity alone: no scale, and full strength at the loop point.
  assert.equal(Math.round(breathing.opacity * 1000), Math.round((1 - 0.55 * 0.5) * 1000))
  assert.equal(breathing.transform, undefined)
  assert.equal(moving.loops.length, 1)
  const still = load({ reduced: true })
  assert.equal(glyph(still).props.style[1].opacity, 1)
  assert.equal(still.loops.length, 0)
})

test('the glyph is named for VoiceOver unless the words beside it already say it', () => {
  const { StatusGlyph } = load()
  assert.equal(StatusGlyph({ status: 'needs-you' }).props.accessibilityLabel, 'id:Needs you')
  assert.equal(StatusGlyph({ status: 'failed', label: 'Build failed' }).props.accessibilityLabel, 'Build failed')
  assert.equal(StatusGlyph({ status: 'done', label: null }).props.accessible, false)
})
