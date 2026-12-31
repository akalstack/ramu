import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fittingWords } from '../src/runtime/fittingWords.ts'

// The line under a thread's title: its state, its repository, and its host while that is away.
const state = { mark: 11, word: 60, rank: 0 }
const repository = { mark: 14, word: 40, rank: 2 }
const host = { mark: 5, word: 50, rank: 1 }

test('every word shows where all of them fit', () => {
  assert.deepEqual(fittingWords([state, repository, host], 11 + 14 + 5 + 10 + 65 + 45 + 55), [true, true, true])
})

test('a word that does not fit is left out whole, the repository first and the state last', () => {
  const marks = 11 + 14 + 5 + 10
  assert.deepEqual(fittingWords([state, repository, host], marks + 65 + 55), [true, false, true])
  assert.deepEqual(fittingWords([state, repository, host], marks + 65), [true, false, false])
  assert.deepEqual(fittingWords([state, repository, host], marks), [false, false, false])
})

test('a shorter word may still take the room the state could not use', () => {
  assert.deepEqual(fittingWords([state, repository], 11 + 14 + 5 + 50), [false, true])
})
