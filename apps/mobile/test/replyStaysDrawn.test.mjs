import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

/** A module and what it imports, as they are; `given` stands in for the modules a test cannot run. */
function real(url, given) {
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(url, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      URL,
      require: (id) =>
        id in given
          ? given[id]
          : real(
              id.startsWith('@ramu/shared/')
                ? new URL(`../../../packages/shared/src/${id.slice('@ramu/shared/'.length)}.ts`, import.meta.url)
                : new URL(`${id}.ts`, url),
              given,
            ),
    },
  )
  return module.exports
}

const element = (type, props, key) => ({ type, props, key })
const stub = new Proxy({}, { get: (_, name) => String(name) })
const { Markdown } = real(new URL('../src/components/Markdown.tsx', import.meta.url), {
  react: {
    createContext: (value) => ({ Provider: 'Provider', value }),
    memo: (component) => component,
    useContext: (context) => context.value,
    useEffect() {},
    useMemo: (run) => run(),
    useRef: (current) => ({ current }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useSyncExternalStore: (_, read) => read(),
  },
  'react/jsx-runtime': { Fragment: 'Fragment', jsx: element, jsxs: element },
  'react-native': { ...stub, StyleSheet: { create: (styles) => styles } },
  '../runtime/feedback': {},
  '../runtime/linkMenu': {},
  './LinkMenu': { linkHold: () => ({}) },
  './ReferenceChip': { ReferenceBadge: 'ReferenceBadge' },
  './Code': { CodeBlock: 'CodeBlock' },
  './Motion': { Arrive: 'Arrive' },
  './FindTarget': { useFindTarget: () => null, useFindLine: () => ({}) },
  '../theme': { useTheme: () => ({ textSize: 'default', c: {} }), TEXT_SCALE: {}, font: {}, radius: {} },
  '../runtime/prose': { phoneProse: () => ({ blockGap: 8 }) },
  '../runtime/imageRatio': {},
  './ImagePreview': {},
  './SmoothImage': {},
  './SidewaysScroll': { SidewaysScroll: 'SidewaysScroll' },
  './NativeMarkdown': { NativeMarkdown: 'NativeMarkdown', TextMarkContext: { value: null }, nativeMarkdown: true },
})

/** The native views a tree draws, each by the path React keeps it under: a changed path is a view drawn anew. */
function views(node, path = '', found = []) {
  if (Array.isArray(node)) node.forEach((child, index) => views(child, `${path}/${child?.key ?? index}`, found))
  else if (node && typeof node === 'object') {
    const at = `${path}>${typeof node.type === 'function' ? node.type.name : node.type}`
    if (typeof node.type === 'function') views(node.type(node.props), at, found)
    else if (node.type === 'NativeMarkdown' || node.type === 'CodeBlock') found.push(`${at}:${node.key ?? ''}`)
    else views(node.props.children, at, found)
  }
  return found
}
const drawn = (text, streaming) => views(element(Markdown, { text, streaming }))

for (const [name, text] of [
  ['paragraphs and a list', '## What changed\n\nThe reset flow.\n\n- one\n- two\n\nAll tests pass.'],
  ['a code block', 'Before.\n\n```ts\nconst a = 1\n```\n\nAfter.'],
  ['one line', 'Done.'],
])
  test(`a finished reply keeps the native views it streamed into: ${name}`, () => {
    assert.deepEqual(drawn(text, false), drawn(text, true))
  })

test('a code block arriving leaves the words already drawn above it in place', () => {
  const [before] = drawn('Before.', true)
  assert.equal(drawn('Before.\n\n```ts\nconst a', true)[0], before)
})

test('a code block being written is the same block from its first line until its fence closes', () => {
  const [, writing] = drawn('Before.\n\n```ts\nconst a', true)
  assert.ok(writing.includes('CodeBlock'))
  assert.deepEqual(drawn('Before.\n\n```ts\nconst a = 1\n```', true)[1], writing)
})
