import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controlToggle, screenStepAction, showsControlLine } from '../src/runtime/screenViewer.ts'

const base = { viewOnly: false, allowed: true, takeable: true, free: false, inControl: false, asked: false }

test('each next step does one thing, and settings open the screen’s own section', () => {
  assert.deepEqual(screenStepAction('settings', true), { kind: 'settings', section: 'devices' })
  assert.deepEqual(screenStepAction('settings', false), { kind: 'settings', section: 'computer' })
  assert.deepEqual(screenStepAction('reconnect', false), { kind: 'reconnect' })
  assert.deepEqual(screenStepAction('close', true), { kind: 'close' })
})

test('the control toggle takes over from the agent and shows as on while this phone has control', () => {
  assert.deepEqual(controlToggle(base), { action: 'take', label: 'Take over', selected: false, disabled: false })
  assert.deepEqual(controlToggle({ ...base, inControl: true }), {
    action: 'release',
    label: 'Let the agent continue',
    selected: true,
    disabled: false,
  })
  assert.equal(controlToggle({ ...base, asked: true })?.disabled, true)
})

test('no toggle where it would do nothing: a free screen, a watching phone, or one without the permission', () => {
  assert.equal(controlToggle({ ...base, takeable: false }), null)
  assert.equal(controlToggle({ ...base, viewOnly: true }), null)
  assert.equal(controlToggle({ ...base, allowed: false }), null)
  // Handing back stays possible even after the permission was taken away.
  assert.equal(controlToggle({ ...base, allowed: false, inControl: true })?.action, 'release')
})

test('the control line shows only when someone else has the screen or the phone is waiting', () => {
  assert.equal(showsControlLine({ ...base, inControl: true }), false)
  assert.equal(showsControlLine({ ...base, free: true }), false)
  assert.equal(showsControlLine(base), true)
  assert.equal(showsControlLine({ ...base, inControl: true, asked: true }), true)
})
