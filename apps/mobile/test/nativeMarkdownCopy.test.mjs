import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const element = (type, props, key) => ({ type, props, key })
/** A module with what it imports; `given` stands in for the modules a test cannot run, the rest load as they are. */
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
      require: (id) => {
        if (id in given) return given[id]
        if (id.endsWith('.png')) return { default: 1 }
        const file = id.startsWith('@ramu/shared/')
          ? new URL(`../../../packages/shared/src/${id.slice('@ramu/shared/'.length)}.ts`, import.meta.url)
          : new URL(`${id}.ts`, url)
        return real(file, given)
      },
    },
  )
  return module.exports
}
const react = {
  createContext: (value) => ({ Provider: 'Provider', value }),
  useContext: (context) => context.value,
  useMemo: (run) => run(),
}
const reactNative = (OS) => ({
  Platform: { OS },
  UIManager: { hasViewManagerConfig: () => true },
  Image: { resolveAssetSource: () => ({ uri: 'icon' }) },
  StyleSheet: { hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
})
const jsx = { Fragment: 'Fragment', jsx: element, jsxs: element }

function nativeView(say = (text) => text) {
  const copied = []
  const { NativeMarkdown } = real(new URL('../src/components/NativeMarkdown.tsx', import.meta.url), {
    react,
    'react/jsx-runtime': jsx,
    'react-native': reactNative('ios'),
    'react-native-enriched-markdown': { EnrichedMarkdownText: 'EnrichedMarkdownText' },
    '../runtime/feedback': { copyText: async (text) => copied.push(text) },
    '../runtime/linkMenu': { openLinkMenu() {} },
    '../i18n': { useSay: () => say },
    '../theme': { useTheme: () => ({ c: {}, scheme: 'dark' }), radius: {} },
  })
  const view = NativeMarkdown({ source: 'x', prose: { size: 15, headings: [] }, actions: {} })
  return { props: view.props.children.props, copied }
}

test('a table’s menu copies it as CSV or as the Markdown it was written in, never with the app’s own links', () => {
  const { props, copied } = nativeView()
  const table = '| File | Note |\n| --- | ---: |\n| [src/a.ts](ramu-file:src%2Fa.ts) | one, **two** |\n'
  props.onSelectionCopy({ text: table, format: 'tableCsv' })
  props.onSelectionCopy({ text: table, format: 'tableMarkdown' })
  assert.deepEqual(copied, [
    'File,Note\r\nsrc/a.ts,"one, two"',
    '| File | Note |\n| --- | ---: |\n| `src/a.ts` | one, **two** |',
  ])
})

test('the table menu and what a screen reader hears are in the app’s language, with their places left to fill in', () => {
  const { props } = nativeView((text) => `id:${text}`)
  assert.equal(props.selectionMenuConfig.table.menu, 'id:Table actions')
  assert.equal(props.accessibilityLabels.table.row, 'id:Row {n}: {content}')
})

test('code and plain text select by word: on an iPhone through a field that cannot be typed in', () => {
  const draw = (OS) =>
    real(new URL('../src/components/SelectableText.tsx', import.meta.url), {
      'react/jsx-runtime': jsx,
      'react-native': reactNative(OS),
    }).SelectableText({ style: {}, children: 'const a = 1' })
  const field = draw('ios')
  assert.equal(field.type, 'TextInput')
  assert.equal(field.props.editable, false)
  assert.equal(field.props.scrollEnabled, false)
  assert.equal(field.props.children, 'const a = 1')
  assert.equal(draw('android').type, 'Text')
  assert.equal(draw('android').props.selectable, true)
})
