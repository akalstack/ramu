import type { AppPreferences, FallbackStep } from '@ramu/shared/types'

/** The agent features that change how many model tokens Ramu spends, as onboarding switches. */
export interface TokenChoices {
  toolSearch: boolean
  crossThreadRecall: boolean
  learning: boolean
  autoGoals: boolean
  advisor: boolean
  autoTitles: boolean
}

export type TokenFeature = keyof TokenChoices

/** Titles and help are translation keys. `saves` features lower token use when on; the rest raise it. */
export const TOKEN_FEATURES: { key: TokenFeature; title: string; help: string; cost: 'saves' | 'more' }[] = [
  {
    key: 'toolSearch',
    title: 'Load tools on demand',
    help: 'Optional Ramu tools stay out of the prompt until the agent asks for them.',
    cost: 'saves',
  },
  {
    key: 'crossThreadRecall',
    title: 'Recall past conversations',
    help: 'Agents can search your earlier threads for context.',
    cost: 'more',
  },
  {
    key: 'learning',
    title: 'Automatic learning',
    help: 'After a thread, a background review saves memory notes and reusable skills from it.',
    cost: 'more',
  },
  {
    key: 'autoGoals',
    title: 'Continue goals automatically',
    help: 'When a thread has a goal, the agent keeps going until it is met, up to a turn limit.',
    cost: 'more',
  },
  {
    key: 'advisor',
    title: 'Advisor',
    help: 'Agents can ask a second model to check a hard step before going on.',
    cost: 'more',
  },
  {
    key: 'autoTitles',
    title: 'Automatic thread titles',
    help: 'A small model names each new thread from its first message.',
    cost: 'more',
  },
]

/** Only the switch that saves tokens stays on. */
export const FEWEST_TOKENS: TokenChoices = {
  toolSearch: true,
  crossThreadRecall: false,
  learning: false,
  autoGoals: false,
  advisor: false,
  autoTitles: false,
}

export function tokenChoicesOf(preferences: AppPreferences): TokenChoices {
  return {
    toolSearch: preferences.intelligence.toolSearch,
    crossThreadRecall: preferences.intelligence.crossThreadRecall,
    learning: preferences.intelligence.learning !== 'off',
    autoGoals: preferences.goals.mode === 'auto',
    advisor: preferences.advisor.enabled && !!preferences.advisor.step,
    autoTitles: preferences.autoTitles,
  }
}

/**
 * Writes the choices back. Learning that already saved by itself keeps doing so, and turned on from off it asks first.
 * The advisor needs a model: one it had stays, else `advisorStep`; with neither it stays off.
 */
export function applyTokenChoices(
  preferences: AppPreferences,
  choices: TokenChoices,
  advisorStep: FallbackStep | null = null,
): AppPreferences {
  const learning = choices.learning
    ? preferences.intelligence.learning === 'off'
      ? 'review'
      : preferences.intelligence.learning
    : 'off'
  const step = preferences.advisor.step ?? (choices.advisor ? advisorStep : null)
  return {
    ...preferences,
    autoTitles: choices.autoTitles,
    goals: { ...preferences.goals, mode: choices.autoGoals ? 'auto' : 'manual' },
    advisor: { ...preferences.advisor, enabled: choices.advisor && !!step, step },
    intelligence: {
      ...preferences.intelligence,
      toolSearch: choices.toolSearch,
      crossThreadRecall: choices.crossThreadRecall,
      learning,
    },
  }
}

export const sameChoices = (a: TokenChoices, b: TokenChoices) => TOKEN_FEATURES.every(({ key }) => a[key] === b[key])
