import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RESUME_ON_CHOICE, WAIT_ON_CHOICE } from '@ramu/shared/chat/settingsChanges'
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

test('a change that sends a limited thread back to work, or waits on the new choice, says so, translated', () => {
  for (const reason of [RESUME_ON_CHOICE, WAIT_ON_CHOICE, 'Trying again on your new choice']) {
    const rows = transcript([user, { kind: 'settings', settings: after, previous: before, reason }])
    const note = rows.find((row) => row.kind === 'note' && row.settings)
    assert.equal(note.detail, reason)
    assert.equal(note.detailIsCopy, true)
    assert.ok(note.chosen)
  }
})

test('a change the person made is told from one Ramu made at a limit, with when, also once folded', () => {
  const work = { ...before, accountId: 'work' }
  const change = (settings, previous, reason, at) => ({ kind: 'settings', settings, previous, reason, at })
  const noteOf = (...events) => transcript([user, ...events]).find((row) => row.kind === 'note' && row.settings)
  assert.deepEqual(noteOf(change(work, before, 'Changed conversation settings', 7)).chosen, { at: 7 })
  assert.equal(noteOf(change(work, before, 'Limit reached — continuing on another login', 7)).chosen, undefined)
  // The login, then the model, with nothing said between: one line from the earlier login to the new one.
  const folded = noteOf(
    change(work, before, 'Changed conversation settings', 7),
    change({ ...work, model: 'b' }, work, 'Changed conversation settings', 8),
  )
  assert.equal(folded.previous.accountId, undefined)
  assert.equal(folded.settings.accountId, 'work')
  assert.deepEqual(folded.chosen, { at: 8 })
})
