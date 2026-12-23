// Small event rows of one family with nothing drawn between them, read as one row. Worked out when drawing, so
// conversations saved before read the same way, and a run keeps its first item's place while more arrive.

export type EventFamily = 'threads' | 'started' | 'goal'

/** One or more items of a family back to back. `items[0]` names the row, so its count changes in place. */
export interface EventRun<T> {
  kind: 'event-run'
  family: EventFamily
  items: [T, ...T[]]
}

/**
 * The items with each run of one family as one, a run of a single item included. What draws nothing (`hidden`) neither
 * ends a run nor belongs to it: it follows the run it stood in.
 */
export function foldEventRuns<T>(
  items: readonly T[],
  familyOf: (item: T) => EventFamily | null,
  hidden: (item: T) => boolean = () => false,
): (T | EventRun<T>)[] {
  const out: (T | EventRun<T>)[] = []
  // The run still open, and what drew nothing since its last item.
  let run: EventRun<T> | undefined
  let passed: T[] = []
  for (const item of items) {
    if (hidden(item)) {
      if (run) passed.push(item)
      else out.push(item)
      continue
    }
    const family = familyOf(item)
    if (family && run?.family === family) {
      run.items.push(item)
      continue
    }
    out.push(...passed)
    passed = []
    run = family ? { kind: 'event-run', family, items: [item] } : undefined
    out.push(run ?? item)
  }
  return [...out, ...passed]
}
