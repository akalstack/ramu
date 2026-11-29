import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSource } from '../src/runtime/storeSource.ts'

test('readers hear of each new store once, read the current one, and stop when they leave', () => {
  const first = { language: 'en' }
  const source = createSource(first)
  const heard = []
  const leave = source.subscribe(() => heard.push(source.get().language))
  source.set(first)
  assert.deepEqual(heard, [])
  source.set({ language: 'id' })
  assert.deepEqual(heard, ['id'])
  leave()
  source.set({ language: 'en' })
  assert.deepEqual(heard, ['id'])
  assert.equal(source.get().language, 'en')
})

test('a reader that leaves while the others are told does not stop them hearing it', () => {
  const source = createSource(1)
  const heard = []
  const leave = source.subscribe(() => leave())
  source.subscribe(() => heard.push(source.get()))
  source.set(2)
  assert.deepEqual(heard, [2])
})
