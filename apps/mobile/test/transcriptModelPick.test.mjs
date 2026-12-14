import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RETRY_ON_CHOICE } from '@ramu/shared/chat/settingsChanges'
import { transcript } from '../src/runtime/transcript.ts'

const before = { provider: 'claude-code', model: 'a', access: 'full' }
const after = { ...before, model: 'b' }
const user = { kind: 'user', text: 'Go', at: 1 }

test('a model change held for a waiting question keeps the pick and says when it applies', () => {
  const rows = transcript([user, { kind: 'settings-waiting', settings: after, previous: before, turn: true }])
  const note = rows.find((row) => row.kind === 'note' && row.held)
  assert.equal(note.settings.model, 'b')
  assert.equal(note.detail, 'Applies when this turn ends')
})

test('a change that sends a limited thread back to work says so, translated', () => {
  const rows = transcript([user, { kind: 'settings', settings: after, previous: before, reason: RETRY_ON_CHOICE }])
  const note = rows.find((row) => row.kind === 'note' && row.settings)
  assert.equal(note.detail, RETRY_ON_CHOICE)
  assert.equal(note.detailIsCopy, true)
})
