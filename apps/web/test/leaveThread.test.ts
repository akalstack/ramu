import { describe, expect, it } from 'vitest'
import { escapeLeavesThread } from '../src/navigation/leaveThread'

const press = { key: 'Escape', modified: false, editing: false, overlayOpen: false, handled: false }

describe('Esc on a thread that fills the pane', () => {
  it('goes back to the list when nothing else wanted the key', () => {
    expect(escapeLeavesThread(press)).toBe(true)
  })

  it('leaves the key to an approval, dictation or find bar that handled it', () => {
    expect(escapeLeavesThread({ ...press, handled: true })).toBe(false)
  })

  it('closes an open dialog or menu first, and never leaves while typing', () => {
    expect(escapeLeavesThread({ ...press, overlayOpen: true })).toBe(false)
    expect(escapeLeavesThread({ ...press, editing: true })).toBe(false)
  })

  it('ignores other keys and Esc with a modifier', () => {
    expect(escapeLeavesThread({ ...press, key: 'Enter' })).toBe(false)
    expect(escapeLeavesThread({ ...press, modified: true })).toBe(false)
  })
})
