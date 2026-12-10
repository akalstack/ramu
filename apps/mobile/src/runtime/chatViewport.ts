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
