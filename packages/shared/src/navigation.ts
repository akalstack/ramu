/**
 * The item Next or Previous moves to in a list that changes under the person: from the item on screen, or, once that
 * item left the list (it was dealt with), from the place it had, so Next is the one that moved up into it.
 */
export function adjacentItem(
  ids: readonly string[],
  current: string | null,
  delta: 1 | -1,
  lastIndex: number | null = null,
  options?: { wrap?: boolean },
): string | null {
  if (!ids.length) return null
  const wrap = options?.wrap ?? false
  const atIndex = (index: number) =>
    wrap ? ((index % ids.length) + ids.length) % ids.length : Math.min(Math.max(index, 0), ids.length - 1)
  const at = current === null ? -1 : ids.indexOf(current)
  if (at >= 0) return ids[atIndex(at + delta)] ?? null
  if (lastIndex === null) return ids[delta === 1 ? 0 : ids.length - 1] ?? null
  const next = delta === 1 ? lastIndex : lastIndex - 1
  return ids[atIndex(next)] ?? null
}
