import { expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import type { AgentSessionInfo, AppPreferences } from '@ramu/shared/types'
import { claudeLaunchOptions } from '../src/agent/claudeOptions'

const noAttribution = { attribution: { commit: '', pr: '', sessionUrl: false } }

const launch = (advisorModel: string | undefined, effort?: string, preferences?: Partial<AppPreferences>) =>
  claudeLaunchOptions({
    session: { cwd: '/tmp', additionalDirs: [], settings: { access: 'edits', effort } } as unknown as AgentSessionInfo,
    connection: undefined,
    advisorModel,
    abort: new AbortController(),
    canUseTool: async () => ({ behavior: 'deny', message: '' }),
    resume: null,
    preferences: preferences ? () => ({ ...DEFAULT_APP_PREFERENCES, ...preferences }) : undefined,
    hooks: undefined,
  })

it('asks Claude for thinking summaries so the chat has thinking text to show', () => {
  expect(launch(undefined).settings).toEqual({ showThinkingSummaries: true, fastMode: false, ...noAttribution })
  expect(launch('').settings).toEqual({
    showThinkingSummaries: true,
    fastMode: false,
    advisorModel: '',
    ...noAttribution,
  })
})

it('runs a thread set to Fast in Claude’s fast mode, and a Standard one never inherits it', () => {
  const tier = (serviceTier?: 'standard' | 'fast') =>
    claudeLaunchOptions({
      session: {
        cwd: '/tmp',
        additionalDirs: [],
        settings: { access: 'edits', serviceTier },
      } as unknown as AgentSessionInfo,
      connection: undefined,
      advisorModel: undefined,
      abort: new AbortController(),
      canUseTool: async () => ({ behavior: 'deny', message: '' }),
      resume: null,
      preferences: undefined,
      hooks: undefined,
    }).settings
  expect(tier('fast')).toMatchObject({ fastMode: true })
  expect(tier('standard')).toMatchObject({ fastMode: false })
  expect(tier()).toMatchObject({ fastMode: false })
})

it("leaves Claude's co-author trailer and footer out unless the person keeps agent credits", () => {
  expect(launch(undefined, undefined, {}).settings).toMatchObject(noAttribution)
  expect(launch(undefined, undefined, { removeAgentCredits: false }).settings).not.toHaveProperty('attribution')
})

it('requests summarized thinking on the request itself for models with effort levels', () => {
  expect(launch(undefined, 'medium').thinking).toEqual({ type: 'adaptive', display: 'summarized' })
  expect(launch(undefined).thinking).toBeUndefined()
})

it("turns off Claude's own AskUserQuestion only when Ramu's question tools replace it", () => {
  const options = (replaceQuestions: boolean) =>
    claudeLaunchOptions({
      session: {
        cwd: '/tmp',
        additionalDirs: [],
        covers: [],
        settings: { access: 'edits' },
      } as unknown as AgentSessionInfo,
      connection: { url: 'http://127.0.0.1/mcp', token: 't', instructions: '', replaceQuestions },
      advisorModel: undefined,
      abort: new AbortController(),
      canUseTool: async () => ({ behavior: 'deny', message: '' }),
      resume: null,
      preferences: undefined,
      hooks: undefined,
    })
  expect(options(true).disallowedTools).toEqual(['AskUserQuestion'])
  expect(options(false).disallowedTools).toBeUndefined()
})

it("turns Claude's own auto memory off while Ramu's memory serves the thread", () => {
  const withRamu = (memory: Partial<AppPreferences['memory']>) =>
    claudeLaunchOptions({
      session: {
        cwd: '/tmp',
        additionalDirs: [],
        covers: [],
        settings: { access: 'edits' },
      } as unknown as AgentSessionInfo,
      connection: { url: 'http://127.0.0.1:1/mcp', token: 't' } as never,
      advisorModel: undefined,
      abort: new AbortController(),
      canUseTool: async () => ({ behavior: 'deny', message: '' }),
      resume: null,
      preferences: () => ({ ...DEFAULT_APP_PREFERENCES, memory: { ...DEFAULT_APP_PREFERENCES.memory, ...memory } }),
      hooks: undefined,
    }).settings
  expect(withRamu({})).toMatchObject({ autoMemoryEnabled: false })
  expect(withRamu({ enabled: false })).not.toHaveProperty('autoMemoryEnabled')
  expect(launch(undefined).settings).not.toHaveProperty('autoMemoryEnabled')
})

it('keeps the prompt cache for an hour only for a thread whose turns come far apart', () => {
  const env = (longCache?: boolean) =>
    claudeLaunchOptions({
      session: { cwd: '/tmp', additionalDirs: [], settings: { access: 'edits' } } as unknown as AgentSessionInfo,
      connection: undefined,
      advisorModel: undefined,
      abort: new AbortController(),
      canUseTool: async () => ({ behavior: 'deny', message: '' }),
      resume: null,
      preferences: undefined,
      hooks: undefined,
      longCache,
    }).env
  expect(env(true)?.ENABLE_PROMPT_CACHING_1H).toBe('1')
  expect(env(false)?.ENABLE_PROMPT_CACHING_1H).toBeUndefined()
  expect(env()?.ENABLE_PROMPT_CACHING_1H).toBeUndefined()
})
