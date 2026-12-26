import { expect, it } from 'vitest'
import { installKeyboardIntent, isKeyboardAction } from '../src/lib/keyboardIntent'

const key = (name: string) => Object.assign(new Event('keydown'), { key: name })

it('counts keys but not a modifier held alone', () => {
  expect(isKeyboardAction({ key: 'k' })).toBe(true)
  expect(isKeyboardAction({ key: 'Escape' })).toBe(true)
  expect(isKeyboardAction({ key: 'Meta' })).toBe(false)
  expect(isKeyboardAction({ key: 'Shift' })).toBe(false)
})

it('marks the document from a key press until the next pointer press', () => {
  const attributes = new Set<string>()
  const root = {
    setAttribute: (name: string) => void attributes.add(name),
    removeAttribute: (name: string) => void attributes.delete(name),
  }
  const events = new EventTarget()
  installKeyboardIntent(root, events)
  events.dispatchEvent(key('Meta'))
  expect(attributes.has('data-keyboard-action')).toBe(false)
  events.dispatchEvent(key('k'))
  expect(attributes.has('data-keyboard-action')).toBe(true)
  events.dispatchEvent(new Event('pointerdown'))
  expect(attributes.has('data-keyboard-action')).toBe(false)
  // Holding Shift after a click is not a move to the keyboard, so the clicked button still shows no focus ring.
  events.dispatchEvent(key('Shift'))
  expect(attributes.has('data-pointer-action')).toBe(true)
  events.dispatchEvent(key('Tab'))
  expect(attributes.has('data-pointer-action')).toBe(false)
})
