import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { keepStatements } from '../src/preparedStatements'

let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT)')
  keepStatements(db)
})
afterEach(() => db.close())

it('reuses a statement and answers each call with its own values', () => {
  const add = 'INSERT INTO notes (text) VALUES (?)'
  db.prepare(add).run('one')
  db.prepare(add).run('two')
  const read = 'SELECT text FROM notes WHERE id=?'
  expect(db.prepare(read)).toBe(db.prepare(read))
  expect([1, 2, 3].map((id) => db.prepare(read).get(id))).toMatchObject([{ text: 'one' }, { text: 'two' }, undefined])
})

it('sees a column added after a statement was kept', () => {
  db.prepare("INSERT INTO notes (text) VALUES ('one')").run()
  const read = 'SELECT * FROM notes'
  expect(Object.keys(db.prepare(read).all()[0]!)).toEqual(['id', 'text'])
  db.exec('ALTER TABLE notes ADD COLUMN pinned INTEGER DEFAULT 1')
  expect(db.prepare(read).all()).toMatchObject([{ id: 1, text: 'one', pinned: 1 }])
})

it('works on after more different statements than it keeps', () => {
  db.prepare("INSERT INTO notes (text) VALUES ('one')").run()
  for (let n = 0; n < 1200; n += 1)
    expect(db.prepare(`SELECT ${n} AS n, text FROM notes`).get()).toMatchObject({ n, text: 'one' })
})
