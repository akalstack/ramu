import { TOUCH_TARGET } from '../src/theme/scale.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)

function load() {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(new URL('../src/components/TouchRow.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  runInNewContext(code, {
    exports: module.exports,
    require: (id) =>
      ({
        'react-native': { Pressable: 'Pressable', View: 'View' },
        '../theme': { TOUCH_TARGET },
        'react/jsx-runtime': require('react/jsx-runtime'),
      })[id],
  })
  return module.exports.TouchRow
}

test('a short row is pressable over the touch target without taking more room', () => {
  for (const height of [28, 32, 36]) {
    const tree = load()({ height, style: { minHeight: height }, children: 'row' })
    const [outer] = tree.props.style
    assert.equal(height + 2 * outer.paddingVertical, TOUCH_TARGET)
    assert.equal(outer.paddingVertical + outer.marginVertical, 0)
  }
})

test('the drawn row, not the padded touch area, shows that it is pressed', () => {
  const tree = load()({ height: 32, style: (pressed) => ({ opacity: pressed ? 0.6 : 1 }), children: 'row' })
  assert.equal(tree.props.children({ pressed: true }).props.style.opacity, 0.6)
})
