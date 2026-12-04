// The v1 to v2 conversion of custom agents. Ramu 1.x kept saved agent recipes on the host; 2.0 has none, so each one
// becomes what it was used for, once, on the first start that finds them.
import { randomUUID } from 'node:crypto'
import { DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES, type AppPreferences, type ManagedSkill } from '@ramu/shared/types'
import type { LearningService } from '../memory/learning'
import { READ_ONLY_SKILL_NOTE, skillName } from '../plugins/folder'
import type { Workspace } from '../workspace/workspace'

const KEY = 'custom-agents'
const PLUGINS_KEY = 'plugins:v1'

/** A custom agent as 1.x saved it. */
interface CustomAgent {
  id: string
  name: string
  description: string
  instructions: string
  model: unknown
  readOnly: boolean
}

/** The 1.x starters that `Review before pull requests` replaces, as Ramu added them. */
const REVIEW_STARTERS: Omit<CustomAgent, 'id' | 'model'>[] = [
  {
    name: 'second-opinion',
    description: 'Gives an independent second look at a plan or a change.',
    instructions:
      'Give an independent second opinion on the current plan or the latest changes. Look for wrong assumptions, missed cases, simpler approaches and anything that could break for people using it. Lead with what you would change and why, then what looks right. Do not repeat what the lead already said.',
    readOnly: true,
  },
  {
    name: 'simplifier',
    description: 'Finds ways to make a change smaller and simpler.',
    instructions:
      'Read the latest changes and point out what could be simpler: duplicated code, abstractions nothing needs, dead code, long functions, and existing helpers the change could reuse. Suggest concrete edits with file paths, most valuable first. Leave style-only changes out.',
    readOnly: true,
  },
]

interface SavedPlugins {
  plugins?: { parts: { skills: string[]; agents?: string[] } }[]
}

const untouchedReviewStarter = (agent: CustomAgent) =>
  !agent.model &&
  REVIEW_STARTERS.some(
    (starter) =>
      starter.name === agent.name &&
      starter.description === agent.description &&
      starter.instructions === agent.instructions &&
      starter.readOnly === agent.readOnly,
  )

/**
 * Turns the host's saved custom agents into skills and Review before pull requests, then deletes them so it never runs
 * again. Absent or already converted state does nothing.
 */
export function convertCustomAgents(
  host: Pick<Workspace, 'getAppState' | 'setAppState'>,
  skills: Pick<LearningService, 'skills' | 'write'>,
): void {
  const saved = host.getAppState<CustomAgent[] | null>(KEY, null)
  if (!saved) return
  const plugins = host.getAppState<SavedPlugins | null>(PLUGINS_KEY, null)
  let review = false
  let pluginsChanged = false
  for (const [index, agent] of saved.entries()) {
    if (untouchedReviewStarter(agent)) {
      review = true
      continue
    }
    const name = skillName(agent.name) || `agent-${index + 1}`
    if (skills.skills().some((skill) => skill.name === name && skill.projectId === null)) continue
    const now = Date.now()
    const skill: ManagedSkill = {
      id: randomUUID(),
      projectId: null,
      name,
      description: agent.description.trim() || name,
      content: agent.readOnly ? `${agent.instructions.trim()}\n\n${READ_ONLY_SKILL_NOTE}` : agent.instructions.trim(),
      pinned: true,
      status: 'active',
      revision: 1,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null,
      useCount: 0,
      sourceSessionId: '',
      sourceSeq: 0,
      changedBy: 'user',
    }
    skills.write(skill)
    // A plugin's agent becomes one of the plugin's skills, so its next update replaces it instead of clashing with it.
    for (const plugin of plugins?.plugins ?? [])
      if (plugin.parts.agents?.includes(agent.id)) {
        plugin.parts.skills.push(skill.id)
        pluginsChanged = true
      }
  }
  if (pluginsChanged) host.setAppState(PLUGINS_KEY, plugins)
  if (review) {
    const preferences = host.getAppState<Partial<AppPreferences>>('app-preferences', {})
    host.setAppState('app-preferences', {
      ...preferences,
      pullRequestReview: {
        ...DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES,
        ...preferences.pullRequestReview,
        enabled: true,
      },
    })
  }
  host.setAppState(KEY, null)
}
