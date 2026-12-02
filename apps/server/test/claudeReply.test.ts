import { expect, it } from 'vitest'
import type { Query, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { claudeReplyText } from '../src/agent/claudeReply'

const query = (...messages: unknown[]) =>
  (async function* () {
    yield* messages as SDKMessage[]
  })() as unknown as Query

it('throws what a failed result says, not its JSON, and keeps the result as the cause', async () => {
  const result = {
    type: 'result',
    subtype: 'success',
    is_error: true,
    result: 'Failed to authenticate: OAuth session expired and could not be refreshed',
    usage: { input_tokens: 0 },
  }
  const error = await claudeReplyText(query(result)).catch((reason: Error) => reason)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toBe(
    'Claude failed: Failed to authenticate: OAuth session expired and could not be refreshed',
  )
  expect((error as Error).message).not.toContain('{')
  expect((error as Error).cause).toBe(result)
})

it('falls back to the errors, then to how it ended', async () => {
  await expect(
    claudeReplyText(query({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom'] })),
  ).rejects.toThrow('Claude failed: boom')
  await expect(
    claudeReplyText(query({ type: 'result', subtype: 'error_max_turns', is_error: true, errors: [] })),
  ).rejects.toThrow('Claude failed: error max turns')
})
