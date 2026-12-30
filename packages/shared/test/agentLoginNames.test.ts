import { describe, expect, it } from 'vitest'
import { agentModelList } from '../src/chat/modelChoice'
import { redactDiagnostics } from '../src/problems'
import {
  AGENT_PROVIDERS,
  agentProviderLogins,
  resolveProviderLogin,
  withoutEmails,
  type ProviderConfiguration,
} from '../src/providers/providers'
import type { AgentProvider } from '../src/types'

const EMAIL = 'someone@made-up.example'
const OTHER = 'other@made-up.example'

/** A login with no name, one named by its email, one the person named, and one on an API key. */
const configFor = (provider: AgentProvider): ProviderConfiguration => ({
  [provider]: {
    binary: '',
    defaultAccountName: undefined,
    accounts: [{ id: 'mail', name: OTHER }, { id: 'work', name: 'Work' }, { id: 'key' }],
    accountOrder: ['default', 'mail', 'work', 'key'],
  },
})
const loginsFor = (provider: AgentProvider) => ({
  logins: {
    [provider]: {
      default: { email: EMAIL },
      mail: { email: OTHER },
      work: { email: 'work@made-up.example' },
      key: { email: 'key@made-up.example', apiKey: true },
    },
  },
})

describe.each(AGENT_PROVIDERS)('what an agent learns of a %s login', (provider) => {
  const config = configFor(provider)
  const options = loginsFor(provider)

  it('is the name the person gave it or its place, never an email', () => {
    const listed = agentProviderLogins(provider, config, [], options)
    expect(listed.map(({ id, name }) => [id, name])).toEqual([
      ['default', 'Main login'],
      ['mail', 'Login 2'],
      ['work', 'Work'],
      ['key', 'API key 4'],
    ])
    expect(JSON.stringify(listed)).not.toContain('@')
  })

  it.each([
    ['its email', EMAIL, 'default', 'Main login'],
    ['a name that is an email', OTHER.toUpperCase(), 'mail', 'Login 2'],
    ['its place', 'login 2', 'mail', 'Login 2'],
    ['a name', 'work', 'work', 'Work'],
    ['the email of a named login', 'work@made-up.example', 'work', 'Work'],
    ['an API key’s place', 'API key 4', 'key', 'API key 4'],
    ['its id', 'key', 'key', 'API key 4'],
  ])('is chosen by %s, and answered with the safe name', (_, wanted, accountId, name) => {
    expect(resolveProviderLogin(wanted, provider, config, options)).toEqual({ accountId, name })
  })

  it('stays out of every refusal, which repeats only what was asked for', () => {
    const said = (run: () => unknown) => {
      try {
        run()
      } catch (error) {
        return (error as Error).message
      }
      throw new Error('It was not refused')
    }
    const unknown = said(() => resolveProviderLogin('nobody', provider, config, options))
    expect(unknown).toContain('Available: Main login, Login 2, Work, API key 4.')
    expect(unknown).not.toContain('@')
    const restricted: ProviderConfiguration = {
      [provider]: { ...config[provider]!, defaultAccountEnabled: false, accounts: [{ id: 'work', name: 'Work' }] },
    }
    const refused = said(() => resolveProviderLogin('Login 2', provider, config, { ...options, restricted }))
    expect(refused).toContain('Login "Login 2"')
    expect(refused).not.toContain('@')
    expect(said(() => resolveProviderLogin('nobody', provider, config, { ...options, restricted }))).toContain(
      'Available: Work.',
    )
    const elsewhere = AGENT_PROVIDERS.find((other) => other !== provider)!
    const wrong = said(() => resolveProviderLogin('Login 2', elsewhere, config, options))
    expect(wrong).toContain('is a login for')
    expect(wrong).not.toContain('@')
  })

  it('tells two logins of one name apart by id', () => {
    const twins: ProviderConfiguration = {
      [provider]: {
        binary: '',
        defaultAccountName: 'Work',
        defaultAccountEnabled: false,
        accounts: [
          { id: 'one', name: 'Work' },
          { id: 'two', name: 'Work' },
        ],
      },
    }
    expect(agentProviderLogins(provider, twins).map(({ id, name }) => `${id} ${name}`)).toEqual([
      'one Work',
      'two Work',
    ])
    expect(resolveProviderLogin('two', provider, twins).accountId).toBe('two')
    // The first one that is on, not one that is off.
    expect(resolveProviderLogin('Work', provider, twins).accountId).toBe('one')
  })

  it('is not told by a provider that cannot list its models', () => {
    const [entry] = agentModelList([{ provider, models: [], error: `Logged in as ${EMAIL}. Run login again.` }])
    expect(entry!.unavailable).toBe('Logged in as [email hidden]. Run login again.')
  })
})

describe('emails in a provider’s own words', () => {
  it('are hidden, and addresses of servers stay', () => {
    expect(withoutEmails(`Limit for ${EMAIL}: try later (${OTHER}), "${EMAIL}"`)).toBe(
      'Limit for [email hidden]: try later ([email hidden]), "[email hidden]"',
    )
    for (const text of ['git@github.com:akal/ramu.git: denied', 'ssh://me@build.example/repo', '@ramu/shared@1.2.2'])
      expect(withoutEmails(text)).toBe(text)
  })

  it('are hidden in what a problem report keeps', () => {
    expect(redactDiagnostics({ log: [`Signed in as ${EMAIL}`], [EMAIL]: 1 })).toEqual({
      log: ['Signed in as [email hidden]'],
      '[email hidden]': 1,
    })
  })
})
