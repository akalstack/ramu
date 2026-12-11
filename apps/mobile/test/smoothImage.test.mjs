import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = ts.transpileModule(readFileSync(new URL('../src/components/SmoothImage.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText

const ExpoImage = () => null
const NativeImage = () => null

/** Loads SmoothImage on a platform, with or without expo-image's native half, and renders one element. */
function render(os, { native, expoImageThrows = false } = {}, props = {}) {
  const required = []
  const module = { exports: {} }
  runInNewContext(source, {
    exports: module.exports,
    require: (id) => {
      required.push(id)
      if (id === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }) }
      if (id === 'react-native') return { Image: NativeImage, Platform: { OS: os } }
      if (id === 'expo') return { requireOptionalNativeModule: (name) => (name === 'ExpoImage' && native ? {} : null) }
      if (id === 'expo-image') {
        if (expoImageThrows) throw new Error('native view missing')
        return { Image: ExpoImage }
      }
      throw new Error(`unexpected require ${id}`)
    },
  })
  return {
    element: module.exports.SmoothImage({ uri: 'data:image/png;base64,AA', fit: 'contain', ...props }),
    required,
  }
}

test('a build with expo-image decodes through it; a live frame is never cached', () => {
  const { element } = render('ios', { native: true }, { live: true, accessibilityLabel: 'Screen' })
  assert.equal(element.type, ExpoImage)
  assert.equal(element.props.source.uri, 'data:image/png;base64,AA')
  assert.equal(element.props.contentFit, 'contain')
  assert.equal(element.props.cachePolicy, 'none')
  assert.equal(element.props.accessibilityLabel, 'Screen')
  assert.equal(render('android', { native: true }).element.props.cachePolicy, undefined)
})

test('a build made before expo-image keeps React Native Image and never loads the package', () => {
  const { element, required } = render('ios', { native: false }, { fit: 'cover' })
  assert.equal(element.type, NativeImage)
  assert.equal(element.props.resizeMode, 'cover')
  assert.equal(element.props.source.uri, 'data:image/png;base64,AA')
  assert.ok(!required.includes('expo-image'))
})

test('the web, and a package that fails to load, fall back to React Native Image', () => {
  assert.equal(render('web', { native: true }).element.type, NativeImage)
  assert.equal(render('ios', { native: true, expoImageThrows: true }).element.type, NativeImage)
})

test('load and error callbacks reach the caller from either image', () => {
  for (const native of [true, false]) {
    const calls = []
    const { element } = render(
      'ios',
      { native },
      { onLoad: () => calls.push('load'), onError: () => calls.push('error') },
    )
    element.props.onLoad({ source: {} })
    element.props.onError({ error: 'x' })
    assert.deepEqual(calls, ['load', 'error'])
  }
})
