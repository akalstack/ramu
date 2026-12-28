// No React Native in here, so it runs under node --test.
import { systemErrorKind } from '@ramu/shared/systemErrors'

/** A model reaches the phone's viewer as text inside its page, which takes several times its size in memory. */
const MAX_PHONE_MODEL_BYTES = 30 * 1024 * 1024

/** Refuses a model the phone has no room to draw before any of it is fetched. */
export function checkModelSize(size: number): void {
  if (size > MAX_PHONE_MODEL_BYTES)
    throw new Error(`Models larger than ${MAX_PHONE_MODEL_BYTES / 1024 / 1024} MB cannot be previewed.`)
}

/** Why the viewer has no model to show, in English and translated where drawn. */
export const modelProblem = (error: unknown): string =>
  systemErrorKind(error) === 'tooLarge'
    ? 'This model is too large to show on the phone. Open it on the computer.'
    : 'Connect to this host to open the model.'
