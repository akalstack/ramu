import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const words = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key])

const load = (path, mocks) => {
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (id) => mocks[id] ?? new Proxy({}, { get: (_, name) => name }),
    },
  )
  return module.exports
}
const shared = load('../../../packages/shared/src/mergeWait.ts', {})

const missing = { from: ['Noah'], base: 'main', head: 'abc1234' }

/** The waiting card, what its alert asked and what it sent. */
function card(missingReview) {
  const sent = []
  const alerts = []
  const jsx = (type, props) => ({ type, props })
  const store = { invoke: async (...args) => void sent.push(args) }
  const review = load('../src/components/MergeWithoutReview.ts', {
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
    '@ramu/shared/mergeWait': shared,
    '../runtime/store': { useStore: () => store },
  })
  const { MergeWaitNotice } = load('../src/components/MergeWaitNotice.tsx', {
    react: { useState: (value) => [value, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { View: 'View' },
    '@ramu/shared/mergeWait': shared,
    '../theme': { font: {}, space: {} },
    '../i18n': { useSay: () => words },
    '../runtime/store': { useStore: () => store },
    './MergeWithoutReview': review,
  })
  const note = shared.missingReviewNote(missingReview)
  const tree = MergeWaitNotice({
    wait: { id: 'm', url: 'u', state: 'waiting', method: 'squash', deleteBranch: true, note, missingReview },
    place: { computerId: 'c', taskId: 't', repoId: 'r' },
    disabled: false,
    onChanged: () => {},
    onCancel: async () => {},
    onRetry: async () => {},
  })
  const found = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node?.props) return
    if (node.props.title) found.push(node.props)
    walk(node.props.children)
  }
  walk(tree)
  return { sent, alerts, buttons: found, text: JSON.stringify(tree) }
}

test('the waiting card merges without the review only after asking once, with the commit it showed', () => {
  const { sent, alerts, buttons, text } = card(missing)
  assert.match(text, /Waiting for a review from Noah\./)
  assert.deepEqual(
    buttons.map((button) => button.title),
    ['Cancel merge', 'Merge without review'],
  )
  buttons[1].onPress()
  assert.equal(sent.length, 0)
  const [, question, choices] = alerts[0]
  assert.equal(question, 'Noah hasn’t reviewed this. Merge into main anyway?')
  choices[1].onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [
    [
      'c',
      'forge.pullRequestAction',
      't',
      'r',
      'u',
      { kind: 'merge', method: 'squash', deleteBranch: true, head: 'abc1234', withoutReview: true },
    ],
  ])
})

test('where the account may not merge past the rules the card says why and has no button for it', () => {
  const { buttons, text } = card({ ...missing, required: true, refused: shared.REVIEW_REFUSED.permission })
  assert.deepEqual(
    buttons.map((button) => button.title),
    ['Cancel merge'],
  )
  assert.ok(text.includes(shared.REVIEW_REFUSED.permission))
})
