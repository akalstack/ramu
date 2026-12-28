import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { appModule } from './tsModule.mjs'

const { transcript } = appModule('runtime/transcript.ts')
const { threadRows } = appModule('runtime/threadRows.ts')
const { latestTurnsStart } = appModule('runtime/latestTurns.ts')

/** A conversation as its host sends it: each turn a message, `tools` calls and an answer. */
const conversation = (turns, tools) =>
  Array.from({ length: turns }, (_, turn) => [
    { kind: 'user', text: `ask ${turn}`, messageId: `m${turn}`, at: turn * 1000 + 1 },
    ...Array.from({ length: tools }, (_, step) => [
      {
        kind: 'tool-use',
        toolUseId: `t${turn}-${step}`,
        name: 'Bash',
        title: 'run',
        summary: 'ls',
        toolKind: 'execute',
        at: turn * 1000 + step * 10 + 2,
      },
      {
        kind: 'tool-result',
        toolUseId: `t${turn}-${step}`,
        summary: 'ok',
        isError: false,
        at: turn * 1000 + step * 10 + 8,
      },
    ]).flat(),
    { kind: 'text', text: `answer ${turn}`, at: turn * 1000 + 900 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: turn * 1000 + 950 },
  ]).flat()

const PAGE = 15
const draw = (items, all) =>
  threadRows({ items, status: 'idle' }, false, [], [], 'shown', (text) => text, undefined, undefined, all)
const asks = (items) => items.filter((item) => item.kind === 'user').length
const key = (rows) => rows.map((row) => `${row.kind}:${row.id}`)

test('opening a conversation of 5,000 events builds the rows of the turns shown, not of all of them', () => {
  const events = conversation(250, 9)
  assert.ok(events.length >= 5000)
  const items = transcript(events)
  const start = latestTurnsStart(items, PAGE)
  assert.equal(asks(items), 250)
  assert.equal(asks(items.slice(start)), PAGE + 1)
  // What is drawn is the end of what the whole conversation would give.
  const whole = key(draw(items))
  const built = key(draw(items.slice(start), items))
  assert.ok(built.length < whole.length / 10)
  assert.deepEqual(built, whole.slice(-built.length))
})

test('the thread screen builds its rows from there', () => {
  const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
  assert.match(screen, /latestTurnsStart\(items, turnsShown, builtFrom\.current\)/)
  assert.match(screen, /const items = builtAt \? all\.slice\(builtAt\) : all/)
})

test('a short conversation is built whole', () => {
  assert.equal(latestTurnsStart(transcript(conversation(PAGE, 2)), PAGE), 0)
  assert.equal(latestTurnsStart([], PAGE), 0)
})

test('a new turn never takes one off the top, and more turns reach further back', () => {
  const items = transcript(conversation(40, 1))
  const start = latestTurnsStart(items, PAGE)
  const grown = transcript(conversation(43, 1))
  assert.equal(latestTurnsStart(grown, PAGE, items[start].id), start)
  assert.ok(latestTurnsStart(grown, PAGE * 2, items[start].id) < start)
  // A thread that was rewound no longer has it.
  assert.equal(latestTurnsStart(grown, PAGE, 'gone'), latestTurnsStart(grown, PAGE))
})

test('messages agents sent do not count as turns, since they may fold into the work', () => {
  const items = transcript(conversation(20, 1)).map((item) =>
    item.kind === 'user' && item.text !== 'ask 0' ? { ...item, from: { kind: 'thread', title: 'x' } } : item,
  )
  assert.equal(latestTurnsStart(items, PAGE), 0)
})
