/**
 * Where the open form of each question is. A started thread's question can be answered on its card and in the thread
 * itself, and two forms for one question would let the person fill in one and send the other, so a question has one
 * open form and any other place shows it folded. Only the person moves it (`openQuestionAt`): a place that is drawn
 * again, or for the first time, never takes it from the one they opened.
 */
export interface QuestionPlace {
  /** The same each time this place is drawn again, so what the person opened there is still open. */
  readonly key: string
}

/** Where the person last opened each question. */
const chosen = new Map<string, QuestionPlace>()
/** The places on screen that could show each question's form now, the first drawn first. */
const drawn = new Map<string, readonly QuestionPlace[]>()
const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}

/** The person opened a question's form at `place`. */
export function openQuestionAt(question: string, place: QuestionPlace): void {
  if (chosen.get(question) === place) return
  chosen.set(question, place)
  changed()
}

/** The person closed the form they had opened at `key`, so another open place may show it again. */
export function closeQuestionAt(question: string, key: string): void {
  if (chosen.get(question)?.key !== key) return
  chosen.delete(question)
  changed()
}

/** The key of the place the person last opened a question at, on screen or not. */
export const questionOpenedAt = (question: string | null): string | undefined =>
  question === null ? undefined : chosen.get(question)?.key

/** Says that `place` is on screen and can show a question's form, until the returned function is called. */
export function drawQuestionForm(question: string, place: QuestionPlace): () => void {
  drawn.set(question, [...(drawn.get(question) ?? []), place])
  changed()
  return () => {
    const left = (drawn.get(question) ?? []).filter((each) => each !== place)
    if (left.length) drawn.set(question, left)
    else drawn.delete(question)
    changed()
  }
}

/** The place on screen that shows a question's form: where the person opened it, else the one there first. */
export function questionFormPlace(question: string | null): QuestionPlace | undefined {
  const places = question === null ? undefined : drawn.get(question)
  if (!places) return undefined
  const place = chosen.get(question!)
  return places.find((each) => each === place) ?? places.find((each) => each.key === place?.key) ?? places[0]
}

export function subscribeQuestionForms(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
