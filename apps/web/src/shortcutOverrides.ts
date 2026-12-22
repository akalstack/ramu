import { useCallback, useSyncExternalStore } from 'react'
import { deviceStorage } from './deviceStorage'

/**
 * The person's own shortcuts, by command id: a key string such as "mod+shift+p" replaces the command's default and
 * `null` takes its shortcut away. Kept on the device, like the sidebar width, so every host's window uses the same keys
 * the hands on this keyboard learned.
 */
export type ShortcutOverrides = Record<string, string | null>

export const SHORTCUT_OVERRIDES_KEY = 'ramu.shortcuts'

/** Review changes: the shown thread's, or in a chat those of the threads it started. */
export const REVIEW_KEYS = 'mod+d'

/** Jump to the next thread that needs you, skipping the current one. */
export const NEXT_NEEDS_YOU_KEYS = 'mod+alt+n'

/** Send the composer's message and jump to the next thread that needs you. */
export const SEND_AND_NEXT_KEYS = 'mod+shift+enter'

/** A key string as this keyboard labels it, such as ⌘D or Ctrl+D. */
export function formatKeys(keys: string): string {
  const sym: Record<string, string> = navigator.userAgent.includes('Mac')
    ? { mod: '⌘', shift: '⇧', alt: '⌥', ctrl: '⌃', right: '→', left: '←', up: '↑', down: '↓', tab: '⇥', enter: '↩' }
    : {
        mod: 'Ctrl+',
        shift: 'Shift+',
        alt: 'Alt+',
        ctrl: 'Ctrl+',
        right: '→',
        left: '←',
        up: '↑',
        down: '↓',
        tab: 'Tab',
        enter: 'Enter',
      }
  return keys
    .split('+')
    .map((k) => sym[k] ?? k.toUpperCase())
    .join('')
}

const KEYS = /^(?:(?:mod|ctrl|alt|shift)\+)*[^+\s]+$/

/** Reads stored overrides; anything malformed is dropped rather than breaking every shortcut. */
export function parseShortcutOverrides(raw: string | null): ShortcutOverrides {
  if (!raw) return {}
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const overrides: ShortcutOverrides = {}
  for (const [id, keys] of Object.entries(value)) {
    if (keys === null || (typeof keys === 'string' && KEYS.test(keys))) overrides[id] = keys
  }
  return overrides
}

/** Commands with the person's keys in place of the defaults; `defaultKeys` keeps what Reset puts back. */
export function applyShortcutOverrides<C extends { id: string; keys?: string }>(
  commands: C[],
  overrides: ShortcutOverrides,
): (C & { defaultKeys?: string })[] {
  return commands.map((command) => {
    if (!(command.id in overrides)) return command
    const keys = overrides[command.id]
    return { ...command, keys: keys ?? undefined, defaultKeys: command.keys }
  })
}

/** The commands other than `id` that use `keys` now, so binding it can say what loses its shortcut. */
export function shortcutConflicts<C extends { id: string; keys?: string }>(
  commands: C[],
  id: string,
  keys: string,
): C[] {
  return commands.filter((command) => command.id !== id && command.keys === keys)
}

/**
 * Binds `keys` to `id`, taking it off every command that used it so one key never runs two things. Binding a command
 * back to its default drops the override, so a later change to the default reaches it.
 */
export function bindShortcut<C extends { id: string; keys?: string; defaultKeys?: string }>(
  overrides: ShortcutOverrides,
  commands: C[],
  id: string,
  keys: string | null,
): ShortcutOverrides {
  const next = { ...overrides }
  const command = commands.find((candidate) => candidate.id === id)
  const original = command && command.id in overrides ? command.defaultKeys : command?.keys
  if (keys === (original ?? null)) delete next[id]
  else next[id] = keys
  if (keys) for (const other of shortcutConflicts(commands, id, keys)) next[other.id] = null
  return next
}

/** Drops the override for `id`, so the command has its default shortcut again. */
export function resetShortcut(overrides: ShortcutOverrides, id: string): ShortcutOverrides {
  const next = { ...overrides }
  delete next[id]
  return next
}

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>

const NAMED: Record<string, string> = {
  ArrowRight: 'right',
  ArrowLeft: 'left',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Tab: 'tab',
  Enter: 'enter',
}
/** Symbols by physical key, so ⇧ and keyboard layouts don't change what was pressed; `matches` reads them back. */
export const SYMBOL_CODES: Record<string, string> = {
  Backquote: '`',
  BracketLeft: '[',
  BracketRight: ']',
  Period: '.',
  Backslash: '\\',
  Comma: ',',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Minus: '-',
  Equal: '=',
}

/**
 * The binding a key press makes, written the way commands are ("mod+shift+p"), or null while only modifiers are held
 * or the press has no ⌘, Ctrl or ⌥: a bare letter would fire while the person types. Function keys may stand alone.
 */
export function keysFromPress(press: KeyPress, mac: boolean): string | null {
  if (['Meta', 'Control', 'Alt', 'Shift', 'CapsLock', 'Dead', 'Process', 'Unidentified'].includes(press.key))
    return null
  const functionKey = /^F\d{1,2}$/.test(press.key)
  const mod = mac ? press.metaKey : press.ctrlKey
  const ctrl = mac && press.ctrlKey
  if (!mod && !ctrl && !press.altKey && !functionKey) return null
  const key =
    NAMED[press.key] ??
    SYMBOL_CODES[press.code] ??
    (/^Digit\d$/.test(press.code)
      ? press.code.slice(5)
      : /^Key[A-Z]$/.test(press.code)
        ? press.code.slice(3).toLowerCase()
        : press.key.toLowerCase())
  if (!key || key === '+' || /\s/.test(key)) return null
  return [mod && 'mod', ctrl && 'ctrl', press.altKey && 'alt', press.shiftKey && 'shift', key].filter(Boolean).join('+')
}

/** The device's shortcut overrides, live across windows, and a setter that stores them. */
export function useShortcutOverrides(): [ShortcutOverrides, (next: ShortcutOverrides) => void] {
  const raw = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((key) => key === SHORTCUT_OVERRIDES_KEY && listener()),
    () => deviceStorage.getItem(SHORTCUT_OVERRIDES_KEY),
    () => null,
  )
  const overrides = parsedOverrides(raw)
  const set = useCallback((next: ShortcutOverrides) => {
    if (Object.keys(next).length) deviceStorage.setItem(SHORTCUT_OVERRIDES_KEY, JSON.stringify(next))
    else deviceStorage.removeItem(SHORTCUT_OVERRIDES_KEY)
  }, [])
  return [overrides, set]
}

let lastRaw: string | null = null
let lastParsed: ShortcutOverrides = {}
/** One parsed object per stored string, so commands are only rebuilt when the overrides really change. */
function parsedOverrides(raw: string | null): ShortcutOverrides {
  if (raw !== lastRaw) {
    lastRaw = raw
    lastParsed = parseShortcutOverrides(raw)
  }
  return lastParsed
}
