import { expect, it } from 'vitest'
import { dismissesSelection, type Press } from '../src/lib/selectionDismiss'

const press = (over: Partial<Press> = {}): Press => ({
  button: 0,
  shiftKey: false,
  defaultPrevented: false,
  userSelect: 'none',
  editable: false,
  ...over,
})

it('clears marked text on a plain press on the app’s unselectable chrome', () => {
  expect(dismissesSelection(press())).toBe(true)
})

it('leaves the selection to the browser on selectable text, and to a control or menu that works on it', () => {
  // The browser already replaces the selection on text.
  expect(dismissesSelection(press({ userSelect: 'text' }))).toBe(false)
  expect(dismissesSelection(press({ userSelect: 'auto' }))).toBe(false)
  // Quote and the like prevent the press's default to act on what is marked.
  expect(dismissesSelection(press({ defaultPrevented: true }))).toBe(false)
  // A right click opens the menu for the selection; a shift click extends it.
  expect(dismissesSelection(press({ button: 2 }))).toBe(false)
  expect(dismissesSelection(press({ shiftKey: true }))).toBe(false)
  expect(dismissesSelection(press({ editable: true }))).toBe(false)
})
