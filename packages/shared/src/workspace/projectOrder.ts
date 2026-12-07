/**
 * A host's project ids with one moved a place up (-1) or down (1); null at the edge, where there is nowhere to go. The
 * host keeps one order for its projects, which every device lists them in.
 */
export function moveProject(ids: readonly string[], id: string, by: -1 | 1): string[] | null {
  const at = ids.indexOf(id)
  const to = at + by
  if (at < 0 || to < 0 || to >= ids.length) return null
  const next = [...ids]
  ;[next[at], next[to]] = [next[to]!, next[at]!]
  return next
}
