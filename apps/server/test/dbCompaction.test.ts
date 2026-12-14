import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { FreePageReturner, convertAtStop, returnsPagesInSteps } from '../src/dbCompaction'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A profile in WAL mode holding `mb` megabytes of rows, then with all of them deleted. */
function withFreeSpace(mb: number, incremental: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-compact-'))
  dirs.push(dir)
  const path = join(dir, 'ramu.db')
  const db = new DatabaseSync(path)
  if (incremental) db.exec('PRAGMA auto_vacuum = INCREMENTAL')
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE blobs (data TEXT)')
  const insert = db.prepare('INSERT INTO blobs VALUES (?)')
  const row = 'x'.repeat(1024 * 1024)
  db.exec('BEGIN')
  for (let i = 0; i < mb; i++) insert.run(row)
  db.exec('COMMIT; DELETE FROM blobs; PRAGMA wal_checkpoint(TRUNCATE)')
  return { db, path }
}
const freePages = (db: DatabaseSync) =>
  (db.prepare('PRAGMA freelist_count').get() as { freelist_count: number }).freelist_count

it('converts an older profile with space to give back once, at a stop', () => {
  const { db, path } = withFreeSpace(40, false)
  const before = statSync(path).size
  expect(convertAtStop(db)).toBe(true)
  expect(returnsPagesInSteps(db)).toBe(true)
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  expect(statSync(path).size).toBeLessThan(before / 10)
  // Already converted: a later stop has nothing to do.
  expect(convertAtStop(db)).toBe(false)
  db.close()
})

it('leaves an older profile with little free space as it is', () => {
  const { db } = withFreeSpace(4, false)
  expect(convertAtStop(db)).toBe(false)
  expect(returnsPagesInSteps(db)).toBe(false)
  db.close()
})

it('returns free pages in short rounds, only while idle', () => {
  const { db, path } = withFreeSpace(8, true)
  let idle = false
  const returner = new FreePageReturner(db, () => idle)
  const free = freePages(db)
  expect(free).toBeGreaterThan(1000)
  expect(returner.round()).toBeNull()
  expect(freePages(db)).toBe(free)
  idle = true
  let left = returner.round()
  while (left) left = returner.round()
  expect(freePages(db)).toBe(0)
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  expect(statSync(path).size).toBeLessThan(1024 * 1024)
  returner.stop()
  expect(returner.round()).toBeNull()
  db.close()
})
