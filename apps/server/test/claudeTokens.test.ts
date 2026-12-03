import { expect, it } from 'vitest'
import { claudeTokens, claudeTurnModel } from '../src/agent/claudeStreamPump'

it("counts a Claude turn's cached and uncached input with its output, and nothing when usage is missing", () => {
  expect(
    claudeTokens({
      input_tokens: 20,
      cache_read_input_tokens: 9000,
      cache_creation_input_tokens: 400,
      output_tokens: 350,
    }),
  ).toEqual({ tokens: { input: 9420, output: 350, cacheRead: 9000, cacheWrite: 400 } })
  expect(claudeTokens({ input_tokens: 5, output_tokens: 1 })).toEqual({
    tokens: { input: 5, output: 1, cacheRead: 0, cacheWrite: 0 },
  })
  expect(claudeTokens(undefined)).toEqual({})
  expect(claudeTokens({ output_tokens: 3 })).toEqual({})
})

it('names the model a Claude turn spent most on, else the chosen one, else nothing', () => {
  expect(
    claudeTurnModel({ 'claude-haiku-5-5': { costUSD: 0.01 }, 'claude-opus-5-5': { costUSD: 0.4 } }, 'sonnet'),
  ).toEqual({ model: 'claude-opus-5-5' })
  expect(claudeTurnModel(undefined, 'sonnet')).toEqual({ model: 'sonnet' })
  expect(claudeTurnModel({}, '')).toEqual({})
})
