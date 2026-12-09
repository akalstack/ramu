// A skill named with `@name` runs as a helper: on the model and effort it names, or the asking thread's.
import type { AgentModel, AgentSettings, SkillHelper } from '@ramu/shared/types'
import { findModelByHandle } from '@ramu/shared/chat/modelChoice'

/** A skill a brief can name to run it as a helper, with the instructions the helper follows. */
export interface HelperSkill extends SkillHelper {
  name: string
  content: string
}

/** @ and a name at the start of a brief line: a model handle, or else an active skill's name. */
export const BRIEF_MENTION = /(?:^|\n)[ \t]*@([\w.:-]+)/

/** The skill a brief names on its first `@name` line; a model handle with that name wins, so the brief names a model. */
export function mentionedSkill(
  prompt: string,
  models: readonly AgentModel[],
  skillNamed: (name: string) => HelperSkill | null,
): { skill: HelperSkill; mention: string } | null {
  const mention = BRIEF_MENTION.exec(prompt)?.[1]
  if (!mention || findModelByHandle(models, mention)) return null
  const skill = skillNamed(mention.toLowerCase())
  return skill ? { skill, mention } : null
}

/**
 * The settings a skill's helper starts on: its model and effort, each left out following `base`, the asking thread's.
 * A model not signed in here, or an effort the model doesn't take, falls back the same way, and `note` says so.
 */
export function skillSettings(
  skill: SkillHelper,
  models: readonly AgentModel[],
  base: AgentSettings,
): { settings: AgentSettings; note?: string } {
  const notes: string[] = []
  let settings = base
  let model = models.find((entry) => entry.provider === base.provider && entry.id === base.model)
  if (skill.model) {
    const named = findModelByHandle(models, skill.model)
    if (!named) notes.push(`${skill.model} is not signed in on this host, so it runs on this thread's model.`)
    else {
      // Another provider signs in with its own login, which the project's identity picks when the thread starts.
      const { accountId: _accountId, ...rest } = base
      settings = {
        ...(named.provider === base.provider ? base : rest),
        provider: named.provider,
        model: named.id,
        effort: base.effort && named.efforts.includes(base.effort) ? base.effort : (named.defaultEffort ?? null),
      }
      model = named
    }
  }
  if (skill.effort) {
    if (!model || model.efforts.includes(skill.effort)) settings = { ...settings, effort: skill.effort }
    else
      notes.push(
        `${model.name || model.id} has no ${skill.effort} effort, so it runs at ${settings.effort ?? 'its default'}.`,
      )
  }
  return { settings, ...(notes.length ? { note: notes.join(' ') } : {}) }
}

/** A brief without the `@name` that named a skill, keeping the rest of that line. */
export function withoutMention(prompt: string, mention?: string): string {
  if (!mention) return prompt.trim()
  const escaped = mention.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return prompt.replace(new RegExp(`(^|\\n)([ \\t]*)@${escaped}(?![\\w.:-])[ \\t]*`), '$1$2').trim()
}

/** The brief a skill's helper starts with: the skill's instructions, then the rest of the brief without its `@name`. */
export function skillBrief(skill: HelperSkill, prompt: string, mention?: string): string {
  const rest = withoutMention(prompt, mention)
  const instructions = `Follow the skill "${skill.name}". Its instructions:\n\n${skill.content.trim()}`
  return rest ? `${instructions}\n\n---\n\nWhat you are asked:\n\n${rest}` : instructions
}
