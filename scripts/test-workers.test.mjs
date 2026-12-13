import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testWorkers } from './test-workers.mjs'

test('an idle host gives a run half its cores', () => {
  assert.equal(testWorkers({ cores: 10, load: 0.5, override: '' }), 5)
})

test('a busy host gives a run only its idle cores, and at least one', () => {
  assert.equal(testWorkers({ cores: 10, load: 7.2, override: '' }), 2)
  assert.equal(testWorkers({ cores: 10, load: 30, override: '' }), 1)
})

test('RAMU_TEST_WORKERS sets the number outright', () => {
  assert.equal(testWorkers({ cores: 10, load: 30, override: '6' }), 6)
  assert.equal(testWorkers({ cores: 10, load: 0, override: 'many' }), 5)
})
