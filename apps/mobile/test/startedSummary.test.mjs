import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { boardSummary } = appModule('runtime/startedSummary')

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
