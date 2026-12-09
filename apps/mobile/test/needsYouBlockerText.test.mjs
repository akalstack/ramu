import { test } from 'node:test'
import assert from 'node:assert/strict'
import { needsYouBlockerText } from '../src/runtime/needsYouBlockerText.ts'

test('says what a waiting thread needs, with counts and the host reason, in both languages', () => {
  assert.equal(needsYouBlockerText({ kind: 'approval', count: 1 }, 'en'), '1 approval needed')
  assert.equal(needsYouBlockerText({ kind: 'approval', count: 3 }, 'en'), '3 approvals needed')
  assert.equal(needsYouBlockerText({ kind: 'question', count: 2 }, 'id'), '2 pertanyaan untuk dijawab')
  assert.equal(needsYouBlockerText({ kind: 'connector', count: 1 }, 'en'), 'Sign in to 1 connector')
  assert.equal(
    needsYouBlockerText({ kind: 'goal-blocked', reason: 'Needs a test database' }, 'en'),
    'Goal blocked: Needs a test database',
  )
  assert.equal(needsYouBlockerText({ kind: 'verification-failed' }, 'id'), 'Pemeriksaan tujuan gagal')
  assert.equal(needsYouBlockerText({ kind: 'turn-limit' }, 'en'), 'Goal reached its turn limit')
  assert.equal(needsYouBlockerText({ kind: 'turn-limit' }, 'id'), 'Tujuan mencapai batas giliran')
})
