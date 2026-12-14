import { withViewedMarks } from '@ramu/shared/review/viewed'
import type { Db } from '../db'

/** Reviews whose ticks are kept; past this the ones ticked longest ago go. */
const KEPT_LISTS = 500
const MARKS_PER_LIST = 5000
const PREFIX = 'viewed:'

export function readViewedMarks(db: Db, list: string): string[] {
  const row = db.prepare('SELECT value FROM app_state WHERE key=?').get(PREFIX + list) as { value: string } | undefined
  return row ? (JSON.parse(row.value) as { marks: string[] }).marks : []
}

export function saveViewedMarks(db: Db, list: string, changed: string[], viewed: boolean, now = Date.now()): void {
  const marks = withViewedMarks(readViewedMarks(db, list), changed, viewed).slice(-MARKS_PER_LIST)
  if (!marks.length) {
    db.prepare('DELETE FROM app_state WHERE key=?').run(PREFIX + list)
    return
  }
  db.prepare('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)').run(
    PREFIX + list,
    JSON.stringify({ at: now, marks }),
  )
  db.prepare(
    `DELETE FROM app_state WHERE key IN (SELECT key FROM app_state WHERE key >= 'viewed:' AND key < 'viewed;'
       ORDER BY json_extract(value, '$.at') DESC LIMIT -1 OFFSET ?)`,
  ).run(KEPT_LISTS)
}
