/** Setup's steps, in the order it asks them. */
export const STEP_KINDS = ['agents', 'review', 'access', 'away'] as const
export type StepKind = (typeof STEP_KINDS)[number]

// Steps of a longer setup, by the step that now asks what they asked or comes after them, so progress saved on one of
// them resumes where that person was.
const FOLDED: Readonly<Record<string, StepKind>> = {
  mode: 'review',
  model: 'review',
  effort: 'review',
  limits: 'review',
  tokens: 'review',
  identities: 'away',
  reach: 'away',
  usage: 'away',
  project: 'away',
}

/** Where saved progress resumes: its step, or the step that took over an older one; the first step otherwise. */
export function stepIndex(saved: string): number {
  const [kind = ''] = saved.split(':')
  const at = STEP_KINDS.indexOf((FOLDED[kind] ?? kind) as StepKind)
  return Math.max(at, 0)
}
