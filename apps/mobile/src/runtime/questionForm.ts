import { useEffect, useEffectEvent, useSyncExternalStore } from 'react'
import {
  closeQuestionAt,
  openQuestionAt,
  questionOpenedAt,
  subscribeQuestionForms,
} from '@ramu/shared/chat/questionForms'

/**
 * A question's form on a card, as on the desktop: open from when the person opens it there until they close it or
 * answer it elsewhere. The card drawn again under the same `key` still has it open.
 */
export function useQuestionOnCard(question: string | undefined, key: string) {
  const open = useSyncExternalStore(subscribeQuestionForms, () => questionOpenedAt(question ?? null)) === key
  return {
    open,
    setOpen: (next: boolean) => {
      if (question === undefined) return
      if (next) openQuestionAt(question, { key })
      else closeQuestionAt(question, key)
    },
  }
}

/** The person opened or filled in a question in its own thread, so its card elsewhere folds. */
export function answerInThread(question: string, chatId: string) {
  const key = `thread:${chatId}`
  if (questionOpenedAt(question) !== key) openQuestionAt(question, { key })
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
  const answer = useEffectEvent(open)
  useEffect(() => {
    if (!mine) return
    ask(null)
    answer()
  }, [mine])
}
