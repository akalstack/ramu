import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { openDb } from '../src/db'

const SRC = join(import.meta.dirname, '../src')
const FIELD = String.raw`json_extract\((?:\w+\.)?event, '\$\.(kind|messageId|toolUseId)'\) (?:= |IN )`

/** Every statement in the service's source, with where it is; one built at run time from parts is left out. */
function statements(): { at: string; sql: string }[] {
  return globSync('**/*.ts', { cwd: SRC }).flatMap((file) => {
    const text = readFileSync(join(SRC, file), 'utf8')
    return [...text.matchAll(/`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"/g)].flatMap((match) => {
      const sql = match[0].slice(1, -1).replaceAll('\\\\', '\\')
      return /^\s*SELECT\b/.test(sql) && /\bagent_events\b/.test(sql) && !sql.includes('${')
        ? [{ at: `${file}:${text.slice(0, match.index).split('\n').length}`, sql }]
        : []
    })
  })
}

it('finds a row by its kind, message or tool call in an index, never by reading the whole thread', () => {
  const db = openDb(':memory:')
  const asked = statements().filter(({ sql }) => new RegExp(FIELD).test(sql))
  expect(asked.length).toBeGreaterThan(40)
  const whole = asked.flatMap(({ at, sql }) => {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...[...sql.matchAll(/\?(?!\d)/g)].map(() => 1)) as {
      detail: string
    }[]
    // The primary key held to the thread alone is every one of its rows, each parsed to see its kind.
    const walks = plan.filter(({ detail }) =>
      /USING INDEX sqlite_autoindex_agent_events_1 \(session_id=\?\)/.test(detail),
    )
    return walks.length ? [`${at} ${walks.map((row) => row.detail).join('; ')}`] : []
  })
  expect(whole).toEqual([])
  db.close()
})
