import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { holdQuestionForm, questionFormPlace, subscribeQuestionForms } from '@ramu/shared/chat/questionForms'

/**
 * Whether a question's open form is somewhere else than here, so this one folds; one that opens here takes it. `take`
 * brings it here while this one is open but folded. `onElsewhere` runs when another place takes it.
 */
export function useQuestionForm(question: string | null, open: boolean, onElsewhere?: () => void) {
  const [place] = useState(() => ({}))
  const read = () => questionFormPlace(question)
  const holder = useSyncExternalStore(subscribeQuestionForms, read, read)
  useLayoutEffect(
    () => (question !== null && open ? holdQuestionForm(question, place) : undefined),
    [question, open, place],
  )
  const elsewhere = !!holder && holder !== place
  useEffect(() => {
    // Read again: one that has just taken the form was drawn before it had it.
    if (open && elsewhere && questionFormPlace(question) !== place) onElsewhere?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the form goes elsewhere; the callback is read as it is then
  }, [open, elsewhere])
  return {
    elsewhere,
    take: () => {
      if (question !== null && open) holdQuestionForm(question, place)
    },
  }
}

type Drafts = Record<string, string>

const SAVE_MS = 250

/** What the person filled in that the thread does not say back yet, by question. */
const ahead = new Map<string, { drafts: Drafts; saved: boolean }>()
const saves = new Map<string, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * A question's picked and typed answers, the same in every form of it: what is typed on a card is there at once when
 * its thread opens. They are saved to the thread (`save`) shortly after a change, also when the form has closed.
 */
export function useQuestionDrafts(question: string, saved: Drafts, save: (drafts: Drafts) => Promise<unknown>) {
  const read = () => ahead.get(question)
  const mine = useSyncExternalStore(subscribe, read, read)
  // The thread has caught up, so what it says counts again, such as an answer typed on another device.
  useEffect(() => {
    if (!mine?.saved || ahead.get(question) !== mine) return
    const keys = new Set([...Object.keys(mine.drafts), ...Object.keys(saved)])
    if ([...keys].some((key) => (mine.drafts[key] ?? '') !== (saved[key] ?? ''))) return
    ahead.delete(question)
    changed()
  }, [mine, saved, question])
  const change = (next: (drafts: Drafts) => Drafts) => {
    const drafts = next(ahead.get(question)?.drafts ?? saved)
    ahead.set(question, { drafts, saved: false })
    changed()
    clearTimeout(saves.get(question))
    saves.set(
      question,
      setTimeout(() => {
        saves.delete(question)
        save(drafts).then(
          () => {
            if (ahead.get(question)?.drafts !== drafts) return
            ahead.set(question, { drafts, saved: true })
            changed()
          },
          () => {},
        )
      }, SAVE_MS),
    )
  }
  return [mine?.drafts ?? saved, change] as const
}
