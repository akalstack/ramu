import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'
import { foldTurns } from '../src/runtime/turns.ts'

const call = (id, at) => ({
  kind: 'tool-use',
  toolUseId: id,
  name: 'Bash',
  title: `run ${id}`,
  summary: id,
  toolKind: 'execute',
  at,
})
const done = (id) => ({ kind: 'tool-result', toolUseId: id, isError: false, summary: 'ok' })
const ids = (items, kind) => items.filter((item) => item.kind === kind).map((item) => item.id)

// A row the reader opened is remembered by its id, so the id must not change while the turn grows and ends.
test('a turn keeps its summary id from working to finished', () => {
  const start = [{ kind: 'user', text: 'Fix it', at: 1000 }, call('a', 1100), done('a')]
  const working = foldTurns(transcript(start), true, false)
  const later = foldTurns(transcript([...start, call('b', 1200), done('b')]), true, false)
  const finished = foldTurns(
    transcript([
      ...start,
      call('b', 1200),
      done('b'),
      { kind: 'text', text: 'Fixed.' },
      { kind: 'result', isError: false, text: 'Fixed.', at: 2000 },
    ]),
    false,
    false,
  )
  const [id] = ids(working, 'summary')
  assert.ok(id)
  assert.deepEqual(ids(later, 'summary'), [id])
  assert.deepEqual(ids(finished, 'summary'), [id])
})
