import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profileSaveDelay, savedParts } from '../src/runtime/profileSave.ts'

const saved = { computers: [], projects: [], selected: null, language: 'en', outbox: [] }

test('a message on its way is saved promptly, even while a thread works', () => {
  assert.equal(profileSaveDelay(saved, { ...saved, outbox: [] }, true), 250)
})

test('a working thread waits for a longer pause, and a settled one is saved soon', () => {
  assert.equal(profileSaveDelay(saved, { ...saved }, true), 10_000)
  assert.equal(profileSaveDelay(saved, { ...saved }, false), 1500)
})

test('anything else that changed is saved soon while a thread works', () => {
  for (const change of [{ computers: [] }, { projects: [] }, { selected: 'a' }, { language: 'id' }])
    assert.equal(profileSaveDelay(saved, { ...saved, ...change }, true), 1500)
})

test('what the last save is remembered by leaves the transcripts out', () => {
  assert.deepEqual(savedParts({ ...saved, chats: [{ items: ['long'] }] }), saved)
})
