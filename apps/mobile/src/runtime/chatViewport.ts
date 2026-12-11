import { REVEAL_PAD_PX, revealShift } from '@ramu/shared/chat/disclosureReveal'

/** Native prompts and Control Center report inactive without suspending the app. */
export function appForeground(previous: boolean, next: string): boolean {
  return next === 'inactive' ? previous : next === 'active'
}

/** Rows that, newest in a running turn, say on a line of their own what the agent is doing. */
const WORK_ROWS = new Set(['thinking', 'tool', 'tools'])

/**
 * What the end of the chat shows under its rows: the turn's status line, or its slot left quiet while the newest row of
 * a running turn already says what the agent is doing. The slot itself never comes and goes: it did each time the agent
 * turned from a step to a reply and back, and with the end held in view the whole transcript moved by its height.
 */
export function endLine(running: boolean, lastKind: string | undefined): 'status' | 'quiet' {
  return running && lastKind !== undefined && WORK_ROWS.has(lastKind) ? 'quiet' : 'status'
}

/** How far above the end a reader who stopped scrolling counts as reading there rather than following the end. */
const READING_GAP = 80

/**
 * Whether the transcript holds the row the reader stopped on (`gap` above the end) in place. Near the end the list
 * follows new output instead; holding there would keep a reply that streams on from coming into view.
 */
export const holdsReadingRow = (gap: number) => gap > READING_GAP

/** The height of the row a disclosure's panel opens under: the pressed row is that far above the panel's top. */
const OPENED_UNDER = 32

/**
 * How far the transcript scrolls to show what a pressed row opened, by the rule the desktop uses (`revealShift`).
 * `panel` and `list` are where the opened part and the list are on the screen; `covered` is how much of the list's end
 * the message box and the keyboard cover. Zero when it all shows already. Negative, back up, when the list kept its
 * end in view as a part taller than the view opened and took the pressed row above the top: that row comes back.
 */
export function openedShift(
  panel: { top: number; height: number },
  list: { top: number; height: number },
  covered: number,
): number {
  if (!panel.height || !list.height) return 0
  const top = panel.top - list.top
  const header = top - OPENED_UNDER
  const view = list.height - covered
  if (header < REVEAL_PAD_PX && panel.height + OPENED_UNDER + 2 * REVEAL_PAD_PX > view) return header - REVEAL_PAD_PX
  return revealShift(header, top + panel.height, view)
}
