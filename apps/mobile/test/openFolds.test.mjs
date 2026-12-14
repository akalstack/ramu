import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldAll, keepsOpen, OpenMemory, turnFoldStep } from '@ramu/shared/chat/openFolds'
import { newestTurn, openKeysOf, turnRows } from '../src/runtime/openFolds.ts'
import { holdsReadingRow } from '../src/runtime/chatViewport.ts'

const call = (id) => ({ kind: 'tool', id, verb: 'Bash', subject: id, status: 'completed' })
const group = { kind: 'tools', id: 'g', tools: [{ id: 'a' }], entries: [call('a'), call('b')] }
const rows = [
  { kind: 'user', id: 'u1', text: 'Fix the build' },
  { kind: 'summary', id: 's1', label: 'Worked for 1m', items: [group, { kind: 'thinking', id: 't', text: 'Hmm' }] },
  { kind: 'text', id: 'r1', text: 'Fixed.' },
  { kind: 'user', id: 'u2', text: 'Now deploy' },
  call('c'),
]

test('a call the person opened keeps its group and its turn open once they finish', () => {
  const memory = new OpenMemory([['tool:b', true]])
  assert.equal(keepsOpen(memory, 'tools:a', openKeysOf(group).slice(1)), true)
  assert.equal(keepsOpen(memory, 'summary:s1', openKeysOf(rows[1]).slice(1)), true)
  // Ramu's own opening (nothing the person opened inside) still closes.
  assert.equal(keepsOpen(new OpenMemory(), 'summary:s1', openKeysOf(rows[1]).slice(1)), false)
})

test('the turn before a new one folds again with what was opened in it', () => {
  const memory = new OpenMemory([
    ['tool:b', true],
    ['summary:s1', true],
    ['tool:c', true],
  ])
  const step = turnFoldStep({ key: 'u1', state: 'done' }, newestTurn(rows, true))
  assert.deepEqual(step, { fold: 'u1' })
  foldAll(memory, turnRows(rows, step.fold).flatMap(openKeysOf))
  assert.equal(memory.get('tool:b'), false)
  assert.equal(memory.get('summary:s1'), false)
  assert.equal(memory.get('tool:c'), true)
})

test('a running turn that is stopped reads as stopped, so it opens', () => {
  const items = [...rows.slice(0, 3), { kind: 'end', id: 'e', ended: true, interrupted: true }]
  assert.deepEqual(newestTurn(items, false), { key: 'u1', state: 'stopped' })
  assert.deepEqual(turnFoldStep({ key: 'u1', state: 'running' }, newestTurn(items, false)), { open: 'u1' })
  assert.deepEqual(newestTurn(items.slice(0, 3), false), { key: 'u1', state: 'done' })
  assert.equal(newestTurn([], false), undefined)
})

test('the row being read is held only away from the end, where the list follows new output', () => {
  assert.equal(holdsReadingRow(400), true)
  assert.equal(holdsReadingRow(10), false)
})

test('a command note the person opened keeps its enclosing group open', () => {
  const withCommand = {
    kind: 'tools',
    id: 'g2',
    tools: [{ id: 'a' }],
    entries: [call('a'), { kind: 'note', id: 'n1', command: { id: 'cmd-1', text: 'pnpm test', state: 'finished' } }],
  }
  const memory = new OpenMemory([['command:cmd-1', true]])
  assert.equal(keepsOpen(memory, 'tools:a', openKeysOf(withCommand).slice(1)), true)
})
