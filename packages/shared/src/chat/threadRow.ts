// What a thread's row says on a card, the same on the desktop and the phone: the heading line above it, the place
// line under its title (project, then what it runs on) and the branch only while the work is not delivered.
import type { AgentProvider, ReasoningEffort, ReportDelivery, ThreadReportOrigin } from '../types'
import { NO_PROJECT } from '../types'
import { threadModelWords } from './threadCard'

type Say = (text: string, values?: Record<string, string>) => string

/** The heading above a report's thread row, one phrase per way it ended. */
export function reportHeading(report: Pick<ThreadReportOrigin, 'outcome' | 'midWork' | 'unconfirmed'>): string {
  if (report.unconfirmed) return 'Thread status unconfirmed'
  if (report.midWork) return 'Thread stopped mid-work'
  switch (report.outcome) {
    case 'completed':
      return 'Thread finished'
    case 'needs-input':
      return 'Thread needs you'
    case 'failed':
      return 'Thread failed'
    case 'interrupted':
      return 'Thread interrupted'
    case 'cancelled':
      return 'Thread stopped'
  }
}

/** The heading above the threads an agent started or the chat follows. */
export function startedHeading(count: number, followed: boolean): { text: string; values?: Record<string, string> } {
  if (count === 1) return { text: followed ? 'Following a thread' : 'Started a thread' }
  return { text: followed ? 'Following {0} threads' : 'Started {0} threads', values: { 0: String(count) } }
}

/**
 * Whether a thread's row names its project. A chat has no project of its own, so it always does; in a project's own
 * thread the project is left out when the row's thread is in that same project.
 */
export function projectShown(
  project: { id?: string | null; name?: string | null },
  here?: { projectId?: string | null } | null,
): boolean {
  if (!project.name) return false
  const same = !!here?.projectId && here.projectId !== NO_PROJECT && !!project.id && here.projectId === project.id
  return !same
}

export interface ThreadPlace {
  /** The project's name, for the icon and name; absent where it is left out or unknown. */
  project?: string
  provider?: AgentProvider
  /** The model and effort, or the provider's own name where no model is known. */
  model?: string
  /** A login the agent named, where shown. */
  login?: string
  host?: string
  /** Where the work is, only while it is not delivered. */
  branch?: string
}

/** The place line's parts, in the one order every thread card shows them. */
export function threadPlace(
  input: {
    name: string
    project?: { id?: string | null; name?: string | null }
    here?: { projectId?: string | null } | null
    provider?: AgentProvider
    model?: string
    effort?: ReasoningEffort | null
    login?: string
    host?: string
    branch?: string
    delivery?: ReportDelivery | null
  },
  say: Say,
): ThreadPlace {
  const model = input.provider || input.model ? threadModelWords({ ...input, provider: input.provider }, say) : ''
  const delivered = input.delivery === 'landed' || input.delivery === 'pull-request'
  return {
    ...(input.project && projectShown(input.project, input.here) ? { project: input.project.name! } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(model ? { model } : {}),
    ...(input.login ? { login: input.login } : {}),
    ...(input.host ? { host: input.host } : {}),
    ...(input.branch && !delivered ? { branch: input.branch } : {}),
  }
}
