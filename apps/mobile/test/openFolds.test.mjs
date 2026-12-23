import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepsOpen, OpenMemory } from '@ramu/shared/chat/openFolds'
import { keepOpenRowsIn, newestTurn, openKeysOf, openRowsOf } from '../src/runtime/openFolds.ts'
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

const inside = (row) => openKeysOf(row)[0].inside

test('a call the person opened keeps its group and its turn open once they finish', () => {
  const memory = new OpenMemory([['tool:b', true]])
  assert.equal(keepsOpen(memory, ['tools:a'], inside(group)), true)
  assert.equal(keepsOpen(memory, ['summary:s1'], inside(rows[1])), true)
  // Ramu's own opening (nothing the person opened inside) still closes.
  assert.equal(keepsOpen(new OpenMemory(), ['summary:s1'], inside(rows[1])), false)
  // Nor does a call left open in a group the person closed.
  memory.set('tools:a', false)
  assert.equal(keepsOpen(memory, ['summary:s1'], inside(rows[1])), false)
})

test('a new turn folds only what Ramu opened', () => {
  const memory = new OpenMemory([['summary:s1', true]])
  memory.openByItself('summary:s2')
  memory.foldOwn()
  assert.equal(memory.get('summary:s1'), true)
  assert.equal(memory.get('summary:s2'), undefined)
})

test('what the person opened and closed is saved on the phone', () => {
  let draft
  keepOpenRowsIn({ read: () => draft, write: (value) => (draft = value) })
  openRowsOf('chat').set('tool:b', true)
  openRowsOf('chat').set('summary:s1', false)
  assert.deepEqual(JSON.parse(draft), { chat: { 'tool:b': 1, 'summary:s1': 0 } })
})

test('the newest turn is the one the last message that is not a steer started', () => {
  assert.equal(newestTurn([...rows, { kind: 'user', id: 'u3', steered: true }]), 'u2')
  assert.equal(newestTurn([]), undefined)
})

test('older steps the person opened while a turn ran keep it open once it ends', () => {
  const [turn] = openKeysOf({ kind: 'summary', id: 'summary-7', items: [] })
  assert.equal(keepsOpen(new OpenMemory([['summary:earlier-7', true]]), turn.names, turn.inside), true)
  assert.equal(keepsOpen(new OpenMemory(), turn.names, turn.inside), false)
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
  assert.equal(keepsOpen(memory, ['tools:a'], inside(withCommand)), true)
})
