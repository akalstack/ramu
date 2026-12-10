import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { HookInput } from '@anthropic-ai/claude-agent-sdk'
import { redactKnownDeep, refuseSecretsIn, setKnownSecrets } from '../src/agent/secretGuard'
import { redactSecretsHooks } from '../src/agent/permissions'
import { configureProviderEnvironment, providerEnvironment } from '../src/providers/providerBinaries'

// Test values only: a fake GitHub token and a made-up saved secret.
const TOKEN = `ghp_${'a1B2c3D4e5'.repeat(4)}`
const SAVED = 'saved-secret-value-1234'

let dir: string

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-guard-')))
})
afterEach(() => {
  setKnownSecrets('test', [])
  configureProviderEnvironment({})
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

describe('agent environments', () => {
  it("inherit the person's environment, without Claude Code's own scrub", () => {
    vi.stubEnv('GITHUB_TOKEN', TOKEN)
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'aws-secret-value')
    vi.stubEnv('JAVA_HOME', '/opt/java')
    vi.stubEnv('CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', '1')
    configureProviderEnvironment({ global: [{ key: 'SENTRY_AUTH_TOKEN', value: 'set-for-agents-in-ramu' }] })
    const claude = providerEnvironment('claude-code', {}, 'default', dir)
    expect(claude.GITHUB_TOKEN).toBe(TOKEN)
    expect(claude.AWS_SECRET_ACCESS_KEY).toBe('aws-secret-value')
    expect(claude.SENTRY_AUTH_TOKEN).toBe('set-for-agents-in-ramu')
    expect(claude.JAVA_HOME).toBe('/opt/java')
    // Claude Code's scrub would force its default permission mode, so every access level would ask about each action.
    expect(claude.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB).toBeUndefined()
    expect(providerEnvironment('codex', {}, 'default', dir).GITHUB_TOKEN).toBe(TOKEN)
  })

  it('redacts a credential the person saved for agents wherever it shows up later', () => {
    configureProviderEnvironment({ global: [{ key: 'SENTRY_AUTH_TOKEN', value: TOKEN }] })
    expect(redactKnownDeep({ stdout: `token is ${TOKEN}` })).toEqual({ stdout: 'token is [redacted]' })
  })
})

describe('tool output', () => {
  it('has saved secrets redacted before the model reads it', async () => {
    setKnownSecrets('test', [SAVED])
    const post = redactSecretsHooks().PostToolUse![0]!.hooks[0]!
    const run = (tool_response: unknown) =>
      post(
        {
          hook_event_name: 'PostToolUse',
          tool_name: 'Bash',
          tool_input: {},
          tool_response,
          tool_use_id: 'u',
          session_id: 's',
          transcript_path: '',
          cwd: dir,
        } as HookInput,
        'u',
        { signal: new AbortController().signal },
      )
    expect(await run({ stdout: `KEY=${SAVED}\n`, stderr: '' })).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        updatedToolOutput: { stdout: 'KEY=[redacted]\n', stderr: '' },
      },
    })
    expect(await run({ stdout: 'all tests passed' })).toEqual({})
  })

  it('asks nothing before a tool runs', () => {
    expect(redactSecretsHooks().PreToolUse).toBeUndefined()
  })
})

describe('publishing', () => {
  it('refuses to put a page holding a secret on the web', () => {
    setKnownSecrets('test', [SAVED])
    expect(() => refuseSecretsIn(`<p>${SAVED}</p>`, 'This page')).toThrow(/This page holds a saved secret/)
    expect(() => refuseSecretsIn('<p>Hello</p>', 'This page')).not.toThrow()
  })
})
