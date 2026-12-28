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

interface Place {
  /** Where on the page the demo starts. */
  onPage: number
  /** How far the page scrolls while the demo stays in place, and how far below the window's top it then is. */
  hold: number
  pin: number
  /** How far the page has scrolled, and how tall the window is. */
  scrolled: number
  view: number
}

/** The step scrolling has brought a held demo to: it goes through all of them while it stays in place. */
export function stepAt({ onPage, hold, pin, scrolled, view }: Place, count: number) {
  const from = Math.max(0, onPage - pin - view * 0.15)
  // The last step has a stretch of its own before the page moves on.
  const until = onPage - pin + hold * 0.8
  const share = (scrolled - from) / (until - from)
  return Math.min(count - 1, Math.max(0, Math.floor(share * count)))
}

const HEADER = 72

/** Where a held demo stays: in the middle of the window below the header, or with its end in view when it is taller. */
export function pinAt(height: number, view: number) {
  const free = view - height
  return free > HEADER + 16 ? (HEADER + free) / 2 : free - 8
}

/** Whether enough of a demo is in view to play: over half of it, or half a window of one that is taller. */
export function arrived(top: number, height: number, view: number) {
  const seen = Math.min(view, top + height) - Math.max(HEADER, top)
  return seen >= Math.min(height * 0.6, view * 0.5)
}
