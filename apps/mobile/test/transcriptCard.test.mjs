import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)

const module = { exports: {} }
const code = ts.transpileModule(
  readFileSync(new URL('../src/components/TranscriptCard.tsx', import.meta.url), 'utf8'),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  },
).outputText
const palette = new Proxy({}, { get: (_target, key) => String(key) })
const named = new Proxy({}, { get: (_target, key) => String(key) })
const mocks = {
  'react-native': { View: 'View', Pressable: 'Pressable', StyleSheet: { create: (s) => s, hairlineWidth: 0.5 } },
  react: require('react'),
  'react/jsx-runtime': require('react/jsx-runtime'),
  '../i18n': { ago: () => 'now', useSay: () => (text) => text },
  '../theme': {
    font: { caption: 12, control: 13 },
    radius: { control: 8, card: 12 },
    space: { xs: 4, s: 8, m: 12 },
    useTheme: () => ({ c: palette }),
  },
  '../runtime/types': { providerNames: {} },
  './ui': { Card: 'Card', T: 'T', tap: () => {}, paletteTone: (tone) => tone },
  './OverflowRow': { canMask: false, gradientStyle: () => ({}), MaskedView: 'MaskedView' },
}
runInNewContext(code, { exports: module.exports, require: (id) => mocks[id] ?? named })

const { TranscriptCard } = module.exports

const elements = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(elements)
      : [node, ...elements(node.props?.children)]

test('a transcript card keeps the neutral surface with no coloured left edge', () => {
  const tree = elements(TranscriptCard({ label: 'Needs you', children: 'Details' }))
  assert.equal(tree[0].type, 'View')
  assert.equal(tree[0].props.accessibilityLabel, 'Needs you')
  for (const element of tree) {
    const style = element.props?.style
    const styles = Array.isArray(style) ? style.flat(Infinity) : [style]
    for (const part of styles) {
      if (!part || typeof part !== 'object') continue
      assert.equal(part.borderLeftWidth, undefined)
      assert.equal(part.borderLeftColor, undefined)
    }
  }
})
