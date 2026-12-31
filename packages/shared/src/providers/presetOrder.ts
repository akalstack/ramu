import type { ModelPreferences, ModelSet, ModelStep, ReasoningEffort } from '../types'
import { GENERATED_ORDER, LADDER, isGeneratedModelSet, modelClass } from './modelDefaults'

/**
 * How the main providers rank their own current models, strongest first, one line per level so that models of several
 * providers stand together. Read from their model pages in December 2026 (platform.claude.com/docs/en/about-claude/models,
 * developers.openai.com/api/docs/models, aistudio.google.com/docs/models), by description, page order and price.
 */
const KNOWN: RegExp[] = [
  /\b(fable|mythos|astra)\b|\bgemini\b.*\bcarbon\b/,
  /\bopus\b|\bgemini\b.*\b(neon|pro)\b/,
  /\b(sonnet|sol)\b|\bgemini\b.*\bhelium\b/,
  /\bterra\b|\bgemini\b.*(\bhydrogen\b|\bflash\b(?![- ]lite))/,
  /\b(haiku|luna)\b|\bgemini\b.*\bflash[- ]lite\b/,
]
/** Where a model outside the known ones goes, guessed from words in its name: light, standard, top. */
const GUESSED = [4, 2, 1] as const

/** The level a model stands at, 0 the strongest. */
function level(step: ModelStep): number {
  const name = `${step.model} ${step.name}`.toLowerCase()
  const known = KNOWN.findIndex((models) => models.test(name))
  return known >= 0 ? known : GUESSED[modelClass(step)]
}

/** The first version in a model's id, so that of two in one family the newer reads first: `gpt-6.3-astra` is 603. */
function version(step: ModelStep): number {
  const found = /(\d{1,2})(?:[.-](\d{1,2})(?!\d))?/.exec(step.model)
  return found ? Number(found[1]) * 100 + Number(found[2] ?? 0) : 0
}

const effortRank = (effort: ReasoningEffort | null) => (effort ? LADDER.indexOf(effort) : -1)

/**
 * A preset's steps as a list shows them. The automatic preset reads strongest first; one the person made or changed
 * keeps the order they gave it. Only for drawing a list: the saved steps stay as they are, since the first one is what
 * falls back in when a chosen step is gone, and a slider still runs from light to strong.
 */
export function listedSteps(set: ModelSet): ModelStep[] {
  if (!isGeneratedModelSet(set)) return set.steps
  return [...set.steps].sort(
    (a, b) =>
      level(a) - level(b) ||
      GENERATED_ORDER.indexOf(a.provider) - GENERATED_ORDER.indexOf(b.provider) ||
      version(b) - version(a) ||
      a.model.localeCompare(b.model) ||
      effortRank(b.effort) - effortRank(a.effort),
  )
}

/** Whether new threads start on this step, for its Default label. A model chosen on its own wins over every step. */
export const isDefaultStep = (
  preferences: Pick<ModelPreferences, 'defaultSetId' | 'defaultStepId' | 'defaultModel'>,
  setId: string,
  stepId: string,
): boolean => !preferences.defaultModel && preferences.defaultSetId === setId && preferences.defaultStepId === stepId
