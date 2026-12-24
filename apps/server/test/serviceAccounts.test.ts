import { afterEach, expect, it, vi } from 'vitest'
import { accountKey } from '@ramu/shared/identities'
import { HostCredentialStore } from '../src/credentials/store'
import { IdentityService } from '../src/identities/service'
import { registerForgeHandlers } from '../src/ipc/handlers/forge'
import { identityAccounts } from '../src/ipc/handlers/identities'
import { AzureCredentials, azurePick, configureAzureCredentials } from '../src/workspace/forge/azureCredentials'
import {
  BitbucketCredentials,
  bitbucketPick,
  configureBitbucketCredentials,
} from '../src/workspace/forge/bitbucketCredentials'
import { gitlabToken } from '../src/workspace/forge/gitlab'
import { GitlabCredentials, configureGitlabCredentials } from '../src/workspace/forge/gitlabCredentials'
import { SavedCredential } from '../src/workspace/forge/savedCredential'

// GitHub's own accounts are not what these tests are about, and reading them would ask the host's `gh`.
vi.mock('../src/workspace/forge/github', async (original) => ({
  ...(await original<typeof import('../src/workspace/forge/github')>()),
  connectionSummary: async () => null,
}))

const env = { GLAB_CONFIG_DIR: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent' }

function host() {
  const secrets = new Map<string, string>()
  const credentials = new HostCredentialStore(async (_service, key) => ({
    setPassword: async (value: string) => void secrets.set(key, value),
    getPassword: async () => secrets.get(key) ?? null,
    deletePassword: async () => secrets.delete(key),
  }))
  credentials.verify = async () => {}
  const state = new Map<string, unknown>()
  const get = (key: string, fallback: unknown) => (state.has(key) ? structuredClone(state.get(key)) : fallback) as never
  const set = (key: string, value: unknown) => void state.set(key, structuredClone(value))
  return { secrets, credentials, state, get, set }
}

/** Work and Personal identities: `/work/api` is a Work project, `/code/blog` a Personal one. */
function identities() {
  const { get, set } = host()
  const places = [
    { id: 'api', folders: ['/work/api'], remotes: ['git@gitlab.com:acme/api.git'] },
    { id: 'blog', folders: ['/code/blog'], remotes: ['git@gitlab.com:ada/blog.git'] },
  ]
  const service = new IdentityService({
    getState: get,
    setState: set,
    places: () => places,
    projectOf: (cwd) => places.find((place) => place.folders.some((folder) => cwd.startsWith(folder)))?.id ?? null,
    changed: () => {},
    home: '/home/ada',
  })
  const personal = service.add({ name: 'Personal', gitAuthor: { name: 'Ada', email: 'ada@example.com' } })
  const work = service.add({
    name: 'Work',
    gitAuthor: { name: 'Ada', email: 'ada@acme.example' },
    rules: [{ kind: 'remote', host: 'gitlab.com', owner: 'acme' }],
  })
  return { service, personal, work }
}

afterEach(() => {
  configureGitlabCredentials(null)
  configureBitbucketCredentials(null)
  configureAzureCredentials(null)
  vi.unstubAllGlobals()
})

it('moves a single saved credential into the first account in place, without copying the secret', async () => {
  const { secrets, credentials, state, get, set } = host()
  // What an earlier version saved: one Bitbucket credential and one GitLab token.
  await new SavedCredential<{ email?: string; token: string }>(
    { key: 'bitbucket-credential', connectionId: 'bitbucket', shown: 'email' },
    get,
    set,
    credentials,
  ).save({ email: 'ada@example.com', token: 'bb-old' })
  await new SavedCredential<{ origin: string; token: string }>(
    { key: 'gitlab-credential', connectionId: 'gitlab', shown: 'origin' },
    get,
    set,
    credentials,
  ).save({ origin: 'code.example.com', token: 'glpat-old' })
  const before = new Map(secrets)

  const bitbucket = new BitbucketCredentials(get, set, credentials)
  const [account] = bitbucket.list()
  expect(bitbucket.list()).toEqual([
    { id: account!.id, name: 'ada@example.com', login: null, selected: true, state: 'unchecked' },
  ])
  expect(await bitbucket.read(account!.id)).toEqual({ email: 'ada@example.com', token: 'bb-old' })
  expect(state.get('bitbucket-credential')).not.toHaveProperty('reference')
  const gitlab = new GitlabCredentials(get, set, credentials)
  configureGitlabCredentials(gitlab)
  expect(await gitlabToken('code.example.com', env)).toEqual({ token: 'glpat-old', source: 'saved' })
  // The secrets were neither read into a new entry nor removed.
  expect(secrets).toEqual(before)
  expect(JSON.stringify([...state.values()])).not.toMatch(/bb-old|glpat-old/)
})

it('uses the account its project identity owns, so a work repository uses the work account', async () => {
  const { credentials, get, set } = host()
  const { service, personal, work } = identities()
  const gitlab = new GitlabCredentials(get, set, credentials)
  gitlab.forIdentity = (cwd, keys) => service.forCheckout(cwd, keys)
  configureGitlabCredentials(gitlab)
  const mine = await gitlab.save({ origin: 'gitlab.com', token: 'glpat-personal' }, 'ada')
  const theirs = await gitlab.save({ origin: 'gitlab.com', token: 'glpat-work' }, 'ada-acme')
  service.assign(accountKey('forge', 'gitlab', mine), [personal.id])
  service.assign(accountKey('forge', 'gitlab', theirs), [work.id])

  expect((await gitlabToken('gitlab.com', env, '/work/api'))?.token).toBe('glpat-work')
  expect((await gitlabToken('gitlab.com', env, '/code/blog'))?.token).toBe('glpat-personal')
  // Outside every project, the account saved first stays the one used by default.
  expect((await gitlabToken('gitlab.com', env, '/tmp/elsewhere'))?.token).toBe('glpat-personal')
  // Each account is offered to identities under its own key.
  const options = await identityAccounts({
    loadPreferences: () => ({ providerBinaries: {} }) as never,
    getMcpConnector: undefined,
    connectors: undefined,
    hostBrowser: undefined,
    gitlab,
  } as never)
  expect(options.filter((option) => option.key.startsWith('forge:gitlab:'))).toEqual([
    { key: accountKey('forge', 'gitlab', mine), kind: 'forge', label: 'GitLab · gitlab.com · ada', email: null },
    { key: accountKey('forge', 'gitlab', theirs), kind: 'forge', label: 'GitLab · gitlab.com · ada-acme', email: null },
  ])
})

it('asks for a choice when several accounts could serve a call, and never borrows another identity’s', async () => {
  const { credentials, get, set } = host()
  const { service, work } = identities()
  const bitbucket = new BitbucketCredentials(get, set, credentials)
  bitbucket.forIdentity = (cwd, keys) => service.forCheckout(cwd, keys)
  configureBitbucketCredentials(bitbucket)
  const first = await bitbucket.save({ email: 'ada@example.com', token: 'one' }, 'ada')
  const second = await bitbucket.save({ email: 'ada@acme.example', token: 'two' }, 'ada-acme')
  const third = await bitbucket.save({ token: 'three' }, null)
  // Removing the default leaves two with no choice: Ramu asks rather than picking one.
  await bitbucket.remove(first)
  const pick = await bitbucketPick({ cwd: '/tmp/elsewhere', env: {} })
  expect(pick).toEqual({ kind: 'ambiguous', count: 2 })
  bitbucket.select(third)
  expect(await bitbucketPick({ cwd: '/tmp/elsewhere', env: {} })).toMatchObject({ kind: 'found', id: third })

  // With every account in Work, a Personal project gets none of them, and is told why.
  service.assign(accountKey('forge', 'bitbucket', second), [work.id])
  service.assign(accountKey('forge', 'bitbucket', third), [work.id])
  expect(await bitbucketPick({ cwd: '/code/blog', env: {} })).toEqual({ kind: 'none', held: true })
  expect(await bitbucketPick({ cwd: '/code/blog', env: { BITBUCKET_ACCESS_TOKEN: 'env' } })).toMatchObject({
    kind: 'found',
    source: 'environment',
  })
  // Work owns both, so its project needs the choice between them.
  expect(await bitbucketPick({ cwd: '/work/api', env: {} })).toMatchObject({ kind: 'found', id: third })
})

it('uses an Azure DevOps token saved for another organization only when none is saved for this one', async () => {
  const { credentials, get, set } = host()
  const azure = new AzureCredentials(get, set, credentials)
  configureAzureCredentials(azure)
  const acme = await azure.save({ organization: 'acme', token: 'pat-acme-xxxxxxxxxxxx' }, 'Ada')
  expect(await azurePick({ organization: 'other', env: {} })).toMatchObject({ kind: 'found', id: acme })
  const other = await azure.save({ organization: 'Other', token: 'pat-other-xxxxxxxxxxx' }, 'Ada')
  expect(await azurePick({ organization: 'other', env: {} })).toMatchObject({ kind: 'found', id: other })
  expect(await azurePick({ organization: 'ACME', env: {} })).toMatchObject({ kind: 'found', id: acme })
  // A replacement stays with its organization.
  await expect(azure.save({ organization: 'acme', token: 'pat-new-xxxxxxxxxxxxxx' }, 'Ada', other)).rejects.toThrow(
    /bound to its server or organization/,
  )
})

it('keeps the single-account calls working beside the new ones: they save and remove the first account', async () => {
  const { credentials, get, set } = host()
  const bitbucket = new BitbucketCredentials(get, set, credentials)
  configureBitbucketCredentials(bitbucket)
  const users: Record<string, string> = { 'one-token': 'ada', 'two-token': 'ada', 'work-token': 'ada-acme' }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const auth = String((init.headers as Record<string, string>).Authorization)
      const token = auth.startsWith('Bearer ')
        ? auth.slice(7)
        : Buffer.from(auth.slice(6), 'base64').toString().split(':')[1]!
      return new Response(JSON.stringify({ username: users[token] }))
    }),
  )
  const methods = registerForgeHandlers({
    workspace: {},
    forgeAccounts: { describe: (error: unknown) => String(error) },
    host: { canAdministerIntegrations: () => true },
    bitbucket,
  } as never)
  const call = (method: string, ...args: unknown[]) => {
    const handler = methods[method]!
    return Promise.resolve(handler.run(...handler.args.parse(args)))
  }

  await call('forge.saveBitbucket', { token: 'one-token' })
  await call('forge.saveBitbucket', { email: 'ada@example.com', token: 'two-token' })
  // The second single-account save replaced the first rather than adding one.
  expect(bitbucket.list()).toMatchObject([{ name: 'ada@example.com' }])
  const added = (await call('forge.saveServiceAccount', {
    service: 'bitbucket',
    email: 'ada@acme.example',
    token: 'work-token',
  })) as { id: string; selected: boolean }
  expect(added.selected).toBe(false)
  const summary = (await call('forge.bitbucket', false)) as { email: string; saved: { id: string }[] }
  expect(summary.email).toBe('ada@example.com')
  expect(summary.saved.map((account) => account.id)).toEqual([bitbucket.list()[0]!.id, added.id])
  await call('forge.selectServiceAccount', 'bitbucket', added.id)
  expect(bitbucket.list().find((account) => account.id === added.id)?.selected).toBe(true)
  await call('forge.removeBitbucket')
  expect(bitbucket.list().map((account) => account.id)).toEqual([added.id])
  await call('forge.removeServiceAccount', 'bitbucket', added.id)
  expect(bitbucket.list()).toEqual([])
  expect(
    methods['forge.saveServiceAccount']!.args.safeParse([{ service: 'azure', organization: 'acme', token: 'short' }])
      .success,
  ).toBe(false)
})

it('a slow read of a saved credential never brings back the one replaced meanwhile', async () => {
  const state = new Map<string, unknown>()
  const vault = new Map<string, string>()
  let slow: Promise<void> | null = null
  const credentials = new HostCredentialStore(async (_service, key) => ({
    setPassword: async (value) => void vault.set(key, value),
    getPassword: async () => {
      const value = vault.get(key) ?? null
      const wait = slow
      slow = null
      await wait
      return value
    },
    deletePassword: async () => vault.delete(key),
  }))
  const open = () =>
    new SavedCredential<{ token: string }>(
      { key: 'k', connectionId: 'k' },
      (key, fallback) => (state.get(key) as typeof fallback) ?? fallback,
      (key, value) => void state.set(key, value),
      credentials,
    )
  await open().save({ token: 'old' })
  for (const [change, after] of [
    [(saved: ReturnType<typeof open>) => saved.update({ token: 'new' }), { token: 'new' }],
    [(saved: ReturnType<typeof open>) => saved.remove(), null],
  ] as const) {
    // As after a restart, with nothing read yet.
    const saved = open()
    let answer = () => {}
    slow = new Promise((resolve) => (answer = resolve))
    const late = saved.read()
    await Promise.resolve()
    await change(saved)
    answer()
    expect(await late).toEqual(after)
    expect(await saved.read()).toEqual(after)
  }
})
