import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'
import { foldTurns } from '../src/runtime/turns.ts'

const ID = '9e716e2e-603d-47f9-a2be-7212640cb247'
const NEW = '217aa8b4-7a3f-4510-bc39-026a9dcd7e25'

const turn = [
  { kind: 'user', text: 'Build the Android app', at: 1000 },
  {
    kind: 'tool-use',
    toolUseId: 'a',
    name: 'mcp__ramu__memory_save',
    summary: '',
    input: JSON.stringify({ kind: 'project', title: 'Android builds need the drive', content: 'x' }),
  },
  {
    kind: 'tool-result',
    toolUseId: 'a',
    isError: false,
    summary: JSON.stringify({ action: 'added', memory: { id: NEW, title: 'Android builds need the drive' } }),
  },
  { kind: 'text', text: `Built it on the drive with 2 workers [memory:${ID}].` },
  { kind: 'result', isError: false, text: 'Built it.', at: 4000 },
]

test('a turn that used and saved notes ends in one memory line, and the reply reads without the marker', () => {
  const items = transcript(turn)
  assert.deepEqual(
    items.map((item) => item.kind),
    ['user', 'tool', 'text', 'end', 'memory'],
  )
  assert.equal(items[2].text, 'Built it on the drive with 2 workers.')
  const line = items.at(-1)
  assert.deepEqual(line.used, [{ id: ID }])
  assert.deepEqual(line.saved, [{ id: NEW, title: 'Android builds need the drive', change: 'added' }])
  assert.equal(line.request, 'Build the Android app')
})

test('the memory line stays under the answer when the turn folds, and a later turn starts its own', () => {
  const items = transcript([
    ...turn,
    { kind: 'user', text: 'Thanks', at: 5000 },
    { kind: 'text', text: 'You are welcome.' },
    { kind: 'result', isError: false, text: 'You are welcome.', at: 6000 },
  ])
  assert.equal(items.filter((item) => item.kind === 'memory').length, 1)
  const folded = foldTurns(items, false, false)
  const kinds = folded.map((item) => item.kind)
  assert.ok(kinds.indexOf('memory') > kinds.indexOf('text'))
  assert.ok(kinds.indexOf('memory') < kinds.lastIndexOf('user'))
})
