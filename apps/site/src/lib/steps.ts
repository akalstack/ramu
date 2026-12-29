/** Whether a part shows during a step: `3`, `2-4`, `5-` or several, with commas. */
export const covers = (spec: string, step: number) =>
  spec.split(',').some((part) => {
    const [from, to = from] = part.split('-')
    return step >= Number(from) && step <= (to === '' ? Infinity : Number(to))
  })

/** The state a part has at a step, from the states it takes on: `0:run 3:ask 5:done`. */
export const stateAt = (spec: string, step: number) =>
  spec
    .split(' ')
    .map((part) => part.split(':'))
    .findLast(([from]) => step >= Number(from))?.[1] ?? ''

const HEADER = 72

/**
 * Where a demo is, from its top and height in a window `view` tall: `here` when enough of it is in view to play, `coming`
 * and `leaving` when less is, at the window's end or start. A third of it is enough, or a quarter of a window of one that
 * is taller, since it moves at its top first. With its top out of view, most of it must still be there.
 */
export function placeOf(top: number, height: number, view: number) {
  if (top + height <= 0) return 'above'
  if (top >= view) return 'below'
  const seen = Math.min(view, top + height) - Math.max(HEADER, top)
  if (top < HEADER) return seen >= Math.min(height * 0.6, view * 0.5) ? 'here' : 'leaving'
  return seen >= Math.min(height / 3, view / 4) ? 'here' : 'coming'
}
