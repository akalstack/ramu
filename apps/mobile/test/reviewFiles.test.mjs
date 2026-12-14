import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { folderOfPath, folderRows } from '../../../packages/shared/src/review/folderList.ts'
import { nextUnviewed } from '../../../packages/shared/src/review/nextUnviewed.ts'

function load() {
  const element = (type, { children, ...props }) => ({ type, props, children: [children].flat(Infinity) })
  const named = new Proxy({}, { get: (_, key) => String(key) })
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/components/ReviewFiles.tsx', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  const modules = {
    react: { useMemo: (make) => make(), useState: (initial) => [initial, () => {}] },
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'react-native': named,
    'react-native-safe-area-context': {
      SafeAreaProvider: 'SafeAreaProvider',
      useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
    },
    '@ramu/shared/review/folderList': { folderOfPath, folderRows },
    '@ramu/shared/review/nextUnviewed': { nextUnviewed },
    '../icons': named,
    '../theme': { TOUCH_TARGET: 44, font: named, radius: named, space: named, useTheme: () => ({ c: named }) },
    '../i18n': { useSay: () => (text) => text },
    './ui': named,
    './ReadableColumn': { ReadableColumn: 'ReadableColumn' },
  }
  runInNewContext(outputText, { module, exports: module.exports, require: (id) => modules[id] })
  return module.exports
}

const all = (node, found = []) => {
  if (node && typeof node === 'object') {
    found.push(node)
    node.children?.forEach((child) => all(child, found))
    if (node.props) all(node.props.composer, found)
  }
  return found
}
const file = (path, viewed = false) => ({
  key: path,
  path,
  status: 'M',
  additions: 1,
  deletions: 0,
  comments: 0,
  viewed,
})

test('Viewed moves on to the next unviewed file, by folder', () => {
  const { FileReviewBody } = load()
  const opened = []
  const ticked = []
  const tree = FileReviewBody({
    files: [file('src/a.ts'), file('test/b.ts'), file('src/c.ts', true), file('src/d.ts')],
    current: 'src/a.ts',
    onCurrent: (key) => opened.push(key),
    onViewed: (key, viewed) => ticked.push([key, viewed]),
    renderFile: () => null,
  })
  const toggle = all(tree).find((node) => node.props?.title === 'Mark viewed')
  toggle.props.onPress()
  assert.deepEqual(ticked, [['src/a.ts', true]])
  // src/c.ts is already viewed, and src/ is read before test/.
  assert.deepEqual(opened, ['src/d.ts'])
})

test('unticking stays on the file, and the ends have no further file', () => {
  const { FileReviewBody } = load()
  const opened = []
  const tree = FileReviewBody({
    files: [file('a', true)],
    current: 'a',
    onCurrent: (key) => opened.push(key),
    onViewed: () => {},
    renderFile: () => null,
  })
  all(tree)
    .find((node) => node.props?.title === 'Viewed')
    .props.onPress()
  assert.deepEqual(opened, [])
  const arrows = all(tree).filter((node) => /(Previous|Next) file/.test(node.props?.label ?? ''))
  assert.deepEqual(
    arrows.map((node) => node.props.disabled),
    [true, true],
  )
})
