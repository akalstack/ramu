import { useLayoutEffect, useRef, useState } from 'react'

/** The same object while its fields are, so a memoized component given it is not drawn again for nothing. */
export function sameFields<T extends object>(previous: T, next: T): T {
  const keys = Object.keys(next) as (keyof T)[]
  return keys.length === Object.keys(previous).length &&
    keys.every((key) => Object.hasOwn(previous, key) && Object.is(previous[key], next[key]))
    ? previous
    : next
}

/** `sameFields` across a component's renders. */
export function useSameFields<T extends object>(value: T): T {
  const held = useRef(value)
  held.current = sameFields(held.current, value)
  return held.current
}

/**
 * One function for good that runs what was passed last, for handlers: it is current once the render that passed it is
 * on screen. Not for anything called while drawing.
 */
export function useHandler<Args extends unknown[], Result>(
  handler: (...args: Args) => Result,
): (...args: Args) => Result {
  const latest = useRef(handler)
  useLayoutEffect(() => {
    latest.current = handler
  })
  const [steady] = useState(
    () =>
      (...args: Args) =>
        latest.current(...args),
  )
  return steady
}
