// Setting a webhook routine up on GitHub for the person: Ramu already holds the account the project's repositories use,
// so it creates the repository webhook with the routine's address, secret and events, keeps it current when the
// address changes, and removes it with the routine.
import { githubEventsFor, type WebhookTrigger } from '@ramu/shared/webhooks'
import type { Routine } from '@ramu/shared/types'
import type { Workspace } from '../workspace/workspace'
import type { RoutineService } from './routines'
import {
  createRepoHook,
  deleteRepoHook,
  forgeRemoteOf,
  updateRepoHook,
  type RepoHook,
  type RepoHookConfig,
} from '../workspace/forge/github'
import { kindOfOrigin } from '../workspace/forge/route'

export interface GithubCalls {
  remoteOf: typeof forgeRemoteOf
  isGithub(origin: string): Promise<boolean>
  create: typeof createRepoHook
  update: typeof updateRepoHook
  remove: typeof deleteRepoHook
}
const realCalls: GithubCalls = {
  remoteOf: forgeRemoteOf,
  isGithub: async (origin) => (await kindOfOrigin(origin)) === 'github',
  create: createRepoHook,
  update: updateRepoHook,
  remove: deleteRepoHook,
}

/** A project's repositories whose remote is on GitHub, with their checkouts. */
export async function githubCheckouts(
  workspace: Workspace,
  projectId: string,
  github: Pick<GithubCalls, 'remoteOf' | 'isGithub'> = realCalls,
): Promise<{ repoId: string; name: string; slug: string; root: string }[]> {
  const found = await Promise.all(
    workspace.listRepositories(projectId).map(async (repo) => {
      const remote = await github.remoteOf(repo.root).catch(() => null)
      return remote && (await github.isGithub(remote.origin))
        ? { repoId: repo.id, name: repo.name, slug: `${remote.owner}/${remote.repo}`, root: repo.root }
        : null
    }),
  )
  return found.filter((entry) => entry !== null)
}

export class WebhookSetup {
  constructor(
    private readonly routines: RoutineService,
    private readonly workspace: Workspace,
    private readonly github: GithubCalls = realCalls,
  ) {}

  /** The routine project's repositories hosted on GitHub, to choose where the webhook goes. */
  githubRepos(id: string): Promise<{ repoId: string; name: string; slug: string }[]> {
    return this.projectRepos(this.routines.get(id).projectId)
  }

  /** A project's repositories hosted on GitHub, before any routine exists: what the editor needs to offer GitHub triggers. */
  async projectRepos(projectId: string): Promise<{ repoId: string; name: string; slug: string }[]> {
    return (await githubCheckouts(this.workspace, projectId, this.github)).map(({ root: _root, ...repo }) => repo)
  }

  /** GitHub must reach the address from the internet: an HTTPS address in front of this host. */
  private config(id: string): RepoHookConfig {
    const routine = this.routines.get(id)
    if (routine.rule.kind !== 'webhook') throw new Error('This routine does not start from webhooks')
    const { urls, secret } = this.routines.webhook(id)
    const url = urls.find((entry) => entry.url.startsWith('https://'))?.url
    if (!url)
      throw new Error(
        'GitHub cannot reach this host yet. Choose Anywhere under Settings → Hosts and phones → Reachable from (or run ramu tunnel quick), then try again.',
      )
    if (!secret) throw new Error('The routine has no secret to sign requests with.')
    return { url, secret, events: githubEventsFor(routine.rule as WebhookTrigger) }
  }

  async connectGithub(id: string, repoId: string): Promise<Routine> {
    const repo = this.workspace.listRepositories(this.routines.get(id).projectId).find((entry) => entry.id === repoId)
    if (!repo) throw new Error('That repository is not in the routine’s repository')
    const config = this.config(id)
    const old = this.routines.githubHook(id)
    if (old) await this.github.remove(repo.root, old).catch(() => {})
    const hook = await this.github.create(repo.root, config)
    this.routines.setGithubHook(id, { ...hook, repoId })
    return this.routines.get(id)
  }

  /** After a new address or secret, or an edit that changes which events matter. */
  async refresh(id: string): Promise<void> {
    const hook = this.routines.githubHook(id)
    const root = hook && this.rootOf(id, hook)
    if (hook && root) await this.github.update(root, hook, this.config(id))
  }

  /** Before a routine goes, its repository webhook goes too; a failure there never keeps the routine. */
  async beforeDelete(id: string): Promise<void> {
    const hook = this.routines.githubHook(id)
    const root = hook && this.rootOf(id, hook)
    if (hook && root) await this.github.remove(root, hook).catch(() => {})
  }

  private rootOf(id: string, hook: RepoHook & { repoId: string }): string | null {
    return (
      this.workspace.listRepositories(this.routines.get(id).projectId).find((entry) => entry.id === hook.repoId)
        ?.root ?? null
    )
  }
}
