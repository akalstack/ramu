import { test } from 'node:test'
import assert from 'node:assert/strict'
import { screenStepAction } from '../src/runtime/screenViewer.ts'

test('each next step does one thing, and settings open the screen’s own section', () => {
  assert.deepEqual(screenStepAction('settings', true), { kind: 'settings', section: 'devices' })
  assert.deepEqual(screenStepAction('settings', false), { kind: 'settings', section: 'computer' })
  assert.deepEqual(screenStepAction('reconnect', false), { kind: 'reconnect' })
  assert.deepEqual(screenStepAction('close', true), { kind: 'close' })
})
