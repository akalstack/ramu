import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DONE_FOR_YOU_LIMIT,
  canUndo,
  doneForYouItems,
  markUndone,
  undoIsDestructive,
} from '../src/runtime/doneForYou.ts'

const fix = (id, at, extra = {}) => ({
  id,
  kind: 'checks-fixed',
  taskId: 't',
  sessionId: 's',
  title: 'Login',
  url: 'https://x/pull/1',
  number: 1,
  from: 'a',
  to: 'b',
  at,
  ...extra,
})
const auto = (id, at, extra = {}) => ({
  id,
  at,
  tool: 'routine_update',
  group: 'routines',
  taskId: 't',
  projectId: null,
  summary: 'Nightly',
  undoable: true,
  ...extra,
})

test('Done for you lists every host’s Ship and autonomy actions newest first, leaving out what could never be undone', () => {
  const items = doneForYouItems([
    { host: 'a', ship: [fix('s1', 10)], autonomy: [auto('u1', 30), auto('u2', 40, { undoable: false })] },
    { host: 'b', ship: [fix('s2', 20)], autonomy: [auto('u3', 5, { undoable: false, undoneAt: 50 })] },
  ])
  assert.deepEqual(
    items.map((item) => item.key),
    ['b:autonomy:u3', 'a:autonomy:u1', 'b:ship:s2', 'a:ship:s1'],
  )
  // The same id on two hosts stays two rows.
  const twice = doneForYouItems([
    { host: 'a', ship: [fix('s', 1)], autonomy: [] },
    { host: 'b', ship: [fix('s', 1)], autonomy: [] },
  ])
  assert.equal(new Set(twice.map((item) => item.key)).size, 2)
})

test('the list stops at its limit', () => {
  const ship = Array.from({ length: DONE_FOR_YOU_LIMIT + 5 }, (_, index) => fix(`s${index}`, index))
  assert.equal(doneForYouItems([{ host: 'a', ship, autonomy: [] }]).length, DONE_FOR_YOU_LIMIT)
})

test('Ship’s undo and undoing something an agent created ask first; undoing an update does not', () => {
  const [ship] = doneForYouItems([{ host: 'a', ship: [fix('s', 1)], autonomy: [] }])
  const [update] = doneForYouItems([{ host: 'a', ship: [], autonomy: [auto('u', 1)] }])
  const [created] = doneForYouItems([{ host: 'a', ship: [], autonomy: [auto('c', 1, { tool: 'routine_create' })] }])
  assert.equal(undoIsDestructive(ship), true)
  assert.equal(undoIsDestructive(update), false)
  assert.equal(undoIsDestructive(created), true)
})

test('an undo shows at once in place, and an undone item offers Undo no more', () => {
  const items = doneForYouItems([{ host: 'a', ship: [fix('s1', 2)], autonomy: [auto('u1', 1)] }])
  assert.ok(items.every(canUndo))
  const next = markUndone(items, 'a:ship:s1', 99)
  assert.deepEqual(
    next.map((item) => item.key),
    items.map((item) => item.key),
  )
  assert.equal(canUndo(next[0]), false)
  assert.equal(next[0].entry.undoneAt, 99)
  assert.equal(canUndo(next[1]), true)
  // The original list is left alone, so a refusal can put it back.
  assert.equal(items[0].entry.undoneAt, undefined)
})
