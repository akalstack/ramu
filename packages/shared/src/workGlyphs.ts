/**
 * The mark of a project in both apps: a small board, as a project plans and tracks several threads. It is the icon
 * set's SquareKanban with two columns instead of three, since three run together at the 12 to 14px a list row draws.
 */
export const PROJECT_GLYPH = {
  frame: { x: '3', y: '3', width: '18', height: '18', rx: '2' },
  columns: ['M9 7.5v8', 'M15 7.5v4'],
} as const

/** A new thread: the icon set has no MessagesSquare with a plus, so this is its MessagesSquare with one in the free corner. */
export const NEW_THREAD_GLYPH = [
  'M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z',
  'M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1',
  'M21 2v4',
  'M19 4h4',
] as const
