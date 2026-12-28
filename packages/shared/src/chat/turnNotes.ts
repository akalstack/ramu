import { asksPerson } from '@ramu/shared/chat/hiddenTurnFold'

/**
 * What the agent writes between its calls ("The bottom of the sidebar is free. Drawing it now.") is a note on work in
 * progress. It is written for the person, so it reads in the full text colour like any reply. These rules say which
 * replies are notes and which older steps of a running turn fold, the same on the desktop and the phone. Only the note
 * a turn was cut off on is drawn quieter, so it is not taken for an answer.
 */
export interface StepKinds<T> {
  /** A reply the agent wrote, whether it turns out to be a note or the answer. */
  reply: (item: T) => boolean
  text: (item: T) => string
  /** How many calls the item stands for; 0 for anything that is not a call. */
  calls: (item: T) => number
}

/** How many of a running turn's newest notes stay open, each with the steps after it. */
const OPEN_NOTES = 3

/** Fewer older notes than this stay open too: a line saying one step is folded takes the room the step would. */
const FOLD_NOTES = 2

/** A reply that asks the person something is for them, so it is never folded or quieted as a note. */
export const isNote = <T>(item: T, is: StepKinds<T>): boolean => is.reply(item) && !asksPerson(is.text(item))

/**
 * Where a running turn's open steps begin: the third newest note, or `held` when the reader is away from the end, so
 * nothing they look at folds. What comes before it folds, except what each app keeps in view for the person.
 */
export function openNotesFrom<T>(items: readonly T[], is: StepKinds<T>, held?: number): number {
  // Where each stretch of replies with no call between them begins.
  const starts: number[] = []
  let called = true
  items.forEach((item, index) => {
    if (is.calls(item) > 0) called = true
    else if (is.reply(item)) {
      if (called) starts.push(index)
      called = false
    }
  })
  const from = starts.length >= OPEN_NOTES + FOLD_NOTES ? starts.at(-OPEN_NOTES)! : 0
  return held === undefined ? from : Math.min(held, from)
}

/** Whether a turn's last reply is its answer: with a call after it, or no reply at all, the turn ended mid-work. */
export function answered<T>(items: readonly T[], is: StepKinds<T>): boolean {
  const last = items.findLastIndex(is.reply)
  return last >= 0 && !items.slice(last + 1).some((item) => is.calls(item) > 0)
}

/** How many steps a fold holds: its notes and its calls. */
export const stepCount = <T>(items: readonly T[], is: StepKinds<T>): number =>
  items.reduce((count, item) => count + (is.reply(item) ? 1 : is.calls(item)), 0)

export const earlierStepsLabel = (steps: number, say: (text: string, values?: Record<string, string>) => string) =>
  steps === 1 ? say('1 earlier step') : say('{0} earlier steps', { 0: String(steps) })
