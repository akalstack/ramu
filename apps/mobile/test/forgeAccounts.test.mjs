import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  gitlabHeadline,
  liveConnectionText,
  liveRepoText,
  repositoryAccountChoices,
  sharesGroup,
  tokenHeadline,
  tokenInput,
  tokenLink,
} from '../src/runtime/forgeAccounts.ts'

const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? `{${name}}`))
const token = (length) => 'x'.repeat(length)

test('a token form sends only what the host accepts, with the server, email or organization it names', () => {
  assert.deepEqual(tokenInput('github', 'https://GHE.example.com/', ` ${token(10)} `), {
    method: 'forge.saveConnection',
    input: { origin: 'ghe.example.com', token: token(10) },
  })
  assert.deepEqual(tokenInput('gitlab', 'gitlab.example.com:8443', token(8)), {
    method: 'forge.saveGitlab',
    input: { origin: 'gitlab.example.com:8443', token: token(8) },
  })
  // Bitbucket's email may stay empty for an access token, and is left out rather than sent empty.
  assert.deepEqual(tokenInput('bitbucket', '', token(8)), { method: 'forge.saveBitbucket', input: { token: token(8) } })
  assert.deepEqual(tokenInput('bitbucket', 'me@example.com', token(8)).input, {
    email: 'me@example.com',
    token: token(8),
  })
  assert.deepEqual(tokenInput('azure', 'https://dev.azure.com/contoso/project', token(20)), {
    method: 'forge.saveAzure',
    input: { organization: 'contoso', token: token(20) },
  })
})

test('on a host that keeps several accounts, a token form adds one or replaces the one it names', () => {
  assert.deepEqual(tokenInput('gitlab', 'https://GitLab.com/', token(8), {}), {
    method: 'forge.saveServiceAccount',
    input: { service: 'gitlab', origin: 'gitlab.com', token: token(8) },
  })
  assert.deepEqual(tokenInput('bitbucket', '', token(8), { replaceId: 'b1' }), {
    method: 'forge.saveServiceAccount',
    input: { service: 'bitbucket', token: token(8), replaceId: 'b1' },
  })
  assert.deepEqual(tokenInput('azure', 'contoso', token(20), {}).input, {
    service: 'azure',
    organization: 'contoso',
    token: token(20),
  })
  // GitHub always had several, through its own call; the same bounds apply either way.
  assert.equal(tokenInput('github', 'github.com', token(10), {}).method, 'forge.saveConnection')
  assert.equal(tokenInput('azure', 'contoso', token(19), {}), null)
})

test('accounts share a default only with others on their server or organization', () => {
  const account = (id, name) => ({ id, name, login: null, selected: false, state: 'unchecked' })
  const gitlab = [account('a', 'gitlab.com'), account('b', 'git.corp'), account('c', 'gitlab.com')]
  assert.equal(sharesGroup('gitlab', gitlab[0], gitlab), true)
  assert.equal(sharesGroup('gitlab', gitlab[1], gitlab), false)
  // Every Bitbucket account serves the same calls, whatever its email.
  const bitbucket = [account('a', 'me@example.com'), account('b', null)]
  assert.equal(sharesGroup('bitbucket', bitbucket[1], bitbucket), true)
  const azure = [account('a', 'Contoso'), account('b', 'contoso')]
  assert.equal(sharesGroup('azure', azure[0], azure), true)
  assert.equal(
    tokenHeadline(
      say,
      {
        source: 'saved',
        login: 'ana',
        state: 'failed',
        error: 'Expired',
        saved: [
          { ...account('a', 'me@example.com'), login: 'ana' },
          { ...account('b', 'work@example.com'), login: null },
        ],
      },
      null,
      'Not connected.',
      null,
    ),
    'Connected as ana, work@example.com (saved on this host)',
  )
})

test('a token form waits while the host would refuse it', () => {
  assert.equal(tokenInput('github', 'github.com', token(7)), null)
  assert.equal(tokenInput('github', 'github.com', token(4097)), null)
  assert.equal(tokenInput('github', 'not a server!', token(10)), null)
  assert.equal(tokenInput('gitlab', '', token(10)), null)
  assert.equal(tokenInput('bitbucket', 'not-an-email', token(10)), null)
  // Azure tokens are long; a short one is a paste mistake.
  assert.equal(tokenInput('azure', 'contoso', token(19)), null)
  assert.equal(tokenInput('azure', '-bad', token(20)), null)
})

test('the token page opens only once the form says which server or organization', () => {
  assert.match(tokenLink('github', 'github.com'), /^https:\/\/github\.com\//)
  assert.equal(tokenLink('github', ''), null)
  assert.match(tokenLink('gitlab', 'gitlab.com'), /^https:\/\/gitlab\.com\/-\/user_settings\/personal_access_tokens/)
  assert.equal(tokenLink('azure', ''), null)
  assert.equal(tokenLink('azure', 'contoso'), 'https://dev.azure.com/contoso/_usersSettings/tokens')
  assert.match(tokenLink('bitbucket', ''), /atlassian/)
})

test('each service row says who it is connected as and where the token comes from', () => {
  assert.equal(gitlabHeadline(say, null, null), 'Checking…')
  assert.equal(gitlabHeadline(say, null, 'Offline'), 'Offline')
  assert.match(gitlabHeadline(say, { cli: 'no-cli', accounts: [] }, null), /Install glab/)
  assert.equal(
    gitlabHeadline(
      say,
      {
        cli: 'installed',
        accounts: [
          { origin: 'gitlab.com', source: 'saved', login: 'ana', state: 'ok' },
          { origin: 'git.corp', source: 'cli', login: null, state: 'failed', error: 'Unauthorized' },
        ],
      },
      null,
    ),
    'Connected as ana on gitlab.com (saved on this host) · git.corp: Unauthorized',
  )
  const disconnected = 'Not connected.'
  assert.equal(
    tokenHeadline(say, { source: null, login: null, state: 'unchecked' }, null, disconnected, null),
    disconnected,
  )
  assert.equal(
    tokenHeadline(say, { source: 'saved', login: null, state: 'ok' }, null, disconnected, 'me@example.com'),
    'Connected as me@example.com (saved on this host)',
  )
  assert.equal(
    tokenHeadline(say, { source: 'environment', login: null, state: 'unchecked' }, null, disconnected, null),
    'Connected (from the environment)',
  )
  assert.equal(
    tokenHeadline(
      say,
      { source: 'saved', login: 'me', state: 'failed', error: 'Token expired' },
      null,
      disconnected,
      null,
    ),
    'Token expired',
  )
})

test('a repository offers its server’s enabled tokens and working CLI sign-ins, with the one in use', () => {
  const report = {
    origin: 'github.com',
    account: { source: 'cli', login: 'ana', connectionId: null, ambiguous: false },
    api: { read: { state: 'ok' }, write: { state: 'ok' } },
    transport: { state: 'ok' },
    checkedAt: 1,
  }
  const summary = {
    cli: 'signed-in',
    checkedAt: 1,
    accounts: [
      { host: 'github.com', login: 'ana', active: true, state: 'ok', protocol: 'https', scopes: [] },
      { host: 'github.com', login: 'old', active: false, state: 'invalid', protocol: null, scopes: [] },
    ],
    saved: [
      { id: 'c1', origin: 'github.com', login: 'work', enabled: true, selected: false, state: 'connected' },
      { id: 'c2', origin: 'github.com', login: 'off', enabled: false, selected: false, state: 'connected' },
      { id: 'c3', origin: 'ghe.corp', login: 'corp', enabled: true, selected: true, state: 'connected' },
    ],
  }
  const { options, chosen } = repositoryAccountChoices(say, report, summary)
  assert.deepEqual(
    options.map((option) => option.value),
    ['c1', 'cli:ana'],
  )
  assert.equal(chosen, 'cli:ana')
  assert.equal(
    repositoryAccountChoices(
      say,
      { ...report, account: { ...report.account, source: 'saved', connectionId: 'c1' } },
      summary,
    ).chosen,
    'c1',
  )
  assert.deepEqual(repositoryAccountChoices(say, null, summary), { options: [], chosen: '' })
})

test('live updates say where each repository’s updates come from and what they wait on', () => {
  const ago = () => '2m ago'
  assert.equal(
    liveRepoText(say, { name: 'a/b', slug: 'a/b', state: 'live', source: 'app', lastDelivery: 5 }, ago),
    'Live via the Ramu GitHub App · last update 2m ago',
  )
  assert.equal(
    liveRepoText(say, { name: 'a/b', slug: 'a/b', state: 'problem', problem: 'needs-admin', lastDelivery: null }, ago),
    'Needs admin rights on the repository to add its webhook',
  )
  assert.equal(
    liveRepoText(say, { name: 'a/b', slug: 'a/b', state: 'pending', app: 'no-access', lastDelivery: null }, ago),
    'Your GitHub account here cannot read it',
  )
  const status = { enabled: true, reachable: false, app: 'signed-out', repos: [] }
  assert.match(liveConnectionText(say, status), /Sign in to your Ramu account/)
  assert.equal(liveConnectionText(say, { ...status, enabled: false }), null)
  assert.equal(liveConnectionText(say, { ...status, app: 'connected' }), null)
})
