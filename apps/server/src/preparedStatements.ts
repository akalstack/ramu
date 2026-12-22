import type { DatabaseSync, StatementSync } from 'node:sqlite'

/** Past this the oldest go: lists of a varying length write a new statement for each length. */
const MAX_KEPT = 500
const REUSABLE = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\b/i

/**
 * Keeps each statement compiled between calls. The same few hundred statements run thousands of times a minute with
 * many threads, and compiling them took longer than running them. Every read here finishes before other code runs, so
 * two callers never share a statement half read.
 */
export function keepStatements(db: DatabaseSync): void {
  const kept = new Map<string, StatementSync>()
  const prepare = db.prepare.bind(db) as (sql: string, ...rest: unknown[]) => StatementSync
  db.prepare = ((sql: string, ...rest: unknown[]) => {
    const known = rest.length ? undefined : kept.get(sql)
    if (known) return known
    const statement = prepare(sql, ...rest)
    if (rest.length || !REUSABLE.test(sql)) return statement
    if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!)
    kept.set(sql, statement)
    return statement
  }) as DatabaseSync['prepare']
}
