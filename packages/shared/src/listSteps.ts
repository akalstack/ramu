/**
 * The order previous and next go through while an item of a list is open. It is taken when the item is opened and kept
 * steady from there, so an item that changes state, and so its place in the list, is neither seen twice nor skipped.
 */
export interface ListSteps {
  /** What the list was narrowed to; another view starts over. */
  view: string
  /** Which part of the list it goes through: the open items or the finished ones. */
  part: 'open' | 'done'
  keys: readonly string[]
}

export interface ListNow {
  view: string
  /** The open item. */
  current: string
  /** Whether the open item is finished, for one the list does not hold yet. */
  currentDone: boolean
  open: readonly string[]
  /** The finished ones read so far, in their order. */
  done: readonly string[]
}

/** The steps for the list as it is now: `held` with what left it taken out and what came put at the end. */
export function listSteps(held: ListSteps | null, now: ListNow): ListSteps {
  if (held?.view === now.view && held.keys.includes(now.current)) {
    const listed = new Set(now[held.part])
    const had = new Set(held.keys)
    // The open item keeps its place even once it has left this part, until the person steps away from it.
    const keys = [
      ...held.keys.filter((key) => listed.has(key) || key === now.current),
      ...now[held.part].filter((key) => !had.has(key)),
    ]
    return keys.length === held.keys.length && keys.every((key, at) => key === held.keys[at]) ? held : { ...held, keys }
  }
  const part = now.open.includes(now.current)
    ? 'open'
    : now.done.includes(now.current) || now.currentDone
      ? 'done'
      : 'open'
  const keys = now[part]
  return held?.view === now.view &&
    held.part === part &&
    held.keys.length === keys.length &&
    keys.every((key, at) => key === held.keys[at])
    ? held
    : { view: now.view, part, keys }
}
