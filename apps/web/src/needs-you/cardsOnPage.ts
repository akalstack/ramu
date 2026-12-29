import { useEffect, useRef } from 'react'
import type { WaitingThread } from '@ramu/shared/needsYouOrder'

/** Shows a waiting thread's card in one conversation, with its form open, or says there is none; `missing` runs when it turns out not to be there. */
type ShowCard = (taskId: string, missing: () => void) => boolean

const conversations = new Set<{ host: string; show: ShowCard }>()

/** Lets Next go to the thread cards in this conversation, while it is on screen. */
export function useCardsOnPage(host: string, seen: boolean, show: ShowCard) {
  const latest = useRef(show)
  useEffect(() => {
    latest.current = show
  })
  useEffect(() => {
    if (!seen) return
    const entry = { host, show: (...args: Parameters<ShowCard>) => latest.current(...args) }
    conversations.add(entry)
    return () => void conversations.delete(entry)
  }, [host, seen])
}

/** Goes to the question a waiting thread asks on a card in view of the window. False when no card there asks it. */
export function showCardOnPage({ host, taskId, reasons }: WaitingThread, missing: () => void): boolean {
  const first = reasons?.[0]
  if (first?.kind !== 'request' || first.blocker.kind !== 'question') return false
  return [...conversations].some((entry) => entry.host === host && entry.show(taskId, missing))
}
