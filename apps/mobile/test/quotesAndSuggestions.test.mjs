import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

/** Loads a component with its elements as plain objects, and the names it imports standing for themselves. */
function load(file, given = {}) {
  const module = { exports: {} }
  const element = (type, { children, ...props }) => ({ type, props, children: [children].flat(Infinity) })
  const named = (extra = {}) => new Proxy(extra, { get: (target, name) => (name in target ? target[name] : name) })
  const numbers = new Proxy({}, { get: () => 8 })
  runInNewContext(
    ts.transpileModule(readFileSync(new URL(`../src/components/${file}.tsx`, import.meta.url), 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (id) =>
        id === 'react/jsx-runtime'
          ? { jsx: element, jsxs: element, Fragment: 'Fragment' }
          : id === '../i18n'
            ? { useSay: () => (text) => text }
            : id === '../theme'
              ? {
                  useTheme: () => ({ c: {}, textSize: 'm' }),
                  TEXT_SCALE: { m: 1 },
                  font: numbers,
                  space: numbers,
                  radius: numbers,
                }
              : named(id === './ui' ? { tap() {} } : given[id]),
    },
  )
  return module.exports
}
/** A module and what it imports, as they are. */
function real(url) {
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(url, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (id) =>
        real(
          id.startsWith('@ramu/shared/')
            ? new URL(`../../../packages/shared/src/${id.slice('@ramu/shared/'.length)}.ts`, import.meta.url)
            : new URL(`${id}.ts`, url),
        ),
    },
  )
  return module.exports
}
const all = (node, type) =>
  !node || typeof node !== 'object'
    ? []
    : [...(node.type === type ? [node] : []), ...(node.children ?? []).flatMap((child) => all(child, type))]

test('a quote opens in full, with only what can be done with it where it is', () => {
  const { QuoteSheet } = load('QuoteSheet')
  const calls = []
  const draw = (extra) => QuoteSheet({ quote: 'The passage', onClose: () => calls.push('close'), ...extra })
  const titles = (sheet) => all(sheet, 'SheetOption').map((option) => option.props.title)
  assert.equal(QuoteSheet({ quote: undefined, onClose() {} }).props.open, false)
  assert.equal(all(draw({}), 'SelectableText')[0].children[0], 'The passage')
  // Outside a conversation there is nowhere to look, and a sent quote cannot be removed.
  assert.deepEqual(titles(draw({})), [])
  const sent = draw({ onFind: (quote) => calls.push(`find ${quote}`) })
  assert.deepEqual(titles(sent), ['Show in conversation'])
  all(sent, 'SheetOption')[0].props.onPress()
  assert.deepEqual(calls.splice(0), ['close', 'find The passage'])
  const draft = draw({ onFind() {}, onRemove: () => calls.push('remove') })
  assert.deepEqual(titles(draft), ['Show in conversation', 'Remove'])
  all(draft, 'SheetOption')[1].props.onPress()
  assert.deepEqual(calls, ['remove', 'close'])
})

test('a quote leads to where it was said: before the message that quotes it, and not to another that does', () => {
  const { quoteRow } = real(new URL('../src/runtime/quoteRow.ts', import.meta.url))
  const passage = 'Please run the tests again'
  const rows = [
    { id: 'said', kind: 'text', text: 'Please **run the tests** again.' },
    { id: 'tool', kind: 'tools', tools: [], entries: [] },
    { id: 'earlier', kind: 'user', text: `> ${passage}\n\nWhy?` },
    { id: 'sent', kind: 'user', text: `> ${passage}\n\nOkay` },
    { id: 'again', kind: 'text', text: `You quoted "${passage}", so I ran them.` },
  ]
  const found = (...args) => {
    const row = quoteRow(rows, ...args)
    return row && [row.id, row.index]
  }
  assert.deepEqual(found(passage, 'sent'), ['said', 0])
  // From the message box, the newest place it was said.
  assert.deepEqual(found(passage), ['again', 4])
  // A message still on its way comes after every row.
  assert.deepEqual(found(passage, 'not-here'), ['again', 4])
  assert.equal(found(passage, 'said'), null)
  assert.equal(found('Never said', 'sent'), null)
  // The person's own words and an agent's report can be quoted too.
  rows.unshift(
    { id: 'mine', kind: 'user', text: 'Use the blue one' },
    { id: 'report', kind: 'report', body: 'All green' },
  )
  assert.deepEqual(found('Use the blue one', 'sent'), ['mine', 0])
  assert.deepEqual(found('All green', 'sent'), ['report', 1])
})

test('a quote of a reply folded into a finished turn is found, with the folds that hide it', () => {
  const { quoteRow } = real(new URL('../src/runtime/quoteRow.ts', import.meta.url))
  const rows = [
    { id: 'ask', kind: 'user', text: 'Start' },
    { id: 'worked', kind: 'summary', items: [{ id: 'said', kind: 'text', text: 'The cache key is wrong.' }] },
    { id: 'answer', kind: 'text', text: 'Fixed.' },
  ]
  const found = quoteRow(rows, 'The cache key is wrong')
  assert.deepEqual([found?.id, found?.index, [...(found?.folds ?? [])]], ['worked', 1, ['summary:worked']])
})

test('an older turn is drawn down to, and words quoted from reasoning are found where Find would find them', () => {
  const { quoteRow, turnsToReach } = real(new URL('../src/runtime/quoteRow.ts', import.meta.url))
  assert.equal(turnsToReach([0, 4, 8, 12], 5), 3)
  assert.equal(turnsToReach([0, 4, 8, 12], 0), 4)
  // Rows before the first message are drawn once no turn is hidden.
  assert.equal(turnsToReach([2, 4], 0), 3)
  const rows = [
    { id: 'thought', kind: 'thinking', text: 'Maybe the lock is stale.' },
    { id: 'sent', kind: 'user', text: '> Maybe the lock is stale.\n\nWhy?' },
  ]
  assert.deepEqual([...quoteRow(rows, 'the lock is stale', 'sent').folds], ['thinking:thought'])
})
