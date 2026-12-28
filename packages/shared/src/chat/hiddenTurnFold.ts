import type { StepKinds } from '@ramu/shared/chat/turnNotes'

/** Whether a reply puts a question to the person: a line of its last paragraph ends in a question mark. */
export function asksPerson(text: string): boolean {
  const paragraph =
    text
      .trim()
      .split(/\n\s*\n/)
      .at(-1) ?? ''
  return paragraph.split('\n').some((line) => /\?[\s*_`"')\]]*$/.test(line.trimEnd()))
}

/**
 * With tool calls hidden, the replies the agent wrote between its calls ("I'll check the branch first") fold under the
 * turn's "Worked for" row with the work, and only the final answer shows after it, the same on the desktop and the
 * phone. Returns those notes, however the turn ended: one cut short keeps its last replies. Nothing folds while the turn
 * still runs (`openNotesFrom` decides then), in a turn that made no calls, or for a reply that asks the person something: that one stays visible where it was.
 * `items` is the whole turn in order, with its calls; the answer is the last run of replies.
 */
export function foldedNotes<T>(
  items: readonly T[],
  is: { reply: (item: T) => boolean; text: (item: T) => string; calls: (item: T) => boolean },
  finished: boolean,
): Set<T> {
  const notes = new Set<T>()
  if (!finished || !items.some(is.calls)) return notes
  const last = items.findLastIndex(is.reply)
  if (last < 0) return notes
  let start = last
  while (start > 0 && is.reply(items[start - 1]!)) start--
  for (const item of items.slice(0, start)) if (is.reply(item) && !asksPerson(is.text(item))) notes.add(item)
  return notes
}

/**
 * What a turn's one line holds while tool calls are hidden, in order: the agent's work (`hidden`) and the notes it wrote
 * between its calls, so opening the line shows every step with the words around it. What needs the person, errors and
 * cards are not `hidden`, so they stay in view.
 *
 * `live` are the last of `items`, the steps of a turn at work. Closed, its newest notes stay in view and only its `older`
 * ones join the line. Opened, every note a call followed joins it, so the steps so far read in the order they came.
 */
export function hiddenTurnSteps<T>(
  items: readonly T[],
  is: StepKinds<T> & { hidden: (item: T) => boolean },
  live: { items: readonly T[]; older: (item: T) => boolean; open: boolean },
): Set<T> {
  const settled = items.slice(0, items.length - live.items.length)
  const notes = foldedNotes(settled, { ...is, calls: (item) => is.calls(item) > 0 }, true)
  const lastCall = live.items.findLastIndex((item) => is.calls(item) > 0)
  live.items.forEach((item, index) => {
    if (is.reply(item) && !asksPerson(is.text(item)) && (live.open ? index < lastCall : live.older(item)))
      notes.add(item)
  })
  return new Set(items.filter((item) => notes.has(item) || is.hidden(item)))
}
