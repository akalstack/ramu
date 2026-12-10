// The keys a test device takes from a keyboard: HID usages for an iOS Simulator's input socket and Android key codes
// for adb, so the person's own keystrokes and an agent's shortcuts reach the app as a hardware keyboard would.
import type { ComputerModifier } from '@ramu/shared/computerBridge'

/** Keys named the same in the viewer (KeyboardEvent.key) and in test_device_key, with a few short spellings. */
const ALIASES: Readonly<Record<string, string>> = {
  return: 'enter',
  esc: 'escape',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  del: 'delete',
  pgup: 'pageup',
  pgdn: 'pagedown',
  ' ': 'space',
}

const name = (key: string) => {
  const lower = key.length === 1 ? key.toLowerCase() : key.toLowerCase().replace(/[\s_-]/g, '')
  return ALIASES[lower] ?? lower
}

// USB HID keyboard page (0x07).
const HID: Readonly<Record<string, number>> = {
  enter: 0x28,
  escape: 0x29,
  backspace: 0x2a,
  tab: 0x2b,
  space: 0x2c,
  home: 0x4a,
  pageup: 0x4b,
  delete: 0x4c,
  end: 0x4d,
  pagedown: 0x4e,
  arrowright: 0x4f,
  arrowleft: 0x50,
  arrowdown: 0x51,
  arrowup: 0x52,
}

const HID_MODIFIER: Readonly<Record<ComputerModifier, number>> = { Control: 0xe0, Shift: 0xe1, Alt: 0xe2, Meta: 0xe3 }

// android.view.KeyEvent codes.
const ANDROID: Readonly<Record<string, number>> = {
  enter: 66,
  escape: 111,
  backspace: 67,
  tab: 61,
  space: 62,
  home: 122,
  end: 123,
  pageup: 92,
  pagedown: 93,
  delete: 112,
  arrowup: 19,
  arrowdown: 20,
  arrowleft: 21,
  arrowright: 22,
}

const ANDROID_MODIFIER: Readonly<Record<ComputerModifier, number>> = { Control: 113, Shift: 59, Alt: 57, Meta: 117 }

/** The HID usage for a key on an iOS Simulator, or null for one a keyboard does not have. */
export function hidUsage(key: string): number | null {
  const named = name(key)
  if (named in HID) return HID[named]!
  if (/^[a-z]$/.test(named)) return 0x04 + named.charCodeAt(0) - 97
  if (/^[1-9]$/.test(named)) return 0x1e + Number(named) - 1
  if (named === '0') return 0x27
  return null
}

/** The Android key code for a key, or null for one a keyboard does not have. */
export function androidKeyCode(key: string): number | null {
  const named = name(key)
  if (named in ANDROID) return ANDROID[named]!
  if (/^[a-z]$/.test(named)) return 29 + named.charCodeAt(0) - 97
  if (/^[0-9]$/.test(named)) return 7 + Number(named)
  return null
}

export const hidModifiers = (modifiers: readonly ComputerModifier[] = []) =>
  modifiers.map((modifier) => HID_MODIFIER[modifier])

export const androidModifiers = (modifiers: readonly ComputerModifier[] = []) =>
  modifiers.map((modifier) => ANDROID_MODIFIER[modifier])

/** What test_device_key and the error for an unknown key list. */
export const TEST_DEVICE_KEYS =
  'Enter, Escape, Backspace, Delete, Tab, Space, the arrow keys, Home, End, PageUp, PageDown, letters and digits with Control, Alt, Meta or Shift, plus the device actions Back, Home, DismissKeyboard and AppSwitcher'

type Point = { x: number; y: number }
/** A device control the viewer's key row sends, as the input socket takes it: a hardware button or a gesture. */
export type DeviceNavigation =
  { kind: 'button'; button: 'home' | 'back' | 'app_switcher' | 'lock' } | { kind: 'drag'; from: Point; to: Point }

/**
 * Home, Back, the app switcher and Lock for each platform, in fractions of the screen. An iPhone has no Back button, so
 * Back is the edge swipe from the left that apps use to go back.
 */
export function deviceNavigation(platform: 'ios' | 'android', key: string): DeviceNavigation | null {
  if (key === 'Home') return { kind: 'button', button: 'home' }
  if (key === 'AppSwitcher') return { kind: 'button', button: 'app_switcher' }
  if (key === 'Lock') return { kind: 'button', button: 'lock' }
  if (key !== 'Back' && key !== 'Escape') return null
  return platform === 'ios'
    ? { kind: 'drag', from: { x: 0.005, y: 0.5 }, to: { x: 0.7, y: 0.5 } }
    : { kind: 'button', button: 'back' }
}
