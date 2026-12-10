import {
  azureOrganization,
  azureTokenLink,
  BITBUCKET_TOKEN_LINK,
  gitlabTokenLink,
  serverHost,
} from '@ramu/shared/forgeTokenLinks'
import { serviceAccountGroup } from '@ramu/shared/forgeStatus'
import { githubTokenLink } from '@ramu/shared/githubTokenLink'
import type {
  ForgeAccessReport,
  ForgeConnectionSummary,
  ForgeServiceAccount,
  GitlabSummary,
  LivePullRequestRepo,
  LivePullRequestStatus,
} from '@ramu/shared/types'

// Hosting accounts on the phone: what each service's row says, the token forms the host accepts (with the bounds its
// handlers check), and the account a repository can be given. Copy is English keys, translated by `say`.

type Say = (text: string, values?: Record<string, string | number>) => string

/**
 * A hosting service connected with a token. Each may hold several accounts; a host older than that keeps one each for
 * GitLab, Bitbucket and Azure DevOps.
 */
export type TokenService = 'github' | 'gitlab' | 'bitbucket' | 'azure'

/** How each service's token form reads and what it accepts, as the desktop's forms do. */
export const TOKEN_FORMS: Readonly<
  Record<
    TokenService,
    {
      title: string
      instructions: string
      linkLabel: string
      field: { label: string; placeholder: string; required: boolean; email?: true; hint?: string; initial: string }
      tokenLabel: string
      /** The shortest token the host takes, so the form never sends one it will refuse. */
      minToken: number
    }
  >
> = {
  github: {
    title: 'Connect GitHub',
    instructions:
      'Create a fine-grained token limited to the repositories you need; the page opens with the permissions Ramu uses chosen. For GitHub Enterprise, change the server first.',
    linkLabel: 'Create token on GitHub',
    field: { label: 'Server', placeholder: 'github.com', required: true, initial: 'github.com' },
    tokenLabel: 'Personal access token',
    minToken: 8,
  },
  gitlab: {
    title: 'Connect GitLab',
    instructions:
      'Create a personal access token with the api scope on your GitLab server; the page opens with it chosen. For a self-managed server, change the server first.',
    linkLabel: 'Create token on GitLab',
    field: { label: 'Server', placeholder: 'gitlab.com', required: true, initial: 'gitlab.com' },
    tokenLabel: 'Personal access token',
    minToken: 8,
  },
  bitbucket: {
    title: 'Connect Bitbucket Cloud',
    instructions:
      'Create an Atlassian API token with Bitbucket scopes for repositories, pull requests, pipelines and issues, then paste it here with the email of that account.',
    linkLabel: 'Create token on Atlassian',
    field: {
      label: 'Atlassian account email',
      placeholder: 'you@example.com',
      required: false,
      email: true,
      hint: 'Leave empty for a workspace or repository access token.',
      initial: '',
    },
    tokenLabel: 'API token',
    minToken: 8,
  },
  azure: {
    title: 'Connect Azure DevOps',
    instructions:
      'Create a personal access token with Code (read and write), Build (read) and Work Items (read) scopes in the organization.',
    linkLabel: 'Create token on Azure DevOps',
    field: { label: 'Organization', placeholder: 'contoso', required: true, initial: '' },
    tokenLabel: 'Personal access token',
    minToken: 20,
  },
}

const MAX_TOKEN = 4096
const SERVER = /^[a-z0-9.-]+(?::\d{1,5})?$/
const ORGANIZATION = /^[A-Za-z0-9][A-Za-z0-9-]{0,49}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** The page that makes the token, from what the field holds; null until the field says enough. */
export function tokenLink(service: TokenService, field: string): string | null {
  switch (service) {
    case 'github':
      return SERVER.test(serverHost(field)) ? githubTokenLink(serverHost(field)) : null
    case 'gitlab':
      return gitlabTokenLink(field)
    case 'bitbucket':
      return BITBUCKET_TOKEN_LINK
    case 'azure':
      return azureTokenLink(field)
  }
}

/**
 * What a filled-in form sends, or null while the host would refuse it: the same server, email, organization and token
 * bounds its handlers check, so a refusal is about the token itself, never about the form. `several` is for a host that
 * keeps several GitLab, Bitbucket and Azure DevOps accounts: the form adds one, or replaces `replaceId`'s token; a host
 * that keeps one gets the single-account call.
 */
export function tokenInput(
  service: TokenService,
  field: string,
  token: string,
  several?: { replaceId?: string },
): {
  method:
    'forge.saveConnection' | 'forge.saveGitlab' | 'forge.saveBitbucket' | 'forge.saveAzure' | 'forge.saveServiceAccount'
  input: object
} | null {
  const secret = token.trim()
  if (secret.length < TOKEN_FORMS[service].minToken || secret.length > MAX_TOKEN) return null
  const value = field.trim()
  const fields = (() => {
    switch (service) {
      case 'github': {
        const origin = serverHost(value)
        return SERVER.test(origin) && origin.length <= 260 ? { origin } : null
      }
      case 'gitlab': {
        const origin = serverHost(value)
        return SERVER.test(origin) ? { origin } : null
      }
      case 'bitbucket':
        if (value && (!EMAIL.test(value) || value.length > 320)) return null
        return value ? { email: value } : {}
      case 'azure': {
        const organization = azureOrganization(value)
        return ORGANIZATION.test(organization) ? { organization } : null
      }
    }
  })()
  if (!fields) return null
  if (service === 'github') return { method: 'forge.saveConnection', input: { ...fields, token: secret } }
  if (several)
    return {
      method: 'forge.saveServiceAccount',
      input: { service, ...fields, token: secret, ...(several.replaceId ? { replaceId: several.replaceId } : {}) },
    }
  const single = { gitlab: 'forge.saveGitlab', bitbucket: 'forge.saveBitbucket', azure: 'forge.saveAzure' } as const
  return { method: single[service], input: { ...fields, token: secret } }
}

/** Whether another saved account shares this one's server or organization, so one of them is the default there. */
export function sharesGroup(
  service: Exclude<TokenService, 'github'>,
  account: ForgeServiceAccount,
  accounts: readonly ForgeServiceAccount[],
): boolean {
  const group = serviceAccountGroup(service, account.name)
  return accounts.some((other) => other.id !== account.id && serviceAccountGroup(service, other.name) === group)
}

/** GitLab's row: each server it covers and how, or how to connect one. */
export function gitlabHeadline(say: Say, summary: GitlabSummary | null, failed: string | null): string {
  if (failed) return failed
  if (!summary) return say('Checking…')
  if (!summary.accounts.length)
    return summary.cli === 'no-cli'
      ? say('Not signed in. Install glab and sign in, or set GITLAB_TOKEN on the host.')
      : say('Not signed in. Sign in with glab for gitlab.com or a self-managed server.')
  return summary.accounts
    .map((account) => {
      const via =
        account.source === 'saved'
          ? say('saved on this host')
          : account.source === 'cli'
            ? say('GitLab CLI')
            : 'GITLAB_TOKEN'
      if (account.state === 'failed') return `${account.origin}: ${account.error ?? say('Could not connect')}`
      return account.login
        ? say('Connected as {0} on {1} ({2})', { 0: account.login, 1: account.origin, 2: via })
        : say('Signed in on {0} ({1})', { 0: account.origin, 1: via })
    })
    .join(' · ')
}

/** What a token service without a CLI (Bitbucket, Azure DevOps) reads back from its host. */
interface TokenSummary {
  source: 'saved' | 'environment' | null
  login: string | null
  state: 'unchecked' | 'ok' | 'failed'
  error?: string
  saved?: ForgeServiceAccount[]
}

/** A token service's row: who it is connected as and where the token comes from, or how to connect. */
export function tokenHeadline(
  say: Say,
  summary: TokenSummary | null,
  failed: string | null,
  disconnected: string,
  shown: string | null,
): string {
  if (failed) return failed
  if (!summary) return say('Checking…')
  if (!summary.source) return say(disconnected)
  const several = summary.saved && summary.saved.length > 1 ? summary.saved : null
  if (summary.state === 'failed' && !several) return summary.error ?? say('Could not connect')
  const via = summary.source === 'saved' ? say('saved on this host') : say('from the environment')
  const who = several
    ? several.map((account) => account.login ?? account.name ?? say('Unknown account')).join(', ')
    : (summary.login ?? shown)
  return who ? say('Connected as {0} ({1})', { 0: who, 1: via }) : say('Connected ({0})', { 0: via })
}

/**
 * The accounts a repository may use on its server: each enabled saved token and each working GitHub CLI sign-in, with
 * the one in use. Offered only when there is a real choice.
 */
export function repositoryAccountChoices(
  say: Say,
  report: ForgeAccessReport | null,
  summary: ForgeConnectionSummary | null,
): { options: { value: string; label: string }[]; chosen: string } {
  if (!report?.origin || !summary) return { options: [], chosen: '' }
  const options = [
    ...summary.saved
      .filter((connection) => connection.origin === report.origin && connection.enabled)
      .map((connection) => ({
        value: connection.id,
        label: say('Saved token for {0}', { 0: connection.login ?? connection.origin }),
      })),
    ...summary.accounts
      .filter((account) => account.host === report.origin && account.state === 'ok')
      .map((account) => ({
        value: `cli:${account.login}`,
        label: say('GitHub CLI account {0}', { 0: account.login }),
      })),
  ]
  const chosen =
    report.account.connectionId ??
    (report.account.source === 'cli' && report.account.login ? `cli:${report.account.login}` : '')
  return { options, chosen }
}

/** Where a repository's live updates come from, or what is missing. */
export function liveRepoText(say: Say, repo: LivePullRequestRepo, ago: (at: number) => string): string {
  const via = repo.source === 'app' ? say('Live via the Ramu GitHub App') : say('Live via a webhook')
  if (repo.state === 'live')
    return repo.lastDelivery ? `${via} · ${say('last update {0}', { 0: ago(repo.lastDelivery) })}` : via
  if (repo.app === 'no-access') return say('Your GitHub account here cannot read it')
  if (repo.state === 'problem' && repo.problem) return say(LIVE_PROBLEMS[repo.problem])
  return say('Adding…')
}

const LIVE_PROBLEMS: Readonly<Record<NonNullable<LivePullRequestRepo['problem']>, string>> = {
  'needs-admin': 'Needs admin rights on the repository to add its webhook',
  'no-address': 'GitHub cannot reach this computer yet',
  failed: 'GitHub refused the webhook; Ramu tries again later',
}

const LIVE_CONNECTION: Readonly<Record<LivePullRequestStatus['app'], string | null>> = {
  off: null,
  connected: null,
  connecting: 'Connecting to Ramu Link for the GitHub App’s updates…',
  'signed-out': 'Sign in to your Ramu account to get the GitHub App’s updates.',
  unavailable: 'Ramu Link cannot be reached right now; Ramu keeps trying.',
}

/** What the live updates are waiting on, when they are on and something is. */
export function liveConnectionText(say: Say, status: LivePullRequestStatus): string | null {
  const text = status.enabled ? LIVE_CONNECTION[status.app] : null
  return text ? say(text) : null
}
