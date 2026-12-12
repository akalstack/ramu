import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as matchWords from '../../../packages/shared/src/search/matchWords.ts'

const require = createRequire(import.meta.url)
const names = new Proxy({}, { get: (_, key) => String(key) })

/** A source file run as CommonJS, its imports answered from `mocks`. */
function run(path, mocks) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const module = { exports: {} }
  runInNewContext(code, { exports: module.exports, require: (id) => mocks[id] ?? names })
  return module.exports
}

const pickers = run('../../../packages/shared/src/pullRequestPickers.ts', { './search/matchWords': matchWords })

/** The phone's picker components, their children left as plain elements to inspect. */
function load() {
  return run('../src/components/PullRequestPickers.tsx', {
    react: { useState: (initial) => [initial, () => {}], useCallback: (callback) => callback, useEffect() {} },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': names,
    '../icons': names,
    './ui': new Proxy({ iconRowDivider: () => ({}) }, { get: (ui, key) => ui[key] ?? String(key) }),
    '@ramu/shared/pullRequestPickers': pickers,
    '../theme': { font: names, radius: names, space: names, useTheme: () => ({ c: names }) },
    '../i18n': {
      useSay:
        () =>
        (text, values = {}) =>
          text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? '')),
    },
    '../runtime/store': { useStore: () => ({ invoke: async () => null }) },
  })
}

const nodes = (tree) => {
  const found = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    found.push(node)
    walk(node.props?.children)
  }
  walk(tree)
  return found
}

/** Where the picker's people search would ask: a thread's repository on one host. */
const source = { computerId: 'host', taskId: 'task', repoId: 'repo', url: null }

const candidates = {
  reviewers: [
    { login: 'ana', name: 'Ana Lima' },
    { login: 'bo', suggested: true },
  ],
  assignees: null,
  labels: [{ name: 'bug', color: 'd73a4a' }],
  milestones: [{ id: '3', title: 'v1.2' }],
  current: { reviewers: ['ana'], assignees: [], labels: [], milestone: null },
}

test('a picker lists the search’s matches with a check on each chosen one, and tapping toggles it', () => {
  const { PickerOptions } = load()
  const changes = []
  const tree = PickerOptions({
    source,
    kind: 'reviewers',
    candidates,
    chosen: ['ana'],
    query: '',
    onChange: (next) => changes.push(next),
  })
  const options = nodes(tree).filter((node) => node.type === 'SheetOption')
  assert.deepEqual(
    options.map((node) => [node.props.title, node.props.selected, node.props.help]),
    [
      ['bo', false, 'Suggested'],
      ['ana', true, 'Ana Lima'],
    ],
  )
  options[0].props.onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(changes)), [['ana', 'bo']])
})

test('a name typed by hand is offered to add, and a milestone closes the picker once chosen', () => {
  const { PickerOptions } = load()
  const typed = nodes(
    PickerOptions({ source, kind: 'reviewers', candidates, chosen: [], query: 'dee', onChange() {} }),
  ).filter((node) => node.type === 'SheetOption')
  assert.deepEqual(
    typed.map((node) => node.props.title),
    ['Add “dee”'],
  )
  let picked = 0
  const changes = []
  const [milestone] = nodes(
    PickerOptions({
      source,
      kind: 'milestone',
      candidates,
      chosen: [],
      query: '',
      onChange: (next) => changes.push(next),
      onPicked: () => picked++,
    }),
  ).filter((node) => node.type === 'SheetOption')
  milestone.props.onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(changes)), [['3']])
  assert.equal(picked, 1)
})

test('a field row reads its choices aloud, or that there are none', () => {
  const { PickerRow } = load()
  const row = (kind) => PickerRow({ source, kind, candidates, onPress() {} })
  assert.equal(row('reviewers').props.accessibilityLabel, 'Reviewers: ana')
  assert.equal(row('labels').props.accessibilityLabel, 'Labels: No labels')
})
