// Paging a Git host's pull request list past its first page. Each repository's list carries a cursor: the updatedAt of
// the oldest row delivered, the numbers delivered at exactly that time, and the host's own continuation (a GraphQL
// cursor, a page number, a next link or an offset). Pages then never repeat or skip a row when rows share a timestamp,
// and a page of only rows already delivered still moves the cursor on.

export type ListState = 'open' | 'closed'

export interface ListCursor {
  state: ListState
  /** When the oldest row delivered was last updated (ms); the next page starts there. */
  before: number
  /** Rows already delivered that were updated exactly at `before`: their numbers, or keys where numbers repeat. */
  seen: (number | string)[]
  /** Rows delivered so far, the first page included. */
  delivered: number
  /**
   * The host's continuation of the query that started at `before`; null starts a new query there. Opaque to everything
   * but the adapter that wrote it.
   */
  token: string | null
}

/** Where each of a repository's lists continues; a state with no cursor has been read to its end. */
export type ListMore = Partial<Record<ListState, ListCursor>>

/** How a host orders and continues a list. */
export type ListOrder =
  /** Newest change first, and a query can start at a time: the cursor moves on by time and dedupes at the boundary. */
  | 'updated'
  /** The host's own order (such as newest created first) with its own continuation only. */
  | 'native'

/** Rows a host page gave, and its continuation of the same query; null when that query has nothing after them. */
export interface HostPage<Row> {
  rows: readonly Row[]
  next: string | null
}

/** Pull requests a page reads at most, the first page included. */
export const LIST_PAGE = 50
/** How far into one list Load more reads, so a refresh re-reading the pages reached stays bounded. */
export const LIST_DEPTH = 1_000

const START = Number.MAX_SAFE_INTEGER

/** The cursor before anything of `state` was delivered. */
export const startCursor = (state: ListState): ListCursor => ({
  state,
  before: START,
  seen: [],
  delivered: 0,
  token: null,
})

/**
 * The rows of `page` not delivered before, and the cursor after them; null when the list has ended or reached
 * `LIST_DEPTH`. In `updated` order a row changed since the boundary was read is left for the next refresh, which lists
 * it on top; once the boundary moves the next query starts afresh at it, so rows that moved up cannot push others past
 * an offset. When every row sat at the boundary (more rows share one timestamp than a page holds), the host's own
 * continuation carries on instead, so the cursor still advances. A list whose refresh never re-reads the pages reached
 * passes a `depth` of its own.
 */
export function advanceCursor<Row extends { number: number; updatedAt: number; key?: string }>(
  cursor: ListCursor,
  page: HostPage<Row>,
  order: ListOrder,
  depth = LIST_DEPTH,
): { rows: Row[]; cursor: ListCursor | null } {
  const id = (row: Row) => row.key ?? row.number
  const taken = new Set<number | string>()
  const fresh = (row: Row) => !taken.has(id(row)) && !!taken.add(id(row))
  if (order === 'native') {
    const rows = page.rows.filter(fresh)
    const delivered = cursor.delivered + rows.length
    const before = Math.min(cursor.before, ...rows.map((row) => row.updatedAt))
    return {
      rows,
      cursor:
        page.next === null || delivered >= depth
          ? null
          : { ...cursor, before, seen: [], delivered, token: page.next },
    }
  }
  const seen = new Set(cursor.seen)
  const rows = page.rows.filter(
    (row) => (row.updatedAt < cursor.before || (row.updatedAt === cursor.before && !seen.has(id(row)))) && fresh(row),
  )
  const delivered = cursor.delivered + rows.length
  const oldest = Math.min(cursor.before, ...rows.map((row) => row.updatedAt))
  if (page.next === null || delivered >= depth) return { rows, cursor: null }
  if (oldest < cursor.before) {
    const atBoundary = rows.filter((row) => row.updatedAt === oldest).map(id)
    return { rows, cursor: { state: cursor.state, before: oldest, seen: atBoundary, delivered, token: null } }
  }
  return {
    rows,
    cursor: { ...cursor, seen: [...seen, ...rows.map(id)], delivered, token: page.next },
  }
}

/** The cursor after a first page that read `rows`, or null when they were all of `state`. */
export const firstCursor = <Row extends { number: number; updatedAt: number; key?: string }>(
  state: ListState,
  page: HostPage<Row>,
  order: ListOrder,
): ListCursor | null => advanceCursor(startCursor(state), page, order).cursor

/** A time for a host query that includes every row updated at `before`, whatever finer precision the host keeps. */
export const boundaryIso = (before: number) => new Date(before + 1).toISOString()
