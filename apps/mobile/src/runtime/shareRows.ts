// Rebuilding a transcript makes new objects for every row, which defeats memoised rows: each rebuild re-rendered every
// visible row, markdown and all. Reusing the previous object for a row that did not change keeps that work to the rows
// that did. No React Native imports, so Node tests cover it.

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let index = 0; index < a.length; index++) if (!same(a[index], b[index])) return false
    return true
  }
  if (Array.isArray(b)) return false
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  for (const key of keys) if (!(key in right) || !same(left[key], right[key])) return false
  return true
}

/**
 * `next` with every row that equals the previous row of the same id replaced by that previous object; the previous
 * array itself when nothing changed at all.
 */
export function shareRows<T extends { id: string }>(previous: readonly T[] | undefined, next: T[]): T[] {
  if (!previous?.length) return next
  // A transcript rebuilt from its last turns keeps every earlier row object: only the rows after those are compared.
  let aligned = 0
  while (aligned < next.length && aligned < previous.length && previous[aligned] === next[aligned]) aligned++
  if (aligned === next.length && aligned === previous.length) return previous as T[]
  let byId: Map<string, T> | undefined
  const find = (id: string) => (byId ??= new Map(previous.map((row) => [row.id, row]))).get(id)
  let changed = previous.length !== next.length
  const shared = next.map((row, index) => {
    if (index < aligned) return row
    const old = find(row.id)
    const kept = old && (old === row || same(old, row)) ? old : row
    if (kept !== previous[index]) changed = true
    return kept
  })
  return changed ? shared : (previous as T[])
}

/**
 * `rows` with one host's replaced by `next`, or `rows` itself when that host's are the same ones in the same order. A
 * host's rows go last when they change; unchanged, they stay where they are, so two hosts read in turn change nothing.
 */
export function shareHostRows<T extends { id: string; computerId: string }>(rows: T[], host: string, next: T[]): T[] {
  const held = rows.filter((row) => row.computerId === host)
  const shared = shareRows(held, next)
  return shared === held || (!held.length && !next.length)
    ? rows
    : [...rows.filter((row) => row.computerId !== host), ...shared]
}

/** `next` with every field that equals the one `previous` holds kept as that object. Rows are shared by `shareRows`. */
export function shareFields<T extends object>(previous: T | undefined, next: T): T {
  if (!previous || previous === next) return next
  const shared = { ...next }
  for (const key of Object.keys(next) as (keyof T)[])
    if (key !== 'items' && same(previous[key], next[key])) shared[key] = previous[key]
  return shared
}

/** Whether a row drawn for `a` would look the same for `b`: the same values, read at another time. */
export function sameThread(a: object, b: object): boolean {
  if (a === b) return true
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)]))
    if (key !== 'snapshotAt' && key !== 'readMark' && !Object.is(left[key], right[key])) return false
  return true
}
