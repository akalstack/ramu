// The permissions Ramu needs on each hosting service, what stops working without each one, and how a read the token
// was refused becomes a note that names the missing permission instead of an empty list. The setup screens list the
// same table, so the token a person makes once already has everything.
import { BITBUCKET_TOKEN_LINK, azureTokenLink, gitlabTokenLink } from './forgeTokenLinks'
import { githubTokenLink } from './githubTokenLink'
import type { ForgeFeature, ForgeProblem, ForgeService } from './types'

export interface ForgeScope {
  /** The scope or permission as the service's token page names it. */
  scope: string
  /** What Ramu reads or does with it. */
  features: readonly ForgeFeature[]
  /** Without it Ramu cannot work with the service at all, rather than losing one list or action. */
  required?: boolean
}

/** Each service's scopes in the order its token page lists them. */
export const FORGE_SCOPES: Readonly<Record<ForgeService, readonly ForgeScope[]>> = {
  github: [
    {
      scope: 'repo',
      required: true,
      features: [
        'pull-requests',
        'comments',
        'people',
        'labels',
        'milestones',
        'merge-options',
        'checks',
        'check-logs',
        'rerun-checks',
        'issues',
        'push',
      ],
    },
    { scope: 'read:org', features: ['teams'] },
    { scope: 'workflow', features: ['workflows'] },
  ],
  gitlab: [
    {
      scope: 'api',
      required: true,
      features: [
        'account',
        'pull-requests',
        'comments',
        'people',
        'labels',
        'milestones',
        'merge-options',
        'checks',
        'check-logs',
        'rerun-checks',
        'issues',
        'push',
      ],
    },
  ],
  bitbucket: [
    { scope: 'read:user:bitbucket', required: true, features: ['account'] },
    { scope: 'read:repository:bitbucket', required: true, features: ['repositories'] },
    { scope: 'write:repository:bitbucket', features: ['push'] },
    {
      scope: 'read:pullrequest:bitbucket',
      required: true,
      features: ['pull-requests', 'comments', 'default-reviewers', 'merge-options'],
    },
    { scope: 'write:pullrequest:bitbucket', features: ['write-pull-requests'] },
    { scope: 'read:workspace:bitbucket', features: ['people'] },
    { scope: 'read:pipeline:bitbucket', features: ['checks', 'check-logs'] },
    { scope: 'write:pipeline:bitbucket', features: ['rerun-checks'] },
    { scope: 'read:issue:bitbucket', features: ['issues'] },
  ],
  azure: [
    {
      scope: 'Code (Read & write)',
      required: true,
      features: ['repositories', 'pull-requests', 'write-pull-requests', 'comments', 'labels', 'merge-options', 'push'],
    },
    { scope: 'Build (Read & execute)', features: ['checks', 'check-logs', 'rerun-checks'] },
    { scope: 'Project and Team (Read)', features: ['people'] },
    { scope: 'Identity (Read)', features: ['people-search'] },
    { scope: 'Work Items (Read)', features: ['issues'] },
  ],
}

/**
 * What each feature lets a person do, as English translation keys shared by the desktop and the phone. Read as "…
 * doesn't work without it".
 */
export const FORGE_FEATURE_TEXT: Readonly<Record<ForgeFeature, string>> = {
  account: 'Knowing who is signed in',
  repositories: 'Finding and cloning repositories',
  push: 'Pushing branches over HTTPS',
  'pull-requests': 'Listing and reading pull requests',
  'write-pull-requests': 'Opening, updating, reviewing and merging pull requests',
  comments: 'Reading and posting comments',
  people: 'Listing everyone who can review or be assigned',
  'people-search': 'Searching the directory for reviewers',
  teams: 'Asking teams to review',
  'default-reviewers': 'Suggesting the default reviewers',
  labels: 'Listing labels',
  milestones: 'Listing milestones',
  'merge-options': 'Seeing how a pull request can merge',
  checks: 'Showing checks',
  'check-logs': 'Reading failed check logs',
  'rerun-checks': 'Re-running failed checks',
  issues: 'Starting threads from issues',
  workflows: 'Adding or changing workflow files',
}

/** The service's name as people know it. */
export const FORGE_SERVICE_NAME: Readonly<Record<ForgeService, string>> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  azure: 'Azure DevOps',
}

/** The scope a feature needs on a service; the service's required scope when no entry names the feature. */
export function scopeFor(host: ForgeService, feature: ForgeFeature): string {
  const scopes = FORGE_SCOPES[host]
  return (scopes.find((entry) => entry.features.includes(feature)) ?? scopes[0]!).scope
}

/** What stops working without one scope, in the table's order. */
export function featuresOf(host: ForgeService, scope: string): readonly ForgeFeature[] {
  return FORGE_SCOPES[host].find((entry) => entry.scope === scope)?.features ?? []
}

/** Broader scopes that include narrower ones Ramu lists, so a token holding the broader one is not told it lacks them. */
const IMPLIED: Partial<Record<ForgeService, Readonly<Record<string, readonly string[]>>>> = {
  github: { 'write:org': ['read:org'], 'admin:org': ['read:org'] },
  bitbucket: {
    'write:repository:bitbucket': ['read:repository:bitbucket'],
    'write:pullrequest:bitbucket': ['read:pullrequest:bitbucket'],
    'write:pipeline:bitbucket': ['read:pipeline:bitbucket'],
    'admin:workspace:bitbucket': ['read:workspace:bitbucket'],
  },
}

/**
 * The scopes Ramu uses that a token with `granted` lacks, in the table's order. Empty when the service did not say
 * what the token holds (`granted` empty), so an unknown token is never reported as missing everything.
 */
export function missingScopes(host: ForgeService, granted: readonly string[]): string[] {
  if (!granted.length) return []
  const held = new Set(granted.flatMap((scope) => [scope, ...(IMPLIED[host]?.[scope] ?? [])]))
  return FORGE_SCOPES[host].map((entry) => entry.scope).filter((scope) => !held.has(scope))
}

/**
 * Where a new token is made: GitHub's form with Ramu's permissions chosen, GitLab's with `api`, Atlassian's API token
 * page, or the Azure DevOps organization's tokens page. `origin` is the GitHub or GitLab server, or the Azure DevOps
 * organization.
 */
export function forgeTokenPage(host: ForgeService, origin?: string): string | null {
  if (host === 'github') return githubTokenLink(origin || 'github.com')
  if (host === 'gitlab') return gitlabTokenLink(origin || 'gitlab.com')
  if (host === 'bitbucket') return BITBUCKET_TOKEN_LINK
  return origin ? azureTokenLink(origin) : null
}

/** The note a problem shows, as an English translation key and its values, for the desktop and the phone alike. */
export function forgeProblemText(problem: ForgeProblem): { title: string; values: Record<string, string> } {
  const host = FORGE_SERVICE_NAME[problem.host]
  if (problem.kind === 'unavailable') return { title: 'Couldn’t load', values: { host } }
  if (problem.what === 'people' && problem.place)
    return {
      title: 'Can’t list everyone in {place}: your {host} token is missing {scope}',
      values: { host, scope: problem.scope, place: problem.place },
    }
  return { title: 'Your {host} token is missing {scope}', values: { host, scope: problem.scope } }
}

/** The problem with one feature's read, a missing permission before a failure to retry; null when it arrived. */
export function problemOf(problems: readonly ForgeProblem[] | undefined, what: ForgeFeature): ForgeProblem | null {
  const matching = (problems ?? []).filter((problem) => problem.what === what)
  return matching.find((problem) => problem.kind === 'missing-permission') ?? matching[0] ?? null
}
