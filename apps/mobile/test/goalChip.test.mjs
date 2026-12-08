import { test } from 'node:test'
import assert from 'node:assert/strict'
import { goalChipView } from '../src/runtime/goalChip.ts'

test('the goal chip says only its state: running, paused, or waiting on the person, never a turn count', () => {
  assert.deepEqual(goalChipView('active'), { status: 'running', word: null })
  assert.deepEqual(goalChipView('verifying'), { status: 'running', word: 'Verifying' })
  assert.deepEqual(goalChipView('paused'), { status: 'idle', word: 'Paused' })
  // A usage limit holds it; it continues by itself.
  assert.deepEqual(goalChipView('provider'), { status: 'idle', word: 'Waiting' })
  // Stopped at its turn limit, it waits on the person, as a blocked goal does.
  assert.deepEqual(goalChipView('turn-limit'), { status: 'needs-you', word: 'Needs you' })
  assert.deepEqual(goalChipView('blocked'), { status: 'needs-you', word: 'Needs you' })
})
