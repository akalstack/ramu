// Text selected in the phone's terminal, as the terminal page reports it: what is selected and where its ends are on
// screen, for the handles and the menu the phone draws over it, or where a hold on nothing asks for that menu.
import type { TerminalLinkKind } from '@ramu/shared/workspace/terminalLinks'
import { terminalLinkMessage } from './terminalLinkMessage'

export interface TerminalSelectionPoint {
  x: number
  y: number
}

export interface TerminalSelectionState {
  text: string
  /** The top-left of the first selected character; null while scrolled out of view. */
  start: TerminalSelectionPoint | null
  /** The top-right of the last selected character; null while scrolled out of view. */
  end: TerminalSelectionPoint | null
  lineHeight: number
  /** An end is following a finger now: the menu waits, and `text` is only the first words. */
  dragging: boolean
  /** Whether the selection sits in a command whose whole block can be selected. */
  block: boolean
  /** Whether any of it is on screen now. */
  visible: boolean
  /** The web address or path a hold picked, while just that is selected. */
  link: { kind: TerminalLinkKind; text: string } | null
}

/** A hold on an empty place or the prompt: the menu stands at the finger. */
export interface TerminalHoldMenu extends TerminalSelectionPoint {
  /** Whether a command was run here that can be copied. */
  command: boolean
}

const LIMIT = 200_000
const point = (value: unknown): TerminalSelectionPoint | null => {
  if (!value || typeof value !== 'object') return null
  const { x, y } = value as Record<string, unknown>
  return typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y) ? { x, y } : null
}

/**
 * A selection report from the terminal page: the selection, or null once it is let go. Anything malformed is
 * undefined, so the phone keeps what it shows.
 */
export function terminalSelectionMessage(value: unknown): TerminalSelectionState | null | undefined {
  if (!value || typeof value !== 'object') return undefined
  const message = value as Record<string, unknown>
  if (message.kind !== 'selection') return undefined
  if (message.active !== true) return null
  const lineHeight = message.lineHeight
  if (typeof message.text !== 'string' || message.text.length > LIMIT) return undefined
  if (typeof lineHeight !== 'number' || !(lineHeight > 0) || lineHeight > 200) return undefined
  // A selection of only blank cells has nothing to copy.
  if (!message.text.trim() && message.dragging !== true) return null
  return {
    text: message.text,
    start: point(message.start),
    end: point(message.end),
    lineHeight,
    dragging: message.dragging === true,
    block: message.block === true,
    visible: message.visible !== false,
    link: linkOf(message.link),
  }
}

function linkOf(value: unknown): TerminalSelectionState['link'] {
  if (!value || typeof value !== 'object') return null
  const { kind, text } = value as Record<string, unknown>
  return terminalLinkMessage({ kind: 'link', link: kind, text })
}

/** Where a hold asks for the menu, null once it closes, and undefined for any other message. */
export function terminalHoldMessage(value: unknown): TerminalHoldMenu | null | undefined {
  if (!value || typeof value !== 'object') return undefined
  const message = value as Record<string, unknown>
  if (message.kind !== 'hold-menu') return undefined
  if (message.active !== true) return null
  const at = point(message)
  return at ? { ...at, command: message.command === true } : undefined
}
