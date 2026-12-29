import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowsLeft, threadsToLetGo } from '../src/runtime/heldThreads.ts'
import { memoryReadings, memoryText, noteMemory, usedMemory } from '../src/runtime/appMemory.ts'

test('the threads opened longest ago are let go, but never one that is busy', () => {
  const opened = new Set(['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(
    threadsToLetGo(opened, () => false, 3),
    ['a', 'b'],
  )
  assert.deepEqual(
    threadsToLetGo(opened, (key) => key === 'a', 3),
    ['b'],
  )
  assert.deepEqual(
    threadsToLetGo(opened, () => false, 9),
    [],
  )
})

test('a thread let go keeps its last rows, from the start of a turn', () => {
  const items = Array.from({ length: 10 }, (_, id) => ({ id, kind: id % 3 ? 'text' : 'user' }))
  assert.equal(rowsLeft(items, 10), items)
  assert.deepEqual(
    rowsLeft(items, 5).map((item) => item.id),
    [6, 7, 8, 9],
  )
  // A last turn longer than that is kept whole: its last rows alone would show work without what it was for.
  assert.deepEqual(
    rowsLeft(items, 2).map((item) => item.id),
    [9],
  )
  const long = items.map((item) => ({ ...item, kind: item.id === 2 ? 'user' : 'text' }))
  assert.deepEqual(
    rowsLeft(long, 3).map((item) => item.id),
    [2, 3, 4, 5, 6, 7, 8, 9],
  )
  const reply = items.map((item) => ({ ...item, kind: 'text' }))
  assert.equal(rowsLeft(reply, 5).length, 5)
})

test('memory is read from the engine, and noted at most every ten minutes with the first reading kept', () => {
  assert.equal(usedMemory({}), null)
  assert.equal(usedMemory({ HermesInternal: { getInstrumentedStats: () => ({ js_allocatedBytes: 5 }) } }), 5)
  assert.equal(usedMemory({ performance: { memory: { usedJSHeapSize: 7 } } }), 7)
  const held = { threads: 2, rows: 30 }
  assert.equal(noteMemory(held, 0, null), null)
  const minute = 60_000
  for (let at = 0; at <= 3000; at += 5) noteMemory(held, at * minute, (at + 1) * 1024 ** 2)
  assert.equal(memoryReadings()[0].at, 0)
  assert.equal(memoryReadings().length, 144)
  const text = memoryText({ at: 3001 * minute, used: 9 * 1024 ** 2, ...held })
  assert.match(text, /^1970-01-01T00:00:00\.000Z 1 MB, 2 threads, 30 rows\n/)
  assert.equal(text.split('\n').length, 145)
})
