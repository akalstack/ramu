// The menu a hold opens in the phone's terminal: which actions it has, how many fit its bar, and where it stands. No React
// Native in here, so it is unit tested.
import type { TerminalHoldMenu, TerminalSelectionState } from './terminalSelection'

export type TerminalMenuAction =
  | 'open-link'
  | 'copy-link'
  | 'copy'
  | 'paste'
  | 'select-command'
  | 'select-all'
  | 'copy-command'
  | 'copy-screen'
  | 'add-screen'

/** `off` is a shell that ended or a host that is away: shown, but greyed. `none` is a phone that may only look. */
export type TerminalPaste = 'on' | 'off' | 'none'

/** At most this many entries stand in the bar, ⋯ among them. */
export const MENU_ENTRIES = 4
/** Every entry is at least a finger high and wide. */
export const MENU_ROW = 44
export const MENU_MARGIN = 8
const MENU_GAP = 8
/** Room a finger takes above and below the point it touched. */
const FINGER = 22

/** What each action is called, an English catalog key; a path opens and copies in its own words. */
export function menuLabel(action: TerminalMenuAction, path: boolean): string {
  switch (action) {
    case 'open-link':
      return path ? 'Open file' : 'Open link'
    case 'copy-link':
      return path ? 'Copy path' : 'Copy link'
    case 'copy':
      return 'Copy'
    case 'paste':
      return 'Paste'
    case 'select-command':
      return 'Select command'
    case 'select-all':
      return 'Select all'
    case 'copy-command':
      return 'Copy last command'
    case 'copy-screen':
      return 'Copy screen'
    case 'add-screen':
      return 'Add screen to message'
  }
}

/** Everything the menu offers for what was held, the most useful first. */
export function menuActions(
  held: { selection: TerminalSelectionState } | { menu: TerminalHoldMenu },
  can: { paste: TerminalPaste; addScreen: boolean },
): TerminalMenuAction[] {
  const paste: TerminalMenuAction[] = can.paste === 'none' ? [] : ['paste']
  const rest: TerminalMenuAction[] = [...(can.addScreen ? (['add-screen'] as const) : []), 'copy-screen']
  if ('menu' in held)
    return [...paste, 'select-all', ...(held.menu.command ? (['copy-command'] as const) : []), ...rest]
  const { link, block } = held.selection
  const command: TerminalMenuAction[] = block ? ['select-command'] : []
  return link
    ? ['open-link', 'copy-link', ...paste, ...command, 'select-all', ...rest]
    : ['copy', ...paste, ...command, 'select-all', ...rest]
}

/** How wide an entry is for its words; a little generous, so no language is cut. */
export const entryWidth = (label: string, size: number) =>
  Math.max(MENU_ROW, Math.ceil(label.length * size * 0.54) + 26)

/** The entries that stand in the bar: all of them where they fit, or as many of the first three with the rest behind ⋯. */
export function menuBar<T extends { width: number }>(entries: readonly T[], room: number): { bar: T[]; more: T[] } {
  if (entries.length <= MENU_ENTRIES && entries.reduce((sum, { width }) => sum + width, 0) <= room)
    return { bar: [...entries], more: [] }
  const bar: T[] = []
  let left = room - MENU_ROW
  for (const entry of entries.slice(0, MENU_ENTRIES - 1)) {
    if (entry.width > left) break
    left -= entry.width
    bar.push(entry)
  }
  return { bar, more: entries.slice(bar.length) }
}

/** What the menu stands beside: the selection with its knobs, or the finger. */
export function menuAnchor(
  held: { selection: TerminalSelectionState } | { menu: TerminalHoldMenu },
  area: { width: number; height: number },
  knob: number,
): { x: number; top: number; bottom: number } {
  if ('menu' in held) return { x: held.menu.x, top: held.menu.y - FINGER, bottom: held.menu.y + FINGER }
  const { start, end, lineHeight } = held.selection
  // An end scrolled out of view leaves the selection reaching that edge of the screen.
  return {
    x: ((start?.x ?? 0) + (end?.x ?? area.width)) / 2,
    top: start ? start.y - knob : 0,
    bottom: end ? end.y + lineHeight + knob : area.height,
  }
}

/**
 * Where the menu's top left corner goes: above what it belongs to, or under it without room there, and always whole
 * inside the terminal, which ends where the keyboard begins.
 */
export function menuPlace(
  anchor: { x: number; top: number; bottom: number },
  menu: { width: number; height: number },
  area: { width: number; height: number },
): { left: number; top: number } {
  const within = (value: number, size: number, room: number) =>
    Math.max(0, Math.min(Math.max(MENU_MARGIN, value), room - MENU_MARGIN - size))
  const above = anchor.top - MENU_GAP - menu.height
  const top = above >= MENU_MARGIN ? above : anchor.bottom + MENU_GAP
  return {
    left: within(anchor.x - menu.width / 2, menu.width, area.width),
    top: within(top, menu.height, area.height),
  }
}

export type TerminalLatch = 'ctrl' | 'alt' | null

/**
 * What pasting this text does: nothing without any, a question first for more than one line, and otherwise it is
 * written, as the latched key would have it.
 */
export function pasteStep(
  text: string,
  latch: TerminalLatch,
): { kind: 'empty' } | { kind: 'ask' | 'write'; text: string } {
  if (!text) return { kind: 'empty' }
  const data =
    latch === 'ctrl' && text.length === 1
      ? String.fromCharCode(text.toUpperCase().charCodeAt(0) & 31)
      : latch === 'alt'
        ? `\x1b${text}`
        : text
  return { kind: /[\r\n]/.test(data) ? 'ask' : 'write', text: data }
}
