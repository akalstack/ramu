import { expect, it } from 'vitest'
import { summarizeToolResult } from '../src/agent/toolSummaries'

it('keeps the exit code and the end of a long failed output, where the error is', () => {
  const log = [
    'Exit code 1',
    ...Array.from({ length: 200 }, (_, i) => `ok ${i}`),
    'FAIL src/app.test.ts',
    'Expected 2',
  ].join('\n')
  const summary = summarizeToolResult(log, true)
  expect(summary.length).toBeLessThanOrEqual(402)
  expect(summary).toMatch(/^Exit code 1\n/)
  expect(summary).toMatch(/ok 199\nFAIL src\/app\.test\.ts\nExpected 2$/)
  // A result that did not fail still reads from its start.
  expect(summarizeToolResult(log)).toMatch(/^Exit code 1\nok 0/)
})
