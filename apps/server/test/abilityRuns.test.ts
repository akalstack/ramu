import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

it('takes the pictures a provider saved during the step from the paths it names, and no older ones', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu ability images ')))
  const old = join(dir, 'old.png')
  writeFileSync(old, 'old')
  utimesSync(old, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
  const replies: [string, boolean][] = []
  const factory: AgentRunnerFactory = (_scope, _settings, emit) => ({
    start: async (prompt) => {
      expect(prompt).toMatch(/absolute path of each image file/)
      emit({ kind: 'permission-request', requestId: 'a', toolName: 'invoke_subagent', title: '', detail: '' })
      emit({ kind: 'permission-request', requestId: 'b', toolName: 'run_command', title: '', detail: '' })
      const made = join(dir, 'apple.jpg')
      writeFileSync(made, 'jpeg-bytes')
      emit({ kind: 'tool-result', toolUseId: 't', isError: false, summary: `Saved ${made}` })
      emit({ kind: 'text', text: `Made a red apple: [apple](${made}), and ${old} from before.` })
      emit({ kind: 'result', text: 'done', isError: false, costUsd: null })
    },
    send: async () => {},
    steer: async () => {},
    interrupt: async () => {},
    stop: async () => {},
    replyPermission: (id, allow) => void replies.push([id, allow]),
    replyQuestion() {},
  })
  try {
    const out = await abilityRunner(
      (() => {
        throw new Error('Claude is not used')
      }) as never,
      () => factory,
    )(
      { provider: 'antigravity', model: 'gemini', accountId: 'default' },
      { ability: 'image_generation', via: { tool: 'generate_image' } },
      { ability: 'image_generation', prompt: 'A red apple', images: [] },
      new AbortController().signal,
      5_000,
    )
    expect(out.images).toEqual([{ bytes: Buffer.from('jpeg-bytes'), extension: 'jpg' }])
    expect(replies).toEqual([
      ['a', true],
      ['b', false],
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
