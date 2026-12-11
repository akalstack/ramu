import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule, sharedModule } from './tsModule.mjs'

const { earlierWorkRow, leaveOutWork } = sharedModule('chat/earlierWork')
const { transcript } = appModule('runtime/transcript')
const { groupTools } = appModule('runtime/turns')
const { settledGroupRow } = appModule('runtime/toolGroupLine')

const say = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values?.[key] ?? `{${key}}`))
const events = [
  { kind: 'user', text: 'Go' },
  { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'pnpm test', toolKind: 'execute' },
  { kind: 'tool-result', toolUseId: 'a', summary: 'ok', isError: false },
  { kind: 'thinking', text: 'Now the files' },
  { kind: 'tool-use', toolUseId: 'b', name: 'Read', summary: 'src/a.ts', input: '{"file_path":"src/a.ts"}' },
  { kind: 'tool-result', toolUseId: 'b', summary: 'ok', isError: false },
  { kind: 'tool-use', toolUseId: 'c', name: 'Read', summary: 'src/b.ts', input: '{"file_path":"src/b.ts"}' },
  { kind: 'tool-result', toolUseId: 'c', summary: 'ok', isError: false },
  { kind: 'tool-use', toolUseId: 'd', name: 'Edit', summary: 'src/b.ts', input: '{"file_path":"src/b.ts"}' },
  { kind: 'tool-result', toolUseId: 'd', summary: 'ok', isError: false },
  { kind: 'text', text: 'Done' },
]
const rows = events.map((event, index) => ({ seq: index + 1, event }))

test('folded earlier work reads and wears the mark of the settled group of the same calls', () => {
  const group = groupTools(transcript(events)).find((item) => item.kind === 'tools')
  const marker = transcript(leaveOutWork(rows, rows.length, new Set()).map((row) => row.event)).find(
    (item) => item.kind === 'earlier-work',
  )
  const settled = settledGroupRow(group.tools, say)
  const folded = earlierWorkRow(marker, say)
  assert.equal(settled.title, 'Ran pnpm test, Read 2 files, Edited b.ts')
  assert.equal(folded.title, settled.title)
  assert.equal(folded.icon, settled.icon)
})

test('earlier thoughts alone read as a closed thought', () => {
  const thought = [
    { kind: 'user', text: 'Go' },
    { kind: 'thinking', text: 'Weigh it first. Then act.' },
    { kind: 'text', text: 'Done' },
  ]
  const marker = transcript(
    leaveOutWork(
      thought.map((event, index) => ({ seq: index + 1, event })),
      3,
      new Set(),
    ).map((row) => row.event),
  ).find((item) => item.kind === 'earlier-work')
  assert.deepEqual(earlierWorkRow(marker, say), { icon: 'think', title: 'Thought · Weigh it first.', thought: true })
})
