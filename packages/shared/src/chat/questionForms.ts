/**
 * Where the open form of each question is. A started thread's question can be answered on its card and in the thread
 * itself, and two forms for one question would let the person fill in one and send the other: the one opened last has
 * it, and any other folds.
 */
let held: ReadonlyMap<string, readonly object[]> = new Map()
const listeners = new Set<() => void>()
const put = (question: string, places: readonly object[]) => {
  const next = new Map(held)
  if (places.length) next.set(question, places)
  else next.delete(question)
  held = next
  for (const listener of listeners) listener()
}

/** Gives `place` the open form of a question, until the returned function is called or another place takes it. */
export function holdQuestionForm(question: string, place: object): () => void {
  put(question, [...(held.get(question) ?? []).filter((each) => each !== place), place])
  return () => {
    const places = held.get(question) ?? []
    if (places.includes(place))
      put(
        question,
        places.filter((each) => each !== place),
      )
  }
}

/** The place a question's open form is in, if it is open anywhere. */
export const questionFormPlace = (question: string | null): object | undefined =>
  question === null ? undefined : held.get(question)?.at(-1)

export function subscribeQuestionForms(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
