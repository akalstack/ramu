// Routine templates: a routine ready to add in one click, from Ramu itself or an installed plugin. Adding one fills a
// routine in the project the person chooses, with their usual settings for new routines; nothing runs until it does.
import type { PluginTrust } from './plugins'
import type { AgentSettings } from './types/agent'
import type { RoutineInput, RoutineRule } from './types/routine'
import { NO_PROJECT } from './types/workspace'

export interface RoutineTemplate {
  /** `ramu/<id>` for Ramu's own, `<plugin>/<id>` for a plugin's. */
  id: string
  name: string
  description: string
  prompt: string
  rule: Extract<RoutineRule, { kind: 'daily' | 'weekly' }>
  readOnly: boolean
  /** Connectors its runs need signed in, by name. */
  connectors: string[]
  from: { kind: 'ramu' } | { kind: 'plugin'; name: string; trust: PluginTrust }
}

const WEEKDAYS = [1, 2, 3, 4, 5]

/** Ramu's own templates. */
export const BUILT_IN_ROUTINE_TEMPLATES: readonly RoutineTemplate[] = [
  {
    id: 'ramu/jira-worklog',
    name: 'Daily Jira worklog from my pull request activity',
    description:
      'Each weekday evening, drafts Jira worklogs from the pull requests you authored, reviewed or approved that day, and logs them once you confirm.',
    prompt: [
      'Draft my Jira worklogs for today from my pull request activity.',
      '1. Call pull_request_activity for today. Use each pull request’s issue keys; for one without a key, find its issue in Jira by its title with the Jira connector, or ask me.',
      '2. Estimate the time for each issue from what I did: the span between my first and last activity when I authored it, 15 to 30 minutes for a review or an approval. Round to 15 minutes and keep the day within 8 hours.',
      '3. Show me the drafted worklogs as a table (issue, pull request, what I did, time, a one-line comment) and ask me to confirm or change them. Never log work before I confirm.',
      '4. Once I confirm, add each worklog for today with the Jira connector’s tools, then tell me what was logged and anything that failed.',
      'If I had no pull request activity today, say so in one line and log nothing.',
    ].join('\n'),
    rule: { kind: 'weekly', time: '17:30', weekdays: WEEKDAYS },
    readOnly: false,
    connectors: ['jira'],
    from: { kind: 'ramu' },
  },
]

/** A template as a routine to save, in `projectId`, with the person's settings for new routines. */
export function templateRoutineInput(
  template: RoutineTemplate,
  settings: AgentSettings,
  timezone: string,
  projectId: string | null,
): RoutineInput {
  return {
    name: template.name,
    prompt: template.prompt,
    projectId: projectId ?? NO_PROJECT,
    workspaceId: null,
    timezone,
    rule: template.rule,
    missedPolicy: 'latest',
    settings,
    ...(template.readOnly ? { readOnly: true } : {}),
  }
}
