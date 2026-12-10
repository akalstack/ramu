import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findInRows } from '../src/runtime/chatFind.ts'

const rows = [
  { kind: 'user', id: 'u', text: 'Deploy the bakery site' },
  {
    kind: 'summary',
    id: 's',
    label: 'Changed a file · 2m',
    items: [
      { kind: 'thinking', id: 't', text: 'Check the deploy logs first' },
      { kind: 'tool', id: 'x', tool: 'execute', verb: 'Bash', subject: 'vercel deploy --prod', status: 'completed' },
    ],
  },
  { kind: 'text', id: 'a', text: 'Deployed. The DEPLOY is live.' },
  { kind: 'pending', id: 'p', outbox: {} },
]

test('find counts every match in order, including steps folded under a turn summary', () => {
  assert.deepEqual(
    findInRows(rows, 'deploy').map((match) => match.id),
    ['u', 's', 's', 'a', 'a'],
  )
  assert.deepEqual(
    findInRows(rows, ' DEPLOY ').map((match) => match.index),
    [0, 1, 1, 2, 2],
  )
})

test('an empty query or a missing word finds nothing', () => {
  assert.deepEqual(findInRows(rows, '   '), [])
  assert.deepEqual(findInRows(rows, 'croissant'), [])
})

test('a match inside folded steps names the folds to open, outermost first', () => {
  const group = {
    kind: 'tools',
    id: 'g',
    tools: [{ id: 'x1' }],
    entries: [
      { kind: 'tool', id: 'x1', verb: 'Bash', subject: 'vercel deploy', status: 'completed' },
      { kind: 'thinking', id: 't2', text: 'Retry the deploy' },
    ],
  }
  const folded = [{ kind: 'summary', id: 's', label: 'Worked for 2m', items: [group] }, rows[2]]
  assert.deepEqual(
    findInRows(folded, 'deploy').map((match) => match.folds),
    [['summary:s', 'tools:x1'], ['summary:s', 'tools:x1', 'thinking:t2'], [], []],
  )
})
