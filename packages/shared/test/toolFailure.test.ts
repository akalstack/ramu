import { expect, it } from 'vitest'
import { emptyToolInput, knownToolFailure, stripToolErrorTag } from '../src/chat/toolFailure'

const say = (text: string) => text

it("says a known refusal of a Ramu tool in the person's words, and leaves anything else to the output", () => {
  expect(knownToolFailure('{"error":"No active goal. Only the user can resume a paused goal."}', say)).toBe(
    'Goal is paused; only you can resume it',
  )
  expect(knownToolFailure('Error: Only the user can resume this goal.', say)).toBe(
    'Goal is paused; only you can resume it',
  )
  expect(knownToolFailure('Error: no goal here', say)).toBeNull()
  expect(knownToolFailure(undefined, say)).toBeNull()
})

it('summarises a tool that was not loaded or a call missing its input, and strips the provider tag', () => {
  const error = '<tool_use_error>Error: No such tool available: pull_request_open</tool_use_error>'
  expect(knownToolFailure(error, say)).toBe('Tool not loaded yet')
  expect(stripToolErrorTag(error)).toBe('Error: No such tool available: pull_request_open')
  expect(knownToolFailure('Missing method: pass method "merge"', say)).toBe('Missing method')
  expect(
    knownToolFailure('MCP error -32602: Input validation error: Invalid arguments for tool pull_request_merge', say),
  ).toBe('Missing required input')
  expect(emptyToolInput('{}')).toBe(true)
  expect(emptyToolInput(undefined)).toBe(true)
  expect(emptyToolInput('{"method":"squash"}')).toBe(false)
})
