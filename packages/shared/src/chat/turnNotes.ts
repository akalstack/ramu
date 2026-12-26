import { asksPerson } from '@ramu/shared/chat/hiddenTurnFold'
import { stripMemoryMarks } from '@ramu/shared/chat/memoryUse'
import { replyPreview } from '@ramu/shared/chat/replyPreview'

/**
 * What the agent writes between its calls ("The bottom of the sidebar is free. Drawing it now.") is a note on work in
 * progress, not an answer. These rules say which replies are notes and which older steps of a running turn fold, the
 * same on the desktop and the phone; each app draws them its own way.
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

/**
 * A reply that shows something to read or open: a table, a code block, a picture, or a link to a page, a thread or a
 * file. A link to a line of code only says where the agent is working.
 */
const holdsResult = (text: string): boolean =>
  /^\s*(```|~~~)/m.test(text) ||
  /^\s*\|?[ :-]*-{3,}[ :-]*\|[ :|-]*$/m.test(text) ||
  /!\[[^\]]*\]\(/.test(text) ||
  /https?:\/\/|\bramu-[a-z]+:/.test(text) ||
  [...text.matchAll(/\[[^\]]*\]\(<?([^)>]+)>?\)/g)].some(
    ([, target]) => !/(:\d+(:\d+)?|#L\d+\S*)$/.test(target!.trim()),
  )

/** A reply that asks the person something or shows them a result is for them, so it is never quieted, folded or made a row. */
export const isNote = <T>(item: T, is: StepKinds<T>): boolean =>
  is.reply(item) && !asksPerson(is.text(item)) && !holdsResult(is.text(item))

/**
 * With tool calls shown, the notes among the items of one part of a turn that read as rows of the work: those a call
 * followed. A reply still being written has none after it, so it stands as a reply until then. `held` are the rows
 * drawn when the reader left the end of the chat: until they are back no other note becomes one under them.
 */
export function noteRows<T>(items: readonly T[], is: StepKinds<T>, held?: (item: T) => boolean): Set<T> {
  const last = items.findLastIndex((item) => is.calls(item) > 0)
  return new Set(items.slice(0, Math.max(0, last)).filter((item) => isNote(item, is) && (!held || held(item))))
}

/** Longer than this, a note's row shows its opening and opens to the rest. */
const SHORT_NOTE = 180

/** A note as its row draws it: whole when it is short, else its opening, which opens to all of it. */
export function noteRow(text: string): { text: string; opening: string | null } {
  const words = stripMemoryMarks(text).trim()
  const long = words.length > SHORT_NOTE || words.includes('\n')
  return { text: words, opening: long ? replyPreview(words, 2 * SHORT_NOTE) : null }
}

/**
 * How a running turn's items read. A reply is known to be a note only once a call follows it, and the newest one stays
 * at full strength, so a reply is quieted when the next one begins after a call and never while it streams.
 * `from` is where the open steps begin: the third newest note, or `held` when the reader is away from the end, so
 * nothing they look at folds. What comes before it folds, except what each app keeps in view for the person.
 */
export function runningNotes<T>(items: readonly T[], is: StepKinds<T>, held?: number): { quiet: Set<T>; from: number } {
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
  const newest = starts.at(-1) ?? 0
  const quiet = new Set(items.slice(0, newest).filter((item) => isNote(item, is)))
  const from = starts.length >= OPEN_NOTES + FOLD_NOTES ? starts.at(-OPEN_NOTES)! : 0
  return { quiet, from: held === undefined ? from : Math.min(held, from) }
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
