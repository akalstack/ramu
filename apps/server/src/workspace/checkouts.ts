// Connecting a repository already cloned on this host to a project, so a pull request in no project need not be cloned
// a second time.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { NO_PROJECT, type Project, type Repository } from '@ramu/shared/types'
import type { FoundCheckout } from '@ramu/shared/workspace/hostFolders'
import type { HostFolders } from '../remote/hostFolders'
import { forgeRemoteOf } from './forge/github'
import type { Workspace } from './workspace'

/** The most folders whose checkouts are looked at; a repository elsewhere is chosen by hand. */
const MAX_PARENTS = 24

/** `owner/repo` on a Git host, such as `github.com`. */
export interface WantedRepository {
  repository: string
  origin: string
}

/**
 * Pull requests follow a checkout's publish remote, so that is the one that counts: a fork that only has the
 * repository as another remote would be connected and still not show them.
 */
async function isCheckoutOf(root: string, wanted: WantedRepository): Promise<boolean> {
  const remote = await forgeRemoteOf(root)
  return (
    !!remote &&
    remote.origin === wanted.origin.toLowerCase() &&
    `${remote.owner}/${remote.repo}`.toLowerCase() === wanted.repository.toLowerCase()
  )
}

/** The project with this repository, or the one whose folder holds it, which a checkout there joins. */
function projectFor(workspace: Workspace, root: string): Project | undefined {
  return (
    workspace
      .listProjects()
      .find(
        (project) =>
          project.id !== NO_PROJECT && workspace.listRepositories(project.id).some((repo) => repo.root === root),
      ) ?? workspace.projectHolding(root)
  )
}

/**
 * Checkouts of a repository beside this host's projects, inside its project folders and where new projects go. Only a
 * checkout whose Git config names the repository is asked for its remote, so a folder of hundreds stays quick.
 */
export async function findCheckouts(
  workspace: Workspace,
  folders: Pick<HostFolders, 'list'>,
  wanted: WantedRepository,
): Promise<FoundCheckout[]> {
  const parents = new Set([workspace.newProjectParent()])
  for (const project of workspace.listProjects()) {
    if (project.root && !existsSync(join(project.root, '.git'))) parents.add(project.root)
    for (const repo of workspace.listRepositories(project.id)) parents.add(dirname(repo.root))
  }
  const name = wanted.repository.slice(wanted.repository.indexOf('/') + 1).toLowerCase()
  const found = new Map<string, FoundCheckout>()
  for (const parent of [...parents].slice(0, MAX_PARENTS)) {
    // A folder that is gone, or outside the browse roots, has nothing to offer.
    const listing = await folders.list(parent).catch(() => null)
    for (const folder of listing?.folders ?? []) {
      if (!folder.repo || found.has(folder.path)) continue
      // A linked worktree keeps `.git` as a file, which does not read here: its main checkout is the one to connect.
      const config = await readFile(join(folder.path, '.git', 'config'), 'utf8').catch(() => '')
      if (!config.toLowerCase().includes(name) || !(await isCheckoutOf(folder.path, wanted))) continue
      const project = projectFor(workspace, folder.path)
      found.set(folder.path, { path: folder.path, ...(project ? { project: project.name } : {}) })
    }
  }
  return [...found.values()]
}

/**
 * Connects a checkout to the project that has it, the project whose folder holds it, or a project of its own. Refused
 * when it is not a checkout of the repository asked for, so a pull request is never tied to the wrong one.
 */
export async function connectCheckout(
  workspace: Workspace,
  folders: Pick<HostFolders, 'inspect'>,
  path: string,
  wanted: WantedRepository,
): Promise<{ project: Project; repository: Repository }> {
  const inspected = await workspace.inspectFolder(await folders.inspect(path))
  if (inspected.kind !== 'repo') throw new Error(`${inspected.root} is not a Git repository.`)
  const root = await folders.inspect(inspected.root)
  if (!(await isCheckoutOf(root, wanted)))
    throw new Error(
      `${root} does not push to ${wanted.repository}. Choose a clone of that repository, or clone it as a project.`,
    )
  const project = projectFor(workspace, root)
  if (project) return { project, repository: await workspace.addRepository(project.id, root) }
  const added = await workspace.addProjectFromFolder(root)
  const repository = added.repositories.find((repo) => repo.root === root)
  if (!repository) throw new Error(`${root} could not be added as a project.`)
  return { project: added.project, repository }
}
