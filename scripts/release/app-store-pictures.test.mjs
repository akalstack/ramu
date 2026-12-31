import { test } from 'node:test'
import assert from 'node:assert/strict'
import { swapSteps, unchangedSets } from './app-store-pictures.mjs'

const pictures = (name, count) => Array.from({ length: count }, (_, index) => `${name}${index + 1}`)

test('uploads new pictures before it removes old ones, within Apple’s ten', () => {
  assert.deepEqual(swapSteps(pictures('old', 6), pictures('new', 6)), [
    { upload: ['new1', 'new2', 'new3', 'new4'], remove: ['old1', 'old2', 'old3', 'old4'] },
    { upload: ['new5', 'new6'], remove: ['old5', 'old6'] },
  ])
  assert.deepEqual(swapSteps([], pictures('new', 2)), [{ upload: ['new1', 'new2'], remove: [] }])
})

test('uploads and removes everything once, whatever the counts, and never holds more than ten', () => {
  for (let before = 0; before <= 10; before++)
    for (let after = 1; after <= 10; after++) {
      const [old, fresh] = [pictures('old', before), pictures('new', after)]
      const steps = swapSteps(old, fresh)
      let count = before
      for (const { upload, remove } of steps) {
        count += upload.length
        assert.ok(count <= 10, `${before} to ${after} held ${count}`)
        count -= remove.length
      }
      assert.deepEqual(
        steps.flatMap(({ upload }) => upload),
        fresh,
      )
      assert.deepEqual(
        steps.flatMap(({ remove }) => remove),
        old,
      )
    }
})

test('names the sets that a new version took over from the live one', () => {
  const live = { 'en-US/APP_IPHONE_67': ['a', 'b'], 'id/APP_IPHONE_67': ['c', 'd'] }
  assert.deepEqual(unchangedSets(live, live), ['en-US/APP_IPHONE_67', 'id/APP_IPHONE_67'])
  assert.deepEqual(unchangedSets({ ...live, 'id/APP_IPHONE_67': ['d', 'c'] }, live), ['en-US/APP_IPHONE_67'])
  assert.deepEqual(unchangedSets({ 'fr-FR/APP_IPHONE_67': [] }, live), [])
})
