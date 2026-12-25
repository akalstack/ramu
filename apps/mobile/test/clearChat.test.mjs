import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { clearAfterUndo } = appModule('runtime/clearChat')
const toast = appModule('runtime/toast')
const words = { cleared: 'Conversation cleared', undo: 'Undo', failed: 'Could not clear the conversation' }
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('Clear chat asks the host only once Undo was not taken, and takes its Undo away then', async () => {
  let cleared = 0
  clearAfterUndo(async () => void cleared++, words, 10)
  assert.equal(toast.currentToast()?.message, 'Conversation cleared')
  assert.equal(cleared, 0)
  await pause(30)
  assert.equal(cleared, 1)
  assert.equal(toast.currentToast(), null)
})

test('Undo within the wait keeps the conversation: the host is never asked', async () => {
  let cleared = 0
  clearAfterUndo(async () => void cleared++, words, 10)
  toast.currentToast()?.action?.run()
  await pause(30)
  assert.equal(cleared, 0)
})

test('a host that refuses says so', async () => {
  clearAfterUndo(() => Promise.reject(new Error('offline')), words, 5)
  await pause(30)
  assert.equal(toast.currentToast()?.message, 'Could not clear the conversation: offline')
  assert.equal(toast.currentToast()?.error, true)
})
