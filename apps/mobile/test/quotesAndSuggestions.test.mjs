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
              ? { useTheme: () => ({ c: {} }), font: numbers, space: numbers, radius: numbers }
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
const style = (node) => Object.assign({}, node.props.style)

test('suggested messages share one line, each ending in … where it does not fit, and open in full when held', () => {
  const { NextMessageChips } = load('NextMessageChips')
  const long = 'Run every test again, then open a pull request with what changed and why'
  const used = []
  const previewed = []
  const row = NextMessageChips({
    messages: ['Commit it', long],
    onUse: (message) => used.push(message),
    onPreview: (message) => previewed.push(message),
  })
  assert.equal(all(row, 'ScrollView').length, 0)
  assert.equal(style(row).flexDirection, 'row')
  // The short one is never cut for the long one's sake; the long one takes what is left.
  assert.deepEqual(
    Array.from(row.children, (share) => [style(share).flexShrink, style(share).minWidth]),
    [
      [0, 0],
      [1, 0],
    ],
  )
  // Three that are all longer than their share each give way.
  const three = NextMessageChips({
    messages: ['Commit the change', 'Run all the tests', long],
    onUse() {},
    onPreview() {},
  })
  assert.deepEqual(
    Array.from(three.children, (share) => style(share).flexShrink),
    [1, 1, 1],
  )
  const label = all(row, 'T')[1]
  assert.deepEqual(
    [label.children[0], label.props.numberOfLines, label.props.ellipsizeMode, style(label).flexShrink],
    [long, 1, 'tail', 1],
  )
  const chip = all(row, 'Pressable')[1]
  assert.equal(chip.props.accessibilityLabel, long)
  chip.props.onLongPress()
  assert.deepEqual([previewed, used], [[long], []])
  chip.props.onPress()
  assert.deepEqual(used, [long])
})

test('a suggested message in full can be put in the box, once its sheet is told to close', () => {
  const { SuggestedMessageSheet } = load('NextMessageChips')
  const calls = []
  const draw = (message) =>
    SuggestedMessageSheet({ message, onClose: () => calls.push('close'), onUse: (text) => calls.push(text) })
  assert.equal(draw(undefined).props.open, false)
  const sheet = draw('Run the tests')
  assert.equal(sheet.props.open, true)
  assert.equal(all(sheet, 'T')[0].children[0], 'Run the tests')
  all(sheet, 'SheetOption')[0].props.onPress()
  assert.deepEqual(calls, ['close', 'Run the tests'])
})

test('a quote opens in full, with only what can be done with it where it is', () => {
  const { QuoteSheet } = load('QuoteSheet')
  const calls = []
  const draw = (extra) => QuoteSheet({ quote: 'The passage', onClose: () => calls.push('close'), ...extra })
  const titles = (sheet) => all(sheet, 'SheetOption').map((option) => option.props.title)
  assert.equal(QuoteSheet({ quote: undefined, onClose() {} }).props.open, false)
  assert.equal(all(draw({}), 'T')[0].children[0], 'The passage')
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
    { id: 'tool', kind: 'tools' },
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
