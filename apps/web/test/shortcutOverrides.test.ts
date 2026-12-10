import { describe, expect, it } from 'vitest'
import {
  applyShortcutOverrides,
  bindShortcut,
  keysFromPress,
  parseShortcutOverrides,
  resetShortcut,
} from '../src/shortcutOverrides'

const commands = [
  { id: 'palette', keys: 'mod+shift+p' },
  { id: 'files', keys: 'mod+p' },
  { id: 'sidebar', keys: 'mod+b' },
  { id: 'unbound' },
]

const press = (key: string, code: string, mods: Partial<Record<'meta' | 'ctrl' | 'alt' | 'shift', boolean>> = {}) => ({
  key,
  code,
  metaKey: !!mods.meta,
  ctrlKey: !!mods.ctrl,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
})

describe('shortcut overrides', () => {
  it('replaces, removes and remembers the default of each overridden command', () => {
    const bound = applyShortcutOverrides(commands, { files: 'mod+o', sidebar: null, unbound: 'alt+u' })
    expect(bound.map((command) => [command.id, command.keys, command.defaultKeys])).toEqual([
      ['palette', 'mod+shift+p', undefined],
      ['files', 'mod+o', 'mod+p'],
      ['sidebar', undefined, 'mod+b'],
      ['unbound', 'alt+u', undefined],
    ])
  })

  it('moves a key that another command uses, so one key never runs two things', () => {
    const next = bindShortcut({}, commands, 'unbound', 'mod+b')
    expect(next).toEqual({ unbound: 'mod+b', sidebar: null })
    const bound = applyShortcutOverrides(commands, next)
    expect(bound.filter((command) => command.keys === 'mod+b').map((command) => command.id)).toEqual(['unbound'])
  })

  it('drops the override when a command gets its default back, and Reset restores the default', () => {
    const changed = { files: 'mod+o' }
    expect(bindShortcut(changed, applyShortcutOverrides(commands, changed), 'files', 'mod+p')).toEqual({})
    expect(bindShortcut({}, commands, 'unbound', null)).toEqual({})
    expect(resetShortcut({ files: 'mod+o', sidebar: null }, 'files')).toEqual({ sidebar: null })
  })

  it('ignores malformed stored values instead of losing every shortcut', () => {
    expect(parseShortcutOverrides('not json')).toEqual({})
    expect(parseShortcutOverrides('[1]')).toEqual({})
    expect(parseShortcutOverrides(JSON.stringify({ a: 'mod+k', b: null, c: 4, d: 'mod+ k', e: '' }))).toEqual({
      a: 'mod+k',
      b: null,
    })
  })
})

describe('recording a key press', () => {
  it('writes presses the way commands name them, by physical key', () => {
    expect(keysFromPress(press('P', 'KeyP', { meta: true, shift: true }), true)).toBe('mod+shift+p')
    expect(keysFromPress(press('p', 'KeyP', { ctrl: true }), false)).toBe('mod+p')
    expect(keysFromPress(press('p', 'KeyP', { ctrl: true }), true)).toBe('ctrl+p')
    // ⌥B types ∫ on a Mac; the binding is still B.
    expect(keysFromPress(press('∫', 'KeyB', { meta: true, alt: true }), true)).toBe('mod+alt+b')
    expect(keysFromPress(press('{', 'BracketLeft', { meta: true, shift: true }), true)).toBe('mod+shift+[')
    expect(keysFromPress(press('!', 'Digit1', { meta: true, shift: true }), true)).toBe('mod+shift+1')
    expect(keysFromPress(press('ArrowUp', 'ArrowUp', { alt: true }), true)).toBe('alt+up')
    expect(keysFromPress(press('F5', 'F5'), true)).toBe('f5')
  })

  it('waits while only modifiers are held and refuses keys that would fire while typing', () => {
    expect(keysFromPress(press('Meta', 'MetaLeft', { meta: true }), true)).toBeNull()
    expect(keysFromPress(press('Shift', 'ShiftLeft', { shift: true }), true)).toBeNull()
    expect(keysFromPress(press('a', 'KeyA'), true)).toBeNull()
    expect(keysFromPress(press('A', 'KeyA', { shift: true }), true)).toBeNull()
  })
})
