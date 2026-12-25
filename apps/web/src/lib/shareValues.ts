/** Whether two values hold the same data: the same primitives, and arrays or plain objects with equal entries. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (a instanceof Map || b instanceof Map || a instanceof Set || b instanceof Set) return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let index = 0; index < a.length; index++) if (!sameValue(a[index], b[index])) return false
    return true
  }
  if (Array.isArray(b)) return false
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  for (const key of keys) if (!Object.hasOwn(right, key) || !sameValue(left[key], right[key])) return false
  return true
}

/** For a query read again on a timer: `previous` when the new read says the same, so nothing drawn from it is redrawn. */
export function shareRead(previous: unknown, next: unknown): unknown {
  return sameValue(previous, next) ? previous : next
}

/** `previous` when `next` holds the same items, so whatever was drawn from it is left alone; otherwise `next`. */
export function shareList<T>(previous: readonly T[] | undefined, next: T[]): T[] {
  return previous && sameValue(previous, next) ? (previous as T[]) : next
}

/**
 * `previous` when `next` holds the same entries, so whatever was drawn from it is left alone; otherwise `next`. Built
 * again from the whole transcript, a lookup is a new object even when nothing in it changed.
 */
export function shareMap<K, V>(previous: ReadonlyMap<K, V> | undefined, next: Map<K, V>): Map<K, V> {
  if (!previous || previous.size !== next.size) return next
  for (const [key, value] of next) {
    if (!previous.has(key) || !sameValue(previous.get(key), value)) return next
  }
  return previous as Map<K, V>
}
