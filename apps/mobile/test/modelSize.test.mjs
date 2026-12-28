import assert from 'node:assert/strict'
import test from 'node:test'
import { checkModelSize, modelProblem } from '../src/runtime/modelSize.ts'

test('a model too large for the phone says so instead of blaming the connection', () => {
  const MB = 1024 * 1024
  for (const size of [5, 13, 20, 30]) assert.doesNotThrow(() => checkModelSize(size * MB))
  let refused
  try {
    checkModelSize(60 * MB)
  } catch (error) {
    refused = error
  }
  assert.match(modelProblem(refused), /too large/)
  assert.match(modelProblem(new Error('The answer was too large to send (18 MB).')), /too large/)
  assert.match(modelProblem(new Error('Connection lost')), /Connect to this host/)
})
