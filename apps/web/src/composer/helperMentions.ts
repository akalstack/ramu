import type { ProviderCatalog, SkillInfo } from '@ramu/shared/types'
import { modelHandle } from '@ramu/shared/chat/modelChoice'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import { skillHelperLabel } from '@ramu/shared/chat/skillHelper'

export interface HelperMention {
  id: string
  label: string
  description: string
  kind: 'Model' | 'Skill'
  insertion: string
}

type Translate = (text: string, values?: Record<string, string>) => string

/**
 * What `@` and a typed name can ask as a helper: the host's models by handle, then its skills by name, each narrowed by
 * `query`. A skill named like a model is left out, since the model's handle wins. Nothing before a letter is typed, so a
 * bare `@` still lists files first.
 */
export function helperMentions(
  query: string,
  catalogs: readonly ProviderCatalog[],
  skills: readonly SkillInfo[],
  translate: Translate,
): HelperMention[] {
  const wanted = query.trim().toLowerCase()
  if (!wanted) return []
  const models = catalogs.filter((catalog) => !catalog.error).flatMap((catalog) => catalog.models)
  const handles = new Set<string>()
  const modelChoices: HelperMention[] = []
  for (const model of models) {
    if (model.isLegacy) continue
    const handle = modelHandle(model)
    if (handles.has(handle)) continue
    handles.add(handle)
    const name = modelLabel(model).name
    if (!`${handle} ${name}`.toLowerCase().includes(wanted)) continue
    modelChoices.push({
      id: `model:${model.provider}:${model.id}`,
      label: `@${handle}`,
      description: name,
      kind: 'Model',
      insertion: `@${handle} `,
    })
  }
  const skillChoices = skills
    .filter((skill) => !handles.has(skill.name.toLowerCase()) && skill.name.toLowerCase().includes(wanted))
    .map((skill): HelperMention => ({
      id: `helper-skill:${skill.path}`,
      label: `@${skill.name}`,
      description: skillHelperLabel(skill, models, translate)
        ? translate('Runs as a helper on {0}', { 0: skillHelperLabel(skill, models, translate) })
        : translate('Runs as a helper on the thread’s model'),
      kind: 'Skill',
      insertion: `@${skill.name} `,
    }))
  return [...modelChoices, ...skillChoices]
}
