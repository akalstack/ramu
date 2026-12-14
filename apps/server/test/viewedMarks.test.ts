import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { openDb } from '../src/db'
import { readViewedMarks, saveViewedMarks } from '../src/review/viewedMarks'

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

it('keeps a review’s ticks and drops the ones ticked longest ago', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-viewed-'))
  dirs.push(dir)
  const db = openDb(join(dir, 'ramu.db'))
  saveViewedMarks(db, 'r0', ['a\n1'], true, 0)
  saveViewedMarks(db, 'r0', ['b\n1'], true, 0)
  saveViewedMarks(db, 'r0', ['a\n2'], false, 0)
  expect(readViewedMarks(db, 'r0')).toEqual(['b\n1'])
  for (let index = 1; index <= 500; index++) saveViewedMarks(db, `r${index}`, ['a\n1'], true, index)
  expect(readViewedMarks(db, 'r0')).toEqual([])
  expect(readViewedMarks(db, 'r500')).toEqual(['a\n1'])
  db.close()
})
