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

const text = (node) =>
  node === null || node === undefined || typeof node === 'boolean'
    ? ''
    : typeof node === 'object'
      ? (Array.isArray(node) ? node : node.children).map(text).join('')
      : String(node)
const drawn = (node) =>
  all(node)
    .map((each) =>
      typeof each.type === 'function' ? all(each.type({ ...each.props, children: each.children })) : each,
    )
    .flat()

test('a row leaves out a zero count and the letter of a plain edit, and still says the status aloud', () => {
  const { ReviewListRow } = load()
  const row = (more) => {
    const tree = drawn(ReviewListRow({ row: { file: { ...file('src/a.ts'), ...more } }, onOpen() {}, onViewed() {} }))
    const shown = tree.filter((node) => node.type === 'T' && !node.children.some((child) => child?.type === 'T'))
    return {
      words: shown.map(text),
      label: tree.find((node) => node.props.accessibilityRole === 'button').props.accessibilityLabel,
    }
  }
  assert.deepEqual(row({ additions: 1 }), { words: ['a.ts', '+1'], label: 'src/a.ts, Modified, +1 −0' })
  assert.deepEqual(row({ status: 'D', additions: 0, deletions: 77 }), {
    words: ['D', 'a.ts', '−77'],
    label: 'src/a.ts, Deleted, +0 −77',
  })
  assert.deepEqual(row({ status: 'A', additions: 2, deletions: 3 }).words, ['A', 'a.ts', '+2', '−3'])
  assert.deepEqual(row({ status: 'R', additions: 0 }).words, ['R', 'a.ts'])
})

test('one line counts the files, their lines and the viewed ones', () => {
  const { ReviewProgress } = load()
  const words = (props) =>
    drawn(ReviewProgress(props))
      .filter((node) => node.type === 'T')
      .map(text)
  const files = [file('a', true), { ...file('b'), deletions: 4 }]
  assert.deepEqual(words({ files }).slice(0, 2), ['{0} files', '+2 −4'])
  assert.ok(words({ files }).includes('{0} of {1} viewed'))
  assert.ok(!words({ files, viewable: false }).includes('{0} of {1} viewed'))
  assert.equal(words({ files: [file('a')] })[0], '1 file')
})

test('the foot of a run’s changes has one main action, and the comment on the run beside it', () => {
  const { RunReviewBar } = load()
  const opened = []
  const bar = (files, more = {}) =>
    all(
      RunReviewBar({
        files,
        waiting: 0,
        busy: false,
        onOpen: (key) => opened.push(key),
        onSend: () => opened.push('send'),
        onComment: () => opened.push('comment'),
        ...more,
      }),
    ).filter((node) => node.type === 'Button')
  const titles = (...args) => bar(...args).map((node) => [node.props.title, node.props.kind ?? 'primary'])
  const comment = ['Comment', 'secondary']
  assert.deepEqual(titles([file('b'), file('a')]), [['Review files', 'primary'], comment])
  assert.deepEqual(titles([file('a', true), file('b')]), [['Continue review', 'primary'], comment])
  assert.deepEqual(titles([file('a', true)]), [comment])
  assert.deepEqual(titles([]), [comment])
  // Comments that wait come first, whether or not every file is viewed.
  assert.deepEqual(titles([file('a')], { waiting: 1 }), [['Send 1 comment', 'primary'], comment])
  assert.deepEqual(titles([file('a', true)], { waiting: 2 }), [['Send {count} comments', 'primary'], comment])
  // A device that may only read reads.
  const reads = { onSend: undefined, onComment: undefined }
  assert.deepEqual(titles([file('a')], { ...reads, waiting: 1 }), [['Review files', 'primary']])
  assert.equal(RunReviewBar({ files: [file('a', true)], waiting: 0, busy: false, onOpen() {}, ...reads }), null)
  bar([file('a', true), file('b')])[0].props.onPress()
  bar([file('a')], { waiting: 1 })[0].props.onPress()
  bar([])[0].props.onPress()
  assert.deepEqual(opened, ['b', 'send', 'comment'])
})
