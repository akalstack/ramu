/** What the chat's text selection looks like at one moment, read from the page. */
export interface SelectionState {
  /** The selected text, untrimmed. Empty when the selection is collapsed or cleared. */
  text: string
  /** The selection sits inside the chat's scroller. */
  inChat: boolean
  /** The message the selection starts in, if it starts in one. */
  message: 'assistant' | 'user' | null
  /** Where the selection is drawn, and the scroller's visible frame, in viewport pixels. */
  rect: { top: number; bottom: number; left: number; width: number }
  frame: { top: number; bottom: number; left: number; right: number }
}

export interface SelectionPick {
  text: string
  from: 'assistant' | 'user'
  top: number
  left: number
}

const HEIGHT = 40
const HALF_WIDTH = 110

/**
 * Where the Quote actions go for a selection, or null when there are none to show. They stay for as long as non-empty
 * text stays selected in a message, so a scroll, a resize or a streamed update only moves them: they hide only when the
 * selection is cleared, collapses or leaves the chat's messages.
 */
export function selectionPlace(state: SelectionState): SelectionPick | null {
  const text = state.text.trim()
  if (!text || !state.inChat || !state.message) return null
  const { rect, frame } = state
  // Above the selection, or below it when there is no room under the header; kept inside the chat when the selection
  // runs past its edge, so the actions never cover the header or the message box.
  const wanted = rect.top - HEIGHT < frame.top ? rect.bottom + 8 : rect.top - HEIGHT
  const top = Math.min(Math.max(wanted, frame.top + 4), frame.bottom - HEIGHT)
  const left = Math.min(Math.max(rect.left + rect.width / 2, frame.left + HALF_WIDTH), frame.right - HALF_WIDTH)
  return { text: text.slice(0, 20_000), from: state.message, top, left }
}
