import { expect, it } from 'vitest'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { abilityRunner } from '../src/agent/abilityRuns'

it('runs other providers through their thread runner, allowing only search and fetch for a web search', async () => {
  const replies: [string, boolean][] = []
  const factory: AgentRunnerFactory = (_scope, settings, emit, readOnly) => {
    expect(settings).toMatchObject({ provider: 'cursor', model: 'composer', accountId: 'work', access: 'edits' })
    expect(readOnly).toBe(true)
    return {
      start: async () => {
        emit({ kind: 'permission-request', requestId: 'a', toolName: 'web_search', title: '', detail: '' })
        emit({ kind: 'permission-request', requestId: 'b', toolName: 'shell', title: '', detail: '' })
        emit({ kind: 'text', text: 'See [Docs](https://example.com/docs).' })
        emit({ kind: 'result', text: 'done', isError: false, costUsd: null })
      },
      send: async () => {},
      steer: async () => {},
      interrupt: async () => {},
      stop: async () => {},
      replyPermission: (id, allow) => void replies.push([id, allow]),
      replyQuestion() {},
    }
  }
  const run = abilityRunner(
    (() => {
      throw new Error('Claude is not used')
    }) as never,
    (provider) => (provider === 'cursor' ? factory : undefined),
  )
  const out = await run(
    { provider: 'cursor', model: 'composer', accountId: 'work' },
    { ability: 'web_search', via: { tool: 'web_search' } },
    { ability: 'web_search', prompt: 'Find the docs', images: [] },
    new AbortController().signal,
    5_000,
  )
  expect(out).toMatchObject({
    text: 'See [Docs](https://example.com/docs).',
    sources: [{ url: 'https://example.com/docs' }],
  })
  expect(replies).toEqual([
    ['a', true],
    ['b', false],
  ])
  await expect(
    run(
      { provider: 'opencode', model: 'm', accountId: 'default' },
      { ability: 'web_search', via: { tool: 'websearch' } },
      { ability: 'web_search', prompt: 'x', images: [] },
      new AbortController().signal,
      5_000,
    ),
  ).rejects.toThrow(/no ability Ramu can call/)
})
