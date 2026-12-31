import type { DatabaseSync, StatementSync } from 'node:sqlite'

/** Past this the oldest go: lists of a varying length write a new statement for each length. */
const MAX_KEPT = 500
const REUSABLE = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\b/i

type SlowStatement = (what: string, ms: number) => void
let slowStatement: SlowStatement | undefined
/** A statement at least this long is told: shorter ones only add up to a pause. */
const SLOW_MS = 50

/** Where slow statements are told, by the table they start from. The connection opens before anyone can listen. */
export function onSlowStatement(tell: SlowStatement): void {
  slowStatement = tell
}

/**
 * The function that ran a statement, such as `SessionStore.lastReply`: dozens read the same table, and the table alone
 * does not say which of them was slow. Read from the stack only once a statement was.
 */
function askedBy(): string | null {
  const { stackTraceLimit } = Error
  Error.stackTraceLimit = 12
  const stack = new Error().stack ?? ''
  Error.stackTraceLimit = stackTraceLimit
  const names = stack
    .split('\n')
    .flatMap((line) => /^\s+at (?:async )?(?:new )?([\w$.<>#]+)(?: \[as \w+\])? \(/.exec(line)?.[1] ?? [])
  return names.find((name) => !OWN_FRAMES.test(name))?.replace(/^(Object|Array|Map|Set)\./, '') ?? null
}
/** Frames between a statement and whoever asked: this file's, and those of what else wraps statements. */
const OWN_FRAMES =
  /^((askedBy|describe)\$?\d*|Statement(Sync)?\..*|Object\.(value|all|get|run)|call|.*<anonymous>|Array\..*)$/

/** Never the statement's values, nor its text beyond the table. */
const describe = (sql: string) => {
  const by = askedBy()
  return `database ${/\b(?:FROM|INTO|UPDATE)\s+([a-z_]+)/i.exec(sql)?.[1] ?? 'statement'}${by ? ` in ${by}` : ''}`
}

function timed(statement: StatementSync, sql: string, slow: SlowStatement): StatementSync {
  for (const name of ['all', 'get', 'run'] as const) {
    const run = statement[name].bind(statement) as (...args: unknown[]) => unknown
    Object.defineProperty(statement, name, {
      configurable: true,
      value: (...args: unknown[]) => {
        const began = performance.now()
        try {
          return run(...args)
        } finally {
          const ms = performance.now() - began
          if (ms >= SLOW_MS) slow(describe(sql), ms)
        }
      },
    })
  }
  return statement
}

/**
 * Keeps each statement compiled between calls. The same few hundred statements run thousands of times a minute with
 * many threads, and compiling them took longer than running them. Every read here finishes before other code runs, so
 * two callers never share a statement half read.
 */
export function keepStatements(db: DatabaseSync, slow: SlowStatement = (what, ms) => slowStatement?.(what, ms)): void {
  const kept = new Map<string, StatementSync>()
  const prepare = db.prepare.bind(db) as (sql: string, ...rest: unknown[]) => StatementSync
  db.prepare = ((sql: string, ...rest: unknown[]) => {
    const known = rest.length ? undefined : kept.get(sql)
    if (known) return known
    const statement = timed(prepare(sql, ...rest), sql, slow)
    if (rest.length || !REUSABLE.test(sql)) return statement
    if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!)
    kept.set(sql, statement)
    return statement
  }) as DatabaseSync['prepare']
}
