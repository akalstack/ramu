import { splitHiddenContext, withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import type { TrackedIssue } from '@ramu/shared/issues'
import type { Project } from '@ramu/shared/types'

/** Asked of the agent when a thread starts with a plan first: the brief stays the person's, the line only adds order. */
export const PLAN_FIRST_LINE = 'Plan first: write the plan and wait for my go-ahead before changing anything.'

/** The brief with the plan-first line after what the person would type, ahead of the hidden context. */
export function planFirstPrompt(prompt: string): string {
  const { typed, hidden } = splitHiddenContext(prompt)
  return withHiddenContext(`${typed}\n\n${PLAN_FIRST_LINE}`, hidden)
}

/** The brief as one readable text: the line that is typed, then the issue's text the agent also reads. */
export function briefText(prompt: string): string {
  const { typed, hidden } = splitHiddenContext(prompt)
  return hidden ? `${typed}\n\n${hidden}` : typed
}

/**
 * What a forge issue's repository is (`owner/repo` from `owner/repo#12`), for cloning it as a project; null for a
 * tracker with no repository (Jira, Linear).
 */
export function issueRepository(issue: Pick<TrackedIssue, 'tracker' | 'key'>): string | null {
  if (issue.tracker !== 'github' && issue.tracker !== 'gitlab') return null
  const at = issue.key.lastIndexOf('#')
  return at > 0 ? issue.key.slice(0, at) : null
}

/**
 * Where Start thread goes: the issue's own project, else the host's first; `others` are the host's remaining projects
 * for the menu. `home` is null on a host with no project.
 */
export function startTarget(projectId: string | null, projects: readonly Pick<Project, 'id' | 'name'>[]) {
  const home = projects.find((entry) => entry.id === projectId) ?? projects[0] ?? null
  return { home, others: projects.filter((entry) => entry.id !== home?.id) }
}

/** The thread an issue's action opens: one still being worked on before a finished one. */
export function startedThread<T extends { taskId: string }>(
  threads: readonly T[],
  done: (taskId: string) => boolean,
): T | undefined {
  return threads.find((thread) => !done(thread.taskId)) ?? threads[0]
}
