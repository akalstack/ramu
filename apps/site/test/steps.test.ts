import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrived, covers, pinAt, stateAt, stepAt } from '../src/lib/steps.ts'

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

test('scrolling takes a demo through every step in order, and the last one comes while it is in view', () => {
  for (const [view, onPage, height, hold] of [
    [900, 350, 480, 540],
    [900, 3000, 520, 360],
    [664, 460, 740, 540],
  ] as const) {
    const pin = pinAt(height, view)
    const at = (scrolled: number) => stepAt({ onPage, hold, pin, scrolled, view }, 6)
    const down = Array.from({ length: onPage + height + hold }, (_, scrolled) => at(scrolled))
    assert.deepEqual([...new Set(down)], [0, 1, 2, 3, 4, 5])
    assert.ok(down.every((step, index) => index === 0 || step >= down[index - 1]!))
    assert.ok(down.indexOf(5) < onPage - pin + hold)
  }
})

test('a held demo stays below the header, or shows its end when it is taller than the window', () => {
  assert.equal(pinAt(500, 900), 236)
  assert.equal(pinAt(800, 700), -108)
})

test('a demo plays once most of it is in view, or half a window of a tall one', () => {
  assert.equal(arrived(700, 500, 900), false)
  assert.equal(arrived(500, 500, 900), true)
  assert.equal(arrived(500, 1300, 900), false)
  assert.equal(arrived(400, 1300, 900), true)
  assert.equal(arrived(-300, 500, 900), false)
})
