import { expect, it } from 'vitest'
import { toolFailure, toolFailureLine } from '../src/chat/toolFailure'

it('names the exit code and keeps the last lines of the output', () => {
  expect(toolFailure('Exit code 2\nline one\n\nline two\nline three\nerror: not found')).toEqual({
    exit: '2',
    lines: ['line two', 'line three', 'error: not found'],
  })
})

it('removes terminal colours and shortens a very long line', () => {
  const failure = toolFailure(`\u001b[31mfailed\u001b[0m\n${'x'.repeat(400)}`)
  expect(failure.lines[0]).toBe('failed')
  expect(failure.lines[1]).toHaveLength(240)
  expect(failure.lines[1]!.endsWith('…')).toBe(true)
})

it('gives no lines for empty output', () => {
  expect(toolFailure(undefined)).toEqual({ lines: [] })
  expect(toolFailure('Exit code 1\n')).toEqual({ exit: '1', lines: [] })
})

const say = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key]))

it('says the exit code and the first error line, not whatever the command printed last', () => {
  const output =
    "file:///repo/scripts/wire-fold.mjs:12\n  throw new Error('no head')\nError: no head\n    at main (file:///repo/x.mjs:12:9)\nv26.13.1\nExit code 1"
  expect(toolFailureLine(output, say)).toBe('Exit code 1 · Error: no head')
  expect(toolFailureLine('Exit code 2\nnpm ERR! missing script: lint\nv26', say)).toBe(
    'Exit code 2 · npm ERR! missing script: lint',
  )
})

it('takes a line that names an error anywhere when none opens with one', () => {
  expect(toolFailureLine('compiling\nsrc/a.ts: cannot find module x\ndone', say)).toBe('src/a.ts: cannot find module x')
})

it('falls back to the last line, or the exit code alone, and is null for no output', () => {
  expect(toolFailureLine('building\ndone in 3s\nExit code 1', say)).toBe('Exit code 1 · done in 3s')
  expect(toolFailureLine('Exit code 137', say)).toBe('Exit code 137')
  expect(toolFailureLine('', say)).toBeNull()
})

it("says a known refusal of a Ramu tool in the person's words", () => {
  expect(toolFailureLine('{"error":"No active goal. Only the user can resume a paused goal."}', say)).toBe(
    'Goal is paused; only you can resume it',
  )
  expect(toolFailureLine('Error: Only the user can resume this goal.', say)).toBe(
    'Goal is paused; only you can resume it',
  )
  // The raw output stays what an opened row shows.
  expect(toolFailure('{"error":"No active goal. Only the user can resume a paused goal."}').lines).toEqual([
    '{"error":"No active goal. Only the user can resume a paused goal."}',
  ])
  // Anything else still reads as it was printed.
  expect(toolFailureLine('Error: no goal here', say)).toBe('Error: no goal here')
})
