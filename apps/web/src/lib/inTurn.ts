/** How many run before the window gets to answer the person again. */
const PER_TASK = 6

const waiting = new Set<() => void>()
let next: ReturnType<typeof setTimeout> | undefined

function turn() {
  next = undefined
  let left = PER_TASK
  for (const run of waiting) {
    waiting.delete(run)
    run()
    if (--left === 0) break
  }
  if (waiting.size) next = setTimeout(turn)
}

/**
 * Runs `run` soon, a few at a time with whoever else asked, for many parts of a page that each take a while to draw and
 * would hold the window up together. Returns a way to leave the line.
 */
export function inTurn(run: () => void): () => void {
  // Its own function, so the same one asked for twice runs twice.
  const mine = () => run()
  waiting.add(mine)
  next ??= setTimeout(turn)
  return () => void waiting.delete(mine)
}
