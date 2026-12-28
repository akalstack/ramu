import { clipText } from '@ramu/shared/text'
import { NO_PROJECT, type AgentSessionInfo } from '@ramu/shared/types'
import type { Db } from '../db'
import { projectHandles } from './projectHandles'
import { threadChatApp } from './channelThreads'
import { contextEntries } from './chatContext'
import type { Workspace } from './workspace'

export interface AgentRepository {
  id: string
  name: string
}

/** Which repositories one agent's tools work on. */
export interface RepositoryReach {
  /** The thread's own repository; null in a project's conversation or a thread with none. */
  own: AgentRepository | null
  /** What a call that names none looks in: the thread's own repository, or those in the project's Context. */
  usual: readonly AgentRepository[]
  /** The repository an agent named, by its name, an alias or its id. */
  named(name: string): AgentRepository
  /** The identity a repository belongs to when it is kept apart from this thread; null for one within reach. */
  apart(id: string): { id: string; name: string } | null
  /** The one a change goes to: the one named, else the only usual one. */
  one(name?: string): AgentRepository
}

/** What a tool says of the input that names a repository. */
export const REPOSITORY_INPUT =
  "A repository by name, alias or id, as repository_list gives it. Without it: this thread's own repository, or in a project the one in its Context."

/** How identities bound what an agent reaches. */
export interface RepositoryRules {
  /** The identity a repository acts as (null for a conversation with none); null while there are fewer than two. */
  identityOf(projectId: string | null): { id: string; name: string } | null
  /** Whether the session's login may work for a repository's identity. */
  loginAllowed(projectId: string, session: AgentSessionInfo): boolean
}

/**
 * The repositories a session may name in its tools. Another employer's or client's stays apart: it is reached only from
 * a project the person gave it to, as Context, and only with a login of that identity.
 */
export function repositoryReach(
  db: Db,
  workspace: Workspace,
  rules: RepositoryRules,
  session: AgentSessionInfo,
): RepositoryReach {
  const projectId = workspace.projectIdOf(session.taskId)
  const projects = () => workspace.listProjects()
  const own = projectId === NO_PROJECT ? null : (projects().find(({ id }) => id === projectId) ?? null)
  const context = own
    ? []
    : contextEntries(db, session.taskId).flatMap((entry) =>
        entry.kind === 'repository' ? [{ id: entry.id, name: entry.name }] : [],
      )
  const usual = own ? [{ id: own.id, name: own.name }] : context.filter(({ id }) => rules.loginAllowed(id, session))
  const names = (list: readonly AgentRepository[]) => list.map(({ name }) => name).join(', ')

  const apart = (id: string) => {
    const identity = rules.identityOf(id)
    if (!identity || id === own?.id || context.some((entry) => entry.id === id)) return null
    const reached = new Set(
      own || !context.length
        ? [rules.identityOf(own?.id ?? null)?.id]
        : context.map((entry) => rules.identityOf(entry.id)?.id),
    )
    return reached.has(identity.id) ? null : identity
  }
  const checked = ({ id, name }: AgentRepository): AgentRepository => {
    if (id === own?.id) return { id, name }
    const identity = apart(id)
    if (identity)
      throw new Error(
        `${name} belongs to another identity (${identity.name}), which is kept apart from this thread. ${own ? `Work on it in a thread of ${name}.` : `The person can add ${name} to this project's Context to use it here.`}`,
      )
    if (!rules.loginAllowed(id, session))
      throw new Error(
        `This thread's login is not one of ${rules.identityOf(id)?.name ?? 'the identity'} that ${name} belongs to.`,
      )
    return { id, name }
  }

  const named = (name: string): AgentRepository => {
    if (threadChatApp(db, session.taskId)?.owner === false)
      throw new Error("A request from someone else in a chat app cannot open a repository's data.")
    const wanted = name.trim().toLowerCase()
    const all = projects()
    const byId = all.find(({ id }) => id === name.trim())
    if (byId) return checked(byId)
    // The name comes before an alias, and either before the folder or the remote's name.
    const levels: ((project: (typeof all)[number]) => readonly string[])[] = [
      (project) => [project.name],
      (project) => project.aliases ?? [],
      (project) => projectHandles(project, workspace.listRepositories(project.id)),
    ]
    for (const words of levels) {
      const found = all.filter((project) => words(project).some((word) => word.toLowerCase() === wanted))
      const given = found.filter(({ id }) => id === own?.id || context.some((entry) => entry.id === id))
      const fits = given.length ? given : found
      if (fits.length === 1) return checked(fits[0]!)
      if (fits.length > 1)
        throw new Error(
          `"${clipText(name, 80)}" could be ${fits.map((project) => `${project.name} (${project.id})`).join(', ')}. Give the id.`,
        )
    }
    const choices = usual.length ? ` Here: ${names(usual)}.` : ''
    throw new Error(`No repository here is named "${clipText(name, 80)}".${choices} repository_list lists them all.`)
  }

  return {
    own: own && { id: own.id, name: own.name },
    usual,
    named,
    apart,
    one(name) {
      if (name?.trim()) return named(name)
      if (usual.length === 1) return usual[0]!
      throw new Error(
        usual.length
          ? `Say which repository with repository: ${names(usual)}.`
          : 'This conversation has no repository of its own. Name one with repository; repository_list lists them.',
      )
    },
  }
}
