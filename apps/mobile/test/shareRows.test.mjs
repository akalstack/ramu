import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const module = { exports: {} }
runInNewContext(
  ts.transpileModule(readFileSync(new URL('../src/runtime/shareRows.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { module, exports: module.exports },
)
const { shareHostRows, shareRows } = module.exports

test('a rebuilt transcript keeps the objects of rows that did not change', () => {
  const previous = [
    { id: 'u1', kind: 'user', text: 'Fix it' },
    { id: 't1', kind: 'text', text: 'Looking', tools: [{ name: 'Read', done: true }] },
  ]
  const next = [
    { id: 'u1', kind: 'user', text: 'Fix it' },
    { id: 't1', kind: 'text', text: 'Looking at it', tools: [{ name: 'Read', done: true }] },
    { id: 'u2', kind: 'user', text: 'Thanks' },
  ]
  const shared = shareRows(previous, next)
  assert.equal(shared[0], previous[0])
  assert.equal(shared[1], next[1])
  assert.equal(shared[2], next[2])
})

test('an unchanged rebuild returns the previous array, so nothing downstream recomputes', () => {
  const previous = [{ id: 'a', kind: 'text', text: 'x', nested: { list: [1, 2] } }]
  assert.equal(shareRows(previous, [{ id: 'a', kind: 'text', text: 'x', nested: { list: [1, 2] } }]), previous)
})

test('a change deep inside a row, a removed row or a reorder is never hidden', () => {
  const previous = [
    { id: 'a', nested: { list: [1, 2] } },
    { id: 'b', nested: { list: [] } },
  ]
  assert.notEqual(shareRows(previous, [{ id: 'a', nested: { list: [1, 3] } }, previous[1]])[0], previous[0])
  assert.notEqual(shareRows(previous, [previous[0]]), previous)
  const reordered = shareRows(previous, [{ ...previous[1] }, { ...previous[0] }])
  assert.equal(reordered[0], previous[1])
  assert.notEqual(reordered, previous)
})

const { shareFields, sameThread } = module.exports

test('a thread read again keeps every value that did not change, so its row is not drawn again', () => {
  const held = { id: 'a', snapshotAt: 1, title: 'T', helperSummary: { active: 1 }, items: [{ id: 'x' }] }
  const read = { ...held, snapshotAt: 2, helperSummary: { active: 1 }, items: held.items }
  const next = shareFields(held, read)
  assert.equal(next.helperSummary, held.helperSummary)
  // The newer reading's time is kept: an older reading that arrives late must still lose to it.
  assert.equal(next.snapshotAt, 2)
  assert.ok(sameThread(held, next))
  assert.ok(!sameThread(held, shareFields(held, { ...read, helperSummary: { active: 2 } })))
  assert.ok(!sameThread(held, { ...next, title: 'New' }))
  // A field that went away or appeared counts as a change.
  assert.ok(!sameThread(held, { ...next, pullRequest: { number: 1 } }))
  assert.equal(shareFields(undefined, read), read)
})

test('reading each host again keeps the same list of projects, until one of them changes', () => {
  const project = (computerId, id, repos = ['app']) => ({ id, computerId, repos })
  const rows = [project('a', 'a:1'), project('a', 'a:2'), project('b', 'b:1')]
  // Read one after the other, as two connected hosts are: neither changes the list or moves the other's projects.
  let list = shareHostRows(rows, 'a', [project('a', 'a:1'), project('a', 'a:2')])
  assert.equal(list, rows)
  list = shareHostRows(list, 'b', [project('b', 'b:1')])
  assert.equal(list, rows)
  assert.equal(shareHostRows(rows, 'c', []), rows)

  const ids = (next) => Array.from(next, (row) => row.id)
  const changed = shareHostRows(rows, 'a', [project('a', 'a:1', ['app', 'site']), project('a', 'a:2')])
  assert.deepEqual(ids(changed), ['b:1', 'a:1', 'a:2'])
  assert.deepEqual(changed[1].repos, ['app', 'site'])
  assert.equal(changed[2], rows[1])
  // Moved, removed, all removed and added are all changes.
  assert.deepEqual(ids(shareHostRows(rows, 'a', [project('a', 'a:2'), project('a', 'a:1')])), ['b:1', 'a:2', 'a:1'])
  assert.deepEqual(ids(shareHostRows(rows, 'a', [project('a', 'a:2')])), ['b:1', 'a:2'])
  assert.deepEqual(ids(shareHostRows(rows, 'b', [])), ['a:1', 'a:2'])
  assert.deepEqual(ids(shareHostRows(rows, 'c', [project('c', 'c:1')])), ['a:1', 'a:2', 'b:1', 'c:1'])
})
