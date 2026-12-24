import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLAUDE_TOKEN_VARIABLES } from '@ramu/shared/providers/claudeCredentials'
import { DEFAULT_AGENT_SETTINGS } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import { asksForClaudeSignIn } from '../src/agent/claudeSignInRequest'
import { SecretFiles } from '../src/agent/secretFiles'
import { UserRequests, type UserRequestsHost } from '../src/agent/userRequests'
import { HostCredentialStore } from '../src/credentials/store'
import { openDb, type Db } from '../src/db'
import { ProviderApiKeyStore } from '../src/providers/apiKeyStore'
import { ProviderEnvironmentStore } from '../src/providers/environmentStore'
import {
  configureProviderAccounts,
  configureProviderApiKeys,
  configureProviderEnvironment,
  providerEnvironment,
} from '../src/providers/providerBinaries'

// Fakes with the shape of real tokens; no real one is ever used.
const TOKEN = 'sk-ant-oat01-FAKE-not-a-token'
const SESSION_KEY = 'sk-ant-sid01-FAKE-not-a-key'

function vault() {
  const secrets = new Map<string, string>()
  const state = new Map<string, unknown>()
  const credentials = new HostCredentialStore(async (_service, key) => ({
    setPassword: async (value: string) => void secrets.set(key, value),
    getPassword: async () => secrets.get(key) ?? null,
    deletePassword: async () => secrets.delete(key),
  }))
  const get = (key: string, fallback: unknown) => (state.get(key) as never) ?? (fallback as never)
  const set = (key: string, value: unknown) => void state.set(key, structuredClone(value))
  const environment = () => new ProviderEnvironmentStore(get, set, credentials)
  const apiKeys = () => new ProviderApiKeyStore(get, set, credentials)
  /** What an older Ramu left in the credential store, which no save accepts any more. */
  const older = async (values: object) => {
    const reference = await credentials.put(
      { hostId: 'host', integration: 'provider-env', connectionId: 'providers', accountId: 'host' },
      JSON.stringify(values),
    )
    set('provider-environment', { hostId: 'host', reference, keys: {} })
    const store = environment()
    await store.load()
    return store
  }
  return { environment, apiKeys, older, secrets }
}

afterEach(() => {
  configureProviderEnvironment({})
  configureProviderApiKeys({})
})

describe('saving variables', () => {
  it.each([
    ...CLAUDE_TOKEN_VARIABLES.map((key) => [key, 'anything']),
    ['claude_code_oauth_token', 'anything'],
    ['ANTHROPIC_AUTH_TOKEN', TOKEN],
    ['ANTHROPIC_API_KEY', TOKEN],
    ['ANTHROPIC_CUSTOM_HEADERS', `Authorization: Bearer ${TOKEN}`],
    ['SOMETHING_ELSE', SESSION_KEY],
  ])('refuses %s for every provider, naming the built-in sign-in', async (key, value) => {
    const { environment, secrets } = vault()
    for (const scope of ['global', 'claude-code', 'codex'] as const) {
      const refused = environment().save({ [scope]: [{ key, value }] })
      await expect(refused).rejects.toThrow(/Settings → Providers, or use an API key/)
      await expect(refused).rejects.not.toThrow(value)
    }
    expect(secrets.size).toBe(0)
  })

  it('keeps API keys, gateway tokens and cloud credentials working', async () => {
    const { environment } = vault()
    const claude = [
      { key: 'ANTHROPIC_API_KEY', value: 'sk-ant-api03-FAKE' },
      { key: 'ANTHROPIC_AUTH_TOKEN', value: 'gateway-token' },
      { key: 'ANTHROPIC_BASE_URL', value: 'https://gateway.example' },
      { key: 'AWS_BEARER_TOKEN_BEDROCK', value: 'bedrock-token' },
      { key: 'ANTHROPIC_FOUNDRY_AUTH_TOKEN', value: 'foundry-token' },
    ]
    await environment().save({ 'claude-code': claude })
    const env = providerEnvironment('claude-code', {})
    for (const { key, value } of claude) expect(env[key]).toBe(value)
  })

  it('refuses a subscription token saved as one login’s API key', async () => {
    const { apiKeys, secrets } = vault()
    await expect(apiKeys().set('claude-code', 'work', 'ANTHROPIC_API_KEY', TOKEN)).rejects.toThrow(/sign-in tokens/)
    expect(secrets.size).toBe(0)
  })
})

describe('a token saved before', () => {
  const saved = { key: 'CLAUDE_CODE_OAUTH_TOKEN', value: TOKEN }

  it('reaches no login, while the person’s own shell stays as they set it', async () => {
    const { older } = vault()
    await older({ global: [saved, { key: 'HTTPS_PROXY', value: 'http://proxy' }] })
    const root = mkdtempSync(join(tmpdir(), 'ramu-claude-token-'))
    configureProviderAccounts(root)
    const config = { 'claude-code': { binary: '', accounts: [{ id: 'work' }] } }
    const shell = process.env.CLAUDE_CODE_OAUTH_TOKEN
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN
    try {
      for (const account of ['default', 'work'])
        expect(providerEnvironment('claude-code', config, account).CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined()
      expect(providerEnvironment('codex', {}).CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined()
      expect(providerEnvironment('claude-code', {}).HTTPS_PROXY).toBe('http://proxy')
      process.env.CLAUDE_CODE_OAUTH_TOKEN = 'from-the-shell'
      expect(providerEnvironment('claude-code', {}).CLAUDE_CODE_OAUTH_TOKEN).toBe('from-the-shell')
    } finally {
      if (shell === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN
      else process.env.CLAUDE_CODE_OAUTH_TOKEN = shell
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('stays until the person removes it, while other variables still save', async () => {
    const { older } = vault()
    const store = await older({ global: [saved] })
    const other = { key: 'HTTPS_PROXY', value: 'http://proxy' }
    const next = await store.save({ global: [saved, other] })
    expect(next.keys.global).toEqual(['CLAUDE_CODE_OAUTH_TOKEN', 'HTTPS_PROXY'])
    // A new value for it is a new token, so it is refused.
    await expect(store.save({ global: [{ ...saved, value: `${TOKEN}-2` }] })).rejects.toThrow(/sign-in tokens/)
    expect((await store.save({ global: [other] })).keys.global).toEqual(['HTTPS_PROXY'])
  })

  it('is told to the person once, by name only', async () => {
    const { older, environment } = vault()
    const store = await older({ global: [saved] })
    expect(store.takeHeldNotice()).toEqual(['CLAUDE_CODE_OAUTH_TOKEN'])
    expect(store.takeHeldNotice()).toEqual([])
    await store.save({ global: [saved] })
    const restarted = environment()
    await restarted.load()
    expect(restarted.takeHeldNotice()).toEqual([])
  })

  it('is named in the next Claude thread', async () => {
    const db: Db = openDb(':memory:')
    const cwd = mkdtempSync(join(tmpdir(), 'ramu-claude-notice-'))
    db.exec(
      `INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${cwd}');
       INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 't', 'current', 'idle', 0);`,
    )
    const query: QueryFn = () => {
      async function* run() {
        yield { type: 'result', subtype: 'success', is_error: false, result: 'ok' } as unknown as SDKMessage
      }
      return Object.assign(run(), { close() {} }) as unknown as ReturnType<QueryFn>
    }
    const service = new AgentService(
      db,
      () => {},
      query,
      () => {
        throw new Error('Unexpected runner')
      },
    )
    const names = vi.fn().mockReturnValueOnce(['CLAUDE_CODE_OAUTH_TOKEN']).mockReturnValue([])
    service.takeHeldClaudeTokens = names
    try {
      const { id } = service.start('t', { cwd, additionalDirs: [], covers: [cwd] }, 'Hi', {
        ...DEFAULT_AGENT_SETTINGS,
        model: 'sonnet',
      })
      await vi.waitFor(() =>
        expect(service.eventsOfKinds(id, ['claude-token-held'])).toMatchObject([
          { names: ['CLAUDE_CODE_OAUTH_TOKEN'] },
        ]),
      )
      expect(JSON.stringify(service.eventsOfKinds(id, ['claude-token-held']))).not.toContain(TOKEN)
    } finally {
      service.stopAll()
      db.close()
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})

describe('the secret card', () => {
  it.each([
    [{ label: 'Claude sign-in code' }, 'To finish signing in'],
    [{ label: 'Authorization code', url: 'https://claude.com/cai/oauth/authorize?code=true' }, 'Paste it back'],
    [{ label: 'Code' }, 'Paste the code from the Claude sign-in page'],
    [{ label: 'Verification code' }, 'Shown after signing in to Claude'],
    [{ label: 'Claude Code token' }, 'For the server'],
    [{ label: 'Token', envName: 'CLAUDE_CODE_OAUTH_TOKEN' }, 'For CI'],
    [{ label: 'Token' }, 'Run claude setup-token and paste what it prints'],
    [{ label: 'Subscription token for Claude' }, 'So the server can run'],
    [{ label: 'Claude.ai session key' }, 'To read usage'],
    [{ label: 'Kode masuk Claude' }, 'Untuk melanjutkan'],
  ])('refuses %o', (field, reason) => {
    expect(asksForClaudeSignIn([field], reason)).toBe(true)
  })

  it.each([
    [
      { label: 'Anthropic API key', url: 'https://console.anthropic.com/settings/keys', envName: 'ANTHROPIC_API_KEY' },
      'So Claude can run without a subscription login',
    ],
    [{ label: 'Claude API key' }, 'Billed per use'],
    [{ label: 'Gateway token', envName: 'ANTHROPIC_AUTH_TOKEN' }, 'The gateway Claude Code goes through'],
    [{ label: 'GitHub token' }, 'So Claude Code can push after you log in'],
    [{ label: 'Slack bot token for the Claude bot' }, 'To post replies'],
    [{ label: 'Codex sign-in code' }, 'To sign Codex in'],
    [{ label: 'Pairing code' }, 'Shown on your phone'],
    [{ label: 'AWS secret access key' }, 'For Bedrock, which Claude runs on here'],
  ])('allows %o', (field, reason) => {
    expect(asksForClaudeSignIn([field], reason)).toBe(false)
  })

  function requests() {
    const directory = mkdtempSync(join(tmpdir(), 'ramu-claude-card-'))
    const events: unknown[] = []
    const host = {
      get: () => ({ state: 'running' }),
      record: (_id: string, event: unknown) => events.push(event),
      setState: () => {},
      shutdown: () => false,
    } as unknown as UserRequestsHost
    const subject = new UserRequests(host, {} as Db)
    subject.secretFiles = new SecretFiles(join(directory, 'secret-files'))
    return { subject, events, directory }
  }

  it('shows no card for one, in any of its fields', async () => {
    const { subject, events, directory } = requests()
    await expect(
      subject.requestSecret('s', {
        label: 'Vercel token',
        reason: 'To deploy',
        more: [{ label: 'Claude login code' }],
        timeoutMs: 1000,
      }),
    ).rejects.toThrow(/built-in sign-in.*request_action/s)
    expect(events).toEqual([])
    rmSync(directory, { recursive: true, force: true })
  })

  it('stores no subscription token, however it was asked for', async () => {
    const { subject, directory } = requests()
    await expect(subject.writeSecrets(['fine', TOKEN])).rejects.toThrow(/sign-in tokens/)
    await expect(subject.writeSecrets(['sk-ant-api03-FAKE'])).resolves.toHaveLength(1)
    rmSync(directory, { recursive: true, force: true })
  })
})
