import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chipRow, MAX_CHIPS } from '../src/runtime/chipRow.ts'

const chip = (place, needsYou = false) => ({ place, needsYou })
const places = (chips) => chips.map((entry) => entry.place)
const everything = [
  'queue',
  'aside',
  'terminal',
  'running',
  'screen',
  'browser',
  'helpers',
  'goal',
  'continue',
  'provider',
  'recording',
].map((place) => chip(place))

test('four chips all show, in the row’s order whatever order they came in', () => {
  const { shown, folded } = chipRow([chip('queue'), chip('running'), chip('browser'), chip('goal')])
  assert.deepEqual(places(shown), ['goal', 'browser', 'running', 'queue'])
  assert.equal(folded.length, 0)
})

test('past four the row is three chips and “N more”, tools included, and nothing is lost', () => {
  for (let count = 5; count <= everything.length; count++) {
    const chips = everything.slice(0, count)
    const { shown, folded } = chipRow(chips)
    assert.equal(shown.length + 1, MAX_CHIPS)
    assert.deepEqual(new Set([...shown, ...folded]), new Set(chips))
  }
})

test('what needs the person comes first and is never folded away', () => {
  for (const needy of ['input', 'goal', 'helpers', 'connection', 'browser']) {
    const rest = everything.filter((entry) => entry.place !== needy)
    const { shown, folded } = chipRow([...rest, chip(needy, true)])
    assert.equal(shown[0].place, needy)
    assert.ok(folded.every((entry) => !entry.needsYou))
    assert.equal(shown.length + 1, MAX_CHIPS)
  }
  // Every one that can need the person at once still fits beside "N more".
  const three = chipRow([...everything.slice(0, 6), chip('connection', true), chip('input', true), chip('goal', true)])
  assert.deepEqual(places(three.shown), ['connection', 'input', 'goal'])
})

test('a chip keeps its place while its count or live mark changes', () => {
  const chips = everything.slice(0, 7)
  const marked = chips.map((entry) => ({ ...entry, count: 9, state: 'live' }))
  assert.deepEqual(places(chipRow(marked).shown), places(chipRow(chips).shown))
})
