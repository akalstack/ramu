import assert from 'node:assert/strict'
import { test } from 'node:test'
import { covers, placeOf, stateAt } from '../src/lib/steps.ts'

test('a part of a demo shows during the steps it names', () => {
  const shown = (spec: string) => [0, 1, 2, 3, 4, 5, 6].filter((step) => covers(spec, step))
  assert.deepEqual(shown('3'), [3])
  assert.deepEqual(shown('1-2'), [1, 2])
  assert.deepEqual(shown('4-'), [4, 5, 6])
  assert.deepEqual(shown('0-2,4-'), [0, 1, 2, 4, 5, 6])
})

test('a part keeps its state until the next one, and has none before its first', () => {
  const states = (spec: string) => [0, 1, 2, 3, 4].map((step) => stateAt(spec, step))
  assert.deepEqual(states('0:run 2:ask 4:done'), ['run', 'run', 'ask', 'ask', 'done'])
  assert.deepEqual(states('3:done'), ['', '', '', 'done', 'done'])
})

test('a demo plays once a third of it is in view, or a quarter of a window of a tall one', () => {
  assert.equal(placeOf(900, 500, 900), 'below')
  assert.equal(placeOf(750, 500, 900), 'coming')
  assert.equal(placeOf(730, 500, 900), 'here')
  assert.equal(placeOf(690, 1300, 900), 'coming')
  assert.equal(placeOf(670, 1300, 900), 'here')
})

test('a demo counts as passed once too little of it is left below the header', () => {
  assert.equal(placeOf(-100, 500, 900), 'here')
  assert.equal(placeOf(-300, 500, 900), 'leaving')
  assert.equal(placeOf(-1000, 1300, 900), 'leaving')
  assert.equal(placeOf(-500, 500, 900), 'above')
})
