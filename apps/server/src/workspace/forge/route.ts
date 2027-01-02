// Picks the adapter for a checkout from its publish remote, so callers never branch on the hosting service.
import { forgeKind, publicServiceHost, serviceOfLink, type ForgeKind } from '@ramu/shared/forgeHosts'
import { FORGE_NAMES } from '@ramu/shared/pullRequests'
import { forgeAdapter, type ForgeAdapter } from './adapter'
import { forgeRemoteOf } from './github'
// Registers GitHub's adapter; the other services' modules register their own.
import './githubAdapter'
import { gitlabProjectOf, knownGitlabHosts } from './gitlab'
import { bitbucketRepositoryOf } from './bitbucket'
import { azureRepositoryOf } from './azure'

/** The service an origin belongs to, recognising self-managed GitLab servers the person has signed in to. */
export async function kindOfOrigin(origin: string): Promise<ForgeKind> {
  // GitLab's own sign-ins are read (which can start `glab`) only for a server its address does not settle.
  const known = forgeKind(origin)
  if (known !== 'github' || /^github\.com(?::\d+)?$/i.test(origin)) return known
  return forgeKind(origin, await knownGitlabHosts())
}

/** The adapter for one origin. Every recognised service has one; anything else keeps GitHub's answers. */
export async function adapterForOrigin(origin: string | undefined): Promise<ForgeAdapter> {
  return forgeAdapter(origin ? await kindOfOrigin(origin) : 'github')
}

async function originOf(cwd: string): Promise<string | undefined> {
  const remote =
    (await forgeRemoteOf(cwd)) ??
    (await gitlabProjectOf(cwd)) ??
    ((await bitbucketRepositoryOf(cwd)) ? { origin: 'bitbucket.org' } : null) ??
    ((await azureRepositoryOf(cwd)) ? { origin: 'dev.azure.com' } : null)
  return remote?.origin
}

/** The adapter for a checkout, from its publish remote. A checkout without a remote keeps GitHub's answers. */
export async function adapterFor(cwd: string): Promise<ForgeAdapter> {
  return adapterForOrigin(await originOf(cwd))
}

/**
 * The adapter for a call about the pull request `url` names, run from `cwd`. Services other than GitHub read only the
 * number from a link, so one from elsewhere would read or change whatever has that number here: it is refused.
 */
export async function adapterForLink(cwd: string, url: string | null | undefined): Promise<ForgeAdapter> {
  const origin = await originOf(cwd)
  const adapter = await adapterForOrigin(origin)
  const service = url ? serviceOfLink(url) : null
  if (!url || !service || !origin) return adapter
  if (service !== adapter.id)
    throw new Error(`That pull request is on ${FORGE_NAMES[service]}, and this repository is not.`)
  // Azure DevOps answers under several names; its organizations are all on one service.
  if (service !== 'azure' && !(await sameServer(origin, new URL(url).host.toLowerCase())))
    throw new Error(`That pull request is not on ${origin}.`)
  return adapter
}

/** Whether a link's server is a remote's. A self-managed server may answer Git under another name than its pages. */
async function sameServer(origin: string, link: string): Promise<boolean> {
  const bare = (host: string) => host.replace(/:\d+$/, '')
  if (bare(origin) === bare(link)) return true
  if (publicServiceHost(bare(origin)) || publicServiceHost(bare(link))) return false
  const known = await knownGitlabHosts()
  return !known.has(link) && !known.has(bare(link))
}
