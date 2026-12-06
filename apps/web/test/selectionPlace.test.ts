import { expect, it } from 'vitest'
import { selectionPlace, type SelectionState } from '../src/views/agent/lib/selectionPlace'

const frame = { top: 100, bottom: 700, left: 0, right: 800 }
const selected = (change: Partial<SelectionState> = {}): SelectionState => ({
  text: 'a few lines\nof the reply',
  inChat: true,
  message: 'assistant',
  rect: { top: 300, bottom: 340, left: 200, width: 200 },
  frame,
  ...change,
})

it('shows the actions above text selected in a message', () => {
  expect(selectionPlace(selected())).toEqual({
    text: 'a few lines\nof the reply',
    from: 'assistant',
    top: 260,
    left: 300,
  })
  expect(selectionPlace(selected({ message: 'user' }))?.from).toBe('user')
})

it('hides only when the selection is cleared, collapses or leaves the messages', () => {
  expect(selectionPlace(selected({ text: '' }))).toBeNull()
  expect(selectionPlace(selected({ text: '  \n ' }))).toBeNull()
  expect(selectionPlace(selected({ inChat: false }))).toBeNull()
  expect(selectionPlace(selected({ message: null }))).toBeNull()
})

it('follows the selection when the chat scrolls instead of hiding', () => {
  const before = selectionPlace(selected())
  const after = selectionPlace(selected({ rect: { top: 220, bottom: 260, left: 200, width: 200 } }))
  expect(after).not.toBeNull()
  expect(after!.top).toBe(before!.top - 80)
})

it('stays inside the chat while the selection runs past its edge', () => {
  // No room above under the header: below the selection.
  expect(selectionPlace(selected({ rect: { top: 110, bottom: 150, left: 200, width: 200 } }))?.top).toBe(158)
  // Scrolled up past the top, or down past the message box: pinned to the chat's edge, still shown.
  expect(selectionPlace(selected({ rect: { top: -400, bottom: 50, left: 200, width: 200 } }))?.top).toBe(104)
  expect(selectionPlace(selected({ rect: { top: 900, bottom: 950, left: 200, width: 200 } }))?.top).toBe(660)
  expect(selectionPlace(selected({ rect: { top: 300, bottom: 340, left: 0, width: 20 } }))?.left).toBe(110)
})
