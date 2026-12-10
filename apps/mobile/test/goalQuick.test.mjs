import { test } from 'node:test'
import assert from 'node:assert/strict'
import { goalQuickLine, quickOutcomeCopy, withQuickCheck } from '../src/runtime/goalQuick.ts'

test('a goal shows no quick check when the project names none', () => {
  assert.equal(goalQuickLine({}), null)
})

test('the quick check line says whether it is on, how the latest run ended and whether that failed', () => {
  assert.deepEqual(goalQuickLine({ quickCommand: 'pnpm check:quick' }), {
    command: 'pnpm check:quick',
    on: true,
    latest: null,
    failed: false,
  })
  const failed = goalQuickLine({ quick: { command: 'pnpm q', ok: false, code: 2, at: 7, tail: '' } })
  assert.equal(failed.on, true)
  assert.deepEqual(failed.latest, { copy: ['Exit code {0}', { 0: 2 }], at: 7 })
  assert.equal(failed.failed, true)
  const skipped = goalQuickLine({ quick: { command: 'pnpm q', ok: false, code: null, skipped: true, at: 7, tail: '' } })
  assert.equal(skipped.failed, false)
  assert.deepEqual(skipped.latest.copy, ['Skipped, host busy'])
  // Turned off, the latest run is not reported.
  const off = goalQuickLine({
    quickCommand: 'pnpm q',
    quickCheck: false,
    quick: { command: 'pnpm q', ok: true, at: 1 },
  })
  assert.equal(off.on, false)
  assert.equal(off.latest, null)
})

test('outcomes read in the desktop’s words, and the switch shows at once without touching the original goal', () => {
  assert.deepEqual(quickOutcomeCopy({ kind: 'passed' }), ['Passed'])
  assert.deepEqual(quickOutcomeCopy({ kind: 'timed-out' }), ['Timed out'])
  assert.deepEqual(quickOutcomeCopy({ kind: 'unrunnable' }), ['Could not run'])
  const goal = { objective: 'x', quickCheck: true }
  assert.equal(withQuickCheck(goal, false).quickCheck, false)
  assert.equal(goal.quickCheck, true)
})
