import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { holdQuestionForm, questionFormPlace, subscribeQuestionForms } from '@ramu/shared/chat/questionForms'

/**
 * Takes a question's open form while it is `open` here, as on the desktop: a question has one, on its thread's card or
 * in the thread. `onElsewhere` runs when it opens somewhere else.
 */
export function useQuestionForm(question: string, open: boolean, onElsewhere?: () => void) {
  const [place] = useState(() => ({}))
  const holder = useSyncExternalStore(subscribeQuestionForms, () => questionFormPlace(question))
  useLayoutEffect(() => (open ? holdQuestionForm(question, place) : undefined), [question, open, place])
  const elsewhere = open && !!holder && holder !== place
  useEffect(() => {
    // Read again: one that has just taken the form was drawn before it had it.
    if (elsewhere && questionFormPlace(question) !== place) onElsewhere?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the form goes elsewhere; the callback is read as it is then
  }, [elsewhere])
}

/** How long a card Next scrolls to has to be drawn, so one that never is does not open its form later by surprise. */
const ASKED_MS = 3000

let asked: string | null = null
let forget: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
const ask = (item: string | null) => {
  clearTimeout(forget)
  asked = item
  if (item) forget = setTimeout(() => ask(null), ASKED_MS)
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Opens the form on the card that shows a started thread's question, by the question's row id, once it is drawn. */
export const openQuestionCard = (item: string) => ask(item)

/** Runs `open` when Next asks for this card's form. */
export function useQuestionCardAsked(item: string | undefined, open: () => void) {
  const mine = useSyncExternalStore(subscribe, () => asked) === item && !!item
  useEffect(() => {
    if (!mine) return
    ask(null)
    open()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when it is asked for; the callback is read as it is then
  }, [mine])
}
