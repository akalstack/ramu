import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { codeLineOf, holdsOccurrence, partHolding, placeShift, sourceThrough } from '../src/runtime/findPlace.ts'
import { findInRows } from '../src/runtime/chatFind.ts'
import { markSource } from '../src/runtime/textMark.ts'

// Shared modules import their siblings without an extension, as the app's bundler resolves them; Node needs `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && context.parentURL?.includes('/packages/shared/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { copiedMarkdown } = await import('../src/runtime/nativeMarkdownSource.ts')

// The area between the find bar and the message box, on screen.
const clear = { top: 150, bottom: 550 }
const line = (top, height = 20) => ({ top, height })

test('a match already in clear view is left where it is', () => {
  assert.equal(placeShift(line(160), clear), 0)
  assert.equal(placeShift(line(500), clear), 0)
})

test('a match behind the message box, under the find bar or off screen lands in the upper part', () => {
  for (const top of [560, 540, 2000, 140, -900]) {
    const landed = top - placeShift(line(top), clear)
    assert.equal(landed, 250, `from ${top}`)
  }
})

test('a short area, with the keyboard open, keeps the whole line inside it', () => {
  const small = { top: 150, bottom: 190 }
  const landed = 400 - placeShift(line(400), small)
  assert.ok(landed >= small.top && landed + 20 <= small.bottom)
})

test('a block taller than the area starts in its upper part and is then left alone', () => {
  const shift = placeShift(line(900, 600), clear)
  assert.equal(900 - shift, 158)
  assert.equal(placeShift(line(900 - shift, 600), clear), 0)
})

test('matches in one message are counted in order, so Up and Down move between them', () => {
  const rows = [{ kind: 'text', id: 'a', text: 'deploy, then deploy, then deploy' }]
  assert.deepEqual(
    findInRows(rows, 'deploy').map((match) => [match.item, match.nth]),
    [
      ['a', 0],
      ['a', 1],
      ['a', 2],
    ],
  )
})

test('a match in a folded step names the step; words beside a message name no occurrence in it', () => {
  const rows = [
    { kind: 'summary', id: 's', items: [{ kind: 'thinking', id: 't', text: 'logs' }] },
    { kind: 'report', id: 'r', name: 'Logs helper', body: 'logs read' },
  ]
  assert.deepEqual(
    findInRows(rows, 'logs').map(({ item, nth, folds }) => [item, nth, folds]),
    [
      ['t', 0, ['summary:s', 'thinking:t']],
      ['r', -1, []],
      ['r', 0, ['report:r']],
    ],
  )
})

test('the message is cut after the word of the current match, wherever it is', () => {
  const list = '- first item\n- deploy the site\n- last deploy step'
  assert.equal(sourceThrough(list, 'deploy', 0), '- first item\n- deploy')
  assert.equal(sourceThrough(list, 'Deploy', 1), '- first item\n- deploy the site\n- last deploy')
  assert.equal(sourceThrough('| a | b |\n|---|---|\n| deploys| c |', 'deploy', 0), '| a | b |\n|---|---|\n| deploys')
  assert.equal(
    sourceThrough('see [the deploy log](ramu-file:today.log) now', 'deploy', 0),
    'see [the deploy log](ramu-file:today.log)',
  )
})

test('the current match is found across a message drawn in parts, code included', () => {
  const parts = ['deploy once', 'run deploy\ndeploy --prod', 'done']
  assert.deepEqual(partHolding(parts, 'deploy', 2), { part: 1, nth: 1 })
  assert.deepEqual(partHolding(parts, 'deploy', 9), { part: 1, nth: 1 })
  assert.equal(partHolding(parts, 'absent', 0), null)
  assert.deepEqual(codeLineOf(parts[1], 'deploy', 1), { line: 1, column: 0 })
  assert.equal(holdsOccurrence(parts[0], 'deploy', 1), false)
})

test('the current match is marked apart from the others, and copies as plain words', () => {
  const marked = markSource('Deploy, then deploy', ['deploy'], 1)
  assert.equal(marked, '==Deploy==, then ==[deploy](ramu-find:)==')
  assert.equal(copiedMarkdown(marked, true), 'Deploy, then deploy')
  // Inside a link's words it cannot be a link of its own.
  assert.equal(markSource('[the deploy log](https://x.test)', ['deploy'], 0), '[the ==deploy== log](https://x.test)')
  // Occurrences inside code are counted though they are not marked.
  assert.equal(markSource('`deploy` then deploy', ['deploy'], 1), '`deploy` then ==[deploy](ramu-find:)==')
})
