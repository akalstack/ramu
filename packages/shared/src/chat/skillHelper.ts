// How a skill that runs as a helper (`@name`) is named in lists, pickers and the composer, the same on desktop and phone.
import type { AgentModel, ReasoningEffort, SkillHelper } from '../types'
import { findModelByHandle } from '@ramu/shared/chat/modelChoice'
import { helperModelLabel } from '@ramu/shared/chat/helperPresentation'

const EFFORTS: readonly ReasoningEffort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']

/**
 * The model and effort a skill runs on as a helper, as a helper's row names them ("Opus 5.5 · High"); empty when both
 * follow the asking thread. A model this host doesn't list is named by its handle.
 */
export function skillHelperLabel(
  helper: SkillHelper,
  models: readonly AgentModel[],
  translate?: (text: string, values?: Record<string, string>) => string,
): string {
  const named = helper.model ? findModelByHandle(models, helper.model) : undefined
  return helperModelLabel({ name: '', model: named?.id ?? helper.model, effort: helper.effort }, translate)
}

/** The efforts a skill's helper can pick: its model's, or every one a listed model takes when it follows the thread's. */
export function skillHelperEfforts(model: string | undefined, models: readonly AgentModel[]): ReasoningEffort[] {
  const named = model ? findModelByHandle(models, model) : undefined
  const offered = new Set(
    named ? named.efforts : models.filter((entry) => !entry.isLegacy).flatMap((entry) => entry.efforts),
  )
  return EFFORTS.filter((effort) => offered.has(effort))
}
