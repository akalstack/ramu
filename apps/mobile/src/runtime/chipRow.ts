// Which of a thread's chips show above the phone's message box, and in what order. No React Native in here, so it is
// unit tested.

/** Chips the row shows at most, "N more" included, so it fits a phone without scrolling. */
export const MAX_CHIPS = 4

/** What a chip stands for, in the row's order: what stops the thread, its goal and agents, its tools, then the queue. */
const PLACES = [
  'connection',
  'input',
  'recording',
  'provider',
  'continue',
  'goal',
  'helpers',
  'browser',
  'screen',
  'running',
  'terminal',
  'aside',
  'queue',
] as const

export type ChipPlace = (typeof PLACES)[number]

/**
 * The chips in the row and those behind "N more". One that needs the person comes first and always shows; the rest keep
 * their places, whatever their count or live mark says, so the row holds still while a turn runs.
 */
export function chipRow<T extends { place: ChipPlace; needsYou?: boolean }>(
  chips: readonly T[],
): { shown: T[]; folded: T[] } {
  const ordered = [...chips].sort(
    (a, b) => Number(!!b.needsYou) - Number(!!a.needsYou) || PLACES.indexOf(a.place) - PLACES.indexOf(b.place),
  )
  if (ordered.length <= MAX_CHIPS) return { shown: ordered, folded: [] }
  const room = Math.max(MAX_CHIPS - 1, ordered.filter((chip) => chip.needsYou).length)
  return { shown: ordered.slice(0, room), folded: ordered.slice(room) }
}
