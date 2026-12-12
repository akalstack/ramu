import { cloneForContinuation, type ContinuationMatch, type ContinuationRepo } from './continuation'
import type { AgentProvider } from './types'

// Run on another host: New thread's host choice takes the same project there, cloning it when that host lacks it, so a
// thread runs on an SSH host or a VM with its own worktree, agent and commands. The person's device calls each host.

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

export type RunOnOutcome =
  | { kind: 'ready'; projectId: string; cloned: boolean }
  /** The agent the thread would run is not installed there; `installCommand` is that host's own way to add it. */
  | { kind: 'missing-provider'; provider: AgentProvider; installCommand: string | null; docsUrl: string | null }
  /** Nothing to clone from: the project has no remote, or several repositories. */
  | { kind: 'no-remote' }

/** A clone address from the repository a project names (`github.com/owner/repo`), for a source host that can't say. */
export function cloneSourceFromRepository(
  repository: string | null | undefined,
): Pick<ContinuationRepo, 'remoteUrl' | 'repoName'> | null {
  const match = /^([a-z0-9.-]+\.[a-z]{2,})\/(.+\/)?([\w.-]+)$/i.exec(repository ?? '')
  if (!match) return null
  return { remoteUrl: `https://${repository}.git`, repoName: match[3]! }
}

/**
 * Gets a project ready on `target`: checks the agent CLI there, then uses that host's checkout of the same repository,
 * or clones it into that host's projects folder with that host's own Git credentials.
 */
export async function prepareRunOn(
  invoke: Invoke,
  input: {
    from: string
    project: { id: string; repository?: string | null }
    target: string
    provider: AgentProvider
    cloneId: string
  },
): Promise<RunOnOutcome> {
  const status = (await invoke(input.target, 'providers.statusOf', input.provider).catch(() => null)) as {
    installed: boolean
    installCommand: string | null
    docsUrl?: string
  } | null
  // A host too old to answer is left to say so when the thread starts.
  if (status && !status.installed)
    return {
      kind: 'missing-provider',
      provider: input.provider,
      installCommand: status.installCommand,
      docsUrl: status.docsUrl ?? null,
    }
  const told = (await invoke(input.from, 'projects.cloneSource', input.project.id).catch(() => undefined)) as
    Pick<ContinuationRepo, 'remoteUrl' | 'repoName'> | null | undefined
  // The source host answered that there is nothing to clone; an older or unreachable one falls back to the repository.
  const source = told === undefined ? cloneSourceFromRepository(input.project.repository) : told
  if (!source) return { kind: 'no-remote' }
  const plan = (await invoke(input.target, 'threads.prepareContinuation', source)) as {
    match: ContinuationMatch | null
    parent: string
  }
  if (plan.match?.by === 'remote') return { kind: 'ready', projectId: plan.match.projectId, cloned: false }
  const project = await cloneForContinuation(invoke, input.target, source, plan.parent, input.cloneId)
  return { kind: 'ready', projectId: project.id, cloned: true }
}
