import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'

const merge = (id, input) => ({
  kind: 'tool-use',
  toolUseId: id,
  name: 'mcp__ramu__pull_request_merge',
  summary: '',
  input,
})
const result = (id, isError, summary) => ({ kind: 'tool-result', toolUseId: id, isError, summary })
const tools = (events) => transcript(events).filter((item) => item.kind === 'tool')

test('a Ramu call that failed and was repeated successfully shows only the repeat', () => {
  const rows = tools([
    merge('a', '{}'),
    result('a', true, 'MCP error -32602: Invalid arguments for tool pull_request_merge'),
    merge('b', '{"method":"squash"}'),
    result('b', false, '{"state":"posted"}'),
  ])
  assert.deepEqual(
    rows.map((row) => row.id),
    ['b'],
  )
})

test('a Ramu call that stayed failed keeps its row, without an empty input or the provider tag', () => {
  const rows = tools([
    merge('a', '{}'),
    result('a', true, '<tool_use_error>Error: No such tool available: mcp__ramu__pull_request_merge</tool_use_error>'),
  ])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].status, 'failed')
  assert.equal(rows[0].input, undefined)
  assert.equal(rows[0].detail, 'Error: No such tool available: mcp__ramu__pull_request_merge')
})
