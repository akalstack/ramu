import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { appModule, sharedModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
const { filesReads } = appModule('runtime/pullRequestFilesRead')
const at = (head) => ({ files: [{ path: 'a.ts' }], more: false, head })

/** The screen's reads against a host whose answers the test settles one by one. */
function screen(shown = null) {
  const asked = []
  const state = { shown, head: null }
  const reads = filesReads(() => new Promise((resolve, reject) => asked.push({ resolve, reject })), {
    shown: () => state.shown,
    show: (read) => (state.shown = read),
    head: (head) => (state.head = head),
  })
  return { asked, state, reads }
}

test('the first read shows, and a newer one is only offered until Load', async () => {
  const { asked, state, reads } = screen()
  const first = reads.offer()
  asked[0].resolve(at('a'))
  await first
  assert.deepEqual([state.shown.head, state.head], ['a', 'a'])
  const second = reads.offer()
  asked[1].resolve(at('b'))
  await second
  assert.deepEqual([state.shown.head, state.head], ['a', 'b'])
  // Still newer commits arrived meanwhile: Load reads what is there now, so one press is enough.
  const load = reads.load()
  asked[2].resolve(at('c'))
  await load
  assert.deepEqual([state.shown.head, state.head], ['c', 'c'])
})

test('a double press loads once, and a read asked for during it joins it', async () => {
  const { asked, state, reads } = screen(at('a'))
  const presses = [reads.load(), reads.load(), reads.offer()]
  assert.equal(asked.length, 1)
  asked[0].resolve(at('b'))
  await Promise.all(presses)
  assert.equal(state.shown.head, 'b')
})

test('an older answer that arrives after Load changes nothing', async () => {
  const { asked, state, reads } = screen(at('a'))
  const older = reads.offer()
  const load = reads.load()
  asked[1].resolve(at('c'))
  await load
  asked[0].resolve(at('b'))
  await older
  assert.deepEqual([state.shown.head, state.head], ['c', 'c'])
})

test('a load that failed keeps the diff and can be tried again', async () => {
  const { asked, state, reads } = screen(at('a'))
  const load = reads.load()
  asked[0].reject(new Error('Host went away'))
  await assert.rejects(load, /Host went away/)
  assert.equal(state.shown.head, 'a')
  const again = reads.load()
  asked[1].resolve(at('b'))
  await again
  assert.equal(state.shown.head, 'b')
})

const say = (text, values = {}) => text.replace(/\{(\d)\}/g, (_, key) => String(values[key]))
function notice(commits, hint) {
  const module = { exports: {} }
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/NewCommitsNotice.tsx', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } },
  ).outputText
  const theme = appModule('theme/scale')
  const mocks = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { View: 'View' },
    '@ramu/shared/pullRequests': sharedModule('pullRequests'),
    '../theme': { font: theme.typeScale, space: theme.space },
    '../i18n': { useSay: () => say },
    './ui': { Button: 'Button', Card: 'Card', RowAction: 'RowAction', T: 'T' },
  }
  runInNewContext(code, { exports: module.exports, require: (id) => mocks[id] })
  const tree = module.exports.NewCommitsNotice({
    commits: { count: null, loading: false, error: null, offline: null, onLoad() {}, ...commits },
    hint,
  })
  const nodes = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    nodes.push(node)
    walk(node.props.children)
  }
  walk(tree)
  return {
    tree,
    texts: nodes.filter((node) => node.type === 'T').map((node) => node.props.children),
    action: nodes.find((node) => node.type === 'RowAction' || node.type === 'Button'),
  }
}

test('the notice has padding on every side and names each state', () => {
  const ready = notice({ count: 3 })
  assert.equal(ready.tree.props.style.padding, 12)
  assert.deepEqual(ready.texts, ['3 new commits'])
  assert.deepEqual([ready.action.type, ready.action.props.label], ['RowAction', 'Load'])
  assert.deepEqual(notice({}).texts, ['Changed since you opened it'])
  assert.deepEqual(notice({ count: 1 }, 'Load them first').texts, ['1 new commit', 'Load them first'])

  const loading = notice({ count: 3, loading: true, error: 'old' })
  assert.deepEqual(loading.texts, ['3 new commits'])
  assert.deepEqual([loading.action.props.title, loading.action.props.disabled], ['Loading…', true])

  const offline = notice({ count: 3, offline: 'Studio', error: 'old' })
  assert.deepEqual(offline.texts, ['3 new commits', 'Offline · you can load them once Studio is back'])
  assert.equal(offline.action.props.disabled, true)

  let pressed = 0
  const failed = notice({ count: 3, error: 'HTTP 502', onLoad: () => pressed++ })
  assert.deepEqual(failed.texts, ['3 new commits', 'Could not load them: HTTP 502'])
  assert.equal(failed.action.props.label, 'Try again')
  failed.action.props.onPress()
  assert.equal(pressed, 1)
})
