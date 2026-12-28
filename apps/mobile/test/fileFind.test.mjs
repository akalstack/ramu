import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_FILE_MATCHES,
  findInLines,
  markTokens,
  matchFrom,
  matchOffset,
  matchesByLine,
} from '../src/runtime/fileFind.ts'

test('words are found as typed, in any case unless it is matched', () => {
  const lines = ['Find a.b', 'find', 'İ find a+b']
  assert.deepEqual(
    findInLines(lines, 'find').map(({ line, column }) => [line, column]),
    [
      [0, 0],
      [1, 0],
      [2, 2],
    ],
  )
  assert.equal(findInLines(lines, 'find', true).length, 2)
  assert.equal(findInLines(lines, 'a.b').length, 1, 'a dot is a dot')
  assert.equal(findInLines(lines, ' ').length, 3, 'a space is found too')
  assert.deepEqual(findInLines(lines, ''), [])
})

test('the largest file that can be edited is searched at once, and its count stops at the limit', () => {
  const lines = Array.from({ length: 2_000 }, () => 'a'.repeat(100))
  const began = performance.now()
  assert.equal(findInLines(lines, 'a').length, MAX_FILE_MATCHES)
  assert.ok(performance.now() - began < 500)
})

test('a match knows its place in the whole text, and a find starts at the cursor', () => {
  const lines = ['one', 'two one', 'one']
  const matches = findInLines(lines, 'one')
  const text = lines.join('\n')
  for (const match of matches) assert.equal(text.slice(matchOffset(lines, match)).startsWith('one'), true)
  assert.equal(matchFrom(lines, matches, 0), 0)
  assert.equal(matchFrom(lines, matches, 1), 1)
  assert.equal(matchFrom(lines, matches, 8), 1)
  assert.equal(matchFrom(lines, matches, 9), 2)
  assert.equal(matchFrom(lines, matches, text.length), 0, 'past the last, the first again')
  assert.equal(matchFrom(lines, [], 4), 0)
})

test('marks cut across the colours without changing the text or its scopes', () => {
  const tokens = [{ text: 'const ', scope: 'k' }, { text: 'st = ' }, { text: "'st'", scope: 's' }]
  const line = tokens.map((token) => token.text).join('')
  const matches = matchesByLine(findInLines([line], 'st')).get(0)
  const marked = markTokens(tokens, matches, 6)
  assert.equal(marked.map((token) => token.text).join(''), line)
  assert.deepEqual(
    marked.filter((token) => token.mark).map(({ text, scope, mark }) => [text, scope, mark]),
    [
      ['st', 'k', 'match'],
      ['st', undefined, 'current'],
      ['st', 's', 'match'],
    ],
  )
  // One match over two colours is marked in both.
  const across = markTokens(tokens, findInLines([line], 't st'), 4)
  assert.deepEqual(
    across.filter((token) => token.mark).map((token) => token.text),
    ['t ', 'st'],
  )
})
