import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { boardSummary, startedSummary } = appModule('runtime/startedSummary')

test('the summary colours only working and needs-you', () => {
  const parts = startedSummary({ working: 2, waiting: 3, needsYou: 1 })
  assert.deepEqual(
    parts.map((p) => [p.kind, p.tone, p.strong]),
    [
      ['working', 'run', false],
      ['waiting', 'text2', false],
      ['needs-you', 'need', true],
    ],
  )
  assert.equal(parts[2].text, '1 needs you')
})

test('empty counts leave no line', () => {
  assert.deepEqual(startedSummary({ working: 0, waiting: 0, needsYou: 0 }), [])
})

test('several needing the person say so in the plural', () => {
  const [part] = startedSummary({ working: 0, waiting: 0, needsYou: 4 })
  assert.equal(part.text, '{0} need you')
  assert.deepEqual(part.values, { 0: 4 })
})

test('a chat’s threads read in the same colours, those to review quiet', () => {
  const parts = boardSummary([
    { group: 'working', text: '{0} working', values: { 0: 2 } },
    { group: 'needs-you', text: '1 needs you', values: {} },
  ])
  assert.deepEqual(
    parts.map((p) => [p.kind, p.tone, p.strong]),
    [
      ['working', 'run', false],
      ['needs-you', 'need', true],
    ],
  )
  assert.equal(boardSummary([{ group: 'review', text: '{0} to review', values: { 0: 3 } }])[0].tone, 'text2')
})
