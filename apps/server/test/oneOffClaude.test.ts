import type { Options, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSessionInfo, type ProviderCatalog } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import { ACCOUNT_PRIVACY_PREAMBLE } from '../src/agent/agentInstructions'
import { answerOnFork } from '../src/agent/aside'
import { openDb, type Db } from '../src/db'
import { configureProviderAccounts, configureProviderBinaries } from '../src/providers/providerBinaries'

const catalog: ProviderCatalog[] = [
  {
    provider: 'claude-code',
    models: [
      { provider: 'claude-code', id: 'haiku', name: 'Haiku', efforts: [], defaultEffort: null, isDefault: true },
    ],
  },
]

/** Records the options Claude Code would be launched with and answers like a real result. */
function recordingQuery(seen: Options[]): QueryFn {
  return ({ prompt, options }) => {
    seen.push(options!)
    async function* run(): AsyncGenerator<SDKMessage, void> {
      for await (const _m of prompt as AsyncIterable<SDKUserMessage>) {
        yield {
          type: 'assistant',
          parent_tool_use_id: null,
          message: { content: [{ type: 'text', text: 'Add login form' }] },
        } as unknown as SDKMessage
        yield {
          type: 'result',
          subtype: 'success',
          is_error: false,
          result: 'Add login form',
          total_cost_usd: 0.0003,
          usage: { input_tokens: 600, output_tokens: 5 },
          modelUsage: { 'claude-haiku-5-5': { costUSD: 0.0003 } },
        } as unknown as SDKMessage
      }
    }
    return Object.assign(run(), { close() {} }) as unknown as ReturnType<QueryFn>
  }
}

let db: Db
let accounts: string
let service: AgentService | undefined
beforeEach(() => {
  db = openDb(':memory:')
  accounts = mkdtempSync(join(tmpdir(), 'ramu-one-off-accounts-'))
  configureProviderAccounts(accounts)
  configureProviderBinaries({
    'claude-code': { binary: '', accountId: 'default', accounts: [{ id: 'work', name: 'W' }] },
  })
})
afterEach(() => {
  service?.stopAll()
  service = undefined
  configureProviderBinaries({})
  db.close()
  rmSync(accounts, { recursive: true, force: true })
})

it('runs a one-off Claude answer without hooks, MCP, connectors or a saved session, on the chosen login', async () => {
  const seen: Options[] = []
  service = new AgentService(
    db,
    () => {},
    recordingQuery(seen),
    () => {
      throw new Error('Unexpected runner')
    },
  )
  vi.spyOn(service, 'catalog').mockResolvedValue(catalog)
  // The login's model list is read by Claude Code itself; this test only looks at how the answer is launched.
  vi.spyOn(service, 'validateSettings').mockResolvedValue(undefined as never)
  const answer = await service.analyze('Name this thread', {
    ...DEFAULT_AGENT_SETTINGS,
    provider: 'claude-code',
    model: 'haiku',
    accountId: 'work',
  })
  expect(answer.message).toBe('Add login form')
  const [options] = seen
  expect(options).toMatchObject({
    systemPrompt: ACCOUNT_PRIVACY_PREAMBLE,
    tools: [],
    maxTurns: 1,
    persistSession: false,
    mcpServers: {},
    strictMcpConfig: true,
    settings: { advisorModel: '', disableAllHooks: true, disableClaudeAiConnectors: true, autoMemoryEnabled: false },
    model: 'haiku',
  })
  // Safe mode, not --bare: --bare reads only an API key, so a Claude subscription sign-in would stop working.
  expect(options!.extraArgs ?? {}).not.toHaveProperty('bare')
  expect(options!.env).toMatchObject({
    CLAUDE_CODE_SAFE_MODE: '1',
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    // The login's own folder, where its sign-in lives.
    CLAUDE_CONFIG_DIR: join(accounts, 'claude-code', 'work'),
  })
  expect(options!.env).not.toHaveProperty('CLAUDE_CODE_SIMPLE')
  expect(await options!.canUseTool!('Bash', {}, { signal: new AbortController().signal } as never)).toMatchObject({
    behavior: 'deny',
  })
})

it('answers a side question on a fork it never saves', async () => {
  const seen: Options[] = []
  const answer = await answerOnFork(
    { shutdown: () => false, analysisStops: new Set(), providerQuery: recordingQuery(seen), recordOwnWork: () => {} },
    {
      provider: 'claude-code',
      providerSessionId: 'thread-session',
      cwd: tmpdir(),
      settings: { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code', model: 'haiku' },
    } as AgentSessionInfo,
    'What did we decide?',
  )
  expect(answer?.text).toBe('Add login form')
  expect(seen[0]).toMatchObject({ resume: 'thread-session', forkSession: true, persistSession: false })
})
