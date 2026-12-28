import { test } from 'node:test'
import assert from 'node:assert/strict'
import { goalChipView } from '../src/runtime/goalChip.ts'

test('the goal chip says only its state, in the words of the sheet and the lists, never a turn count', () => {
  const goal = (status, more = {}) => ({
    id: 'g',
    objective: 'Ship',
    status,
    turns: 3,
    reason: '',
    updatedAt: 1,
    ...more,
  })
  assert.deepEqual(goalChipView('active', goal('active')), { status: 'running', word: null })
  assert.deepEqual(goalChipView('paused', goal('paused')), { status: 'idle', word: 'Paused' })
  // A usage limit holds it; it continues by itself.
  assert.deepEqual(goalChipView('provider', goal('paused', { pausedBy: 'provider-limit' })), {
    status: 'idle',
    word: 'Waiting',
  })
  assert.deepEqual(goalChipView('waiting', goal('active', { waiting: { on: 'checks' } })), {
    status: 'idle',
    word: 'Waiting for checks',
  })
  assert.deepEqual(goalChipView('waiting', goal('active', { waiting: { on: 'thread', title: 'Billing' } })), {
    status: 'idle',
    word: 'Waiting for {0}',
    values: { 0: 'Billing' },
  })
  // Stopped at its turn limit, it waits on the person to decide; a blocked goal asks nothing.
  assert.deepEqual(goalChipView('turn-limit', goal('turn-limit')), { status: 'needs-you', word: 'Turn limit reached' })
  assert.deepEqual(goalChipView('blocked', goal('blocked')), { status: 'idle', word: 'Blocked' })
})
