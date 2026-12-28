import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import { asksOnScreen, nextGivesWay, putAskOnScreen, subscribeAsksOnScreen } from '@ramu/shared/asksOnScreen'
import type { WaitingThread } from '@ramu/shared/needsYouOrder'

/** Says while `ref` is on screen that something there waits on the person, so Next does not float over it. */
export function useAskOnScreen(
  ref: RefObject<HTMLElement | null>,
  asks: boolean,
  { thread, form }: { thread?: string; form: boolean },
) {
  const [visible, setVisible] = useState(false)
  const watched = asks && (form || !!thread)
  useEffect(() => {
    if (!watched || !ref.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => setVisible(entries.at(-1)!.isIntersecting))
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      setVisible(false)
    }
  }, [ref, watched])
  useEffect(() => (watched && visible ? putAskOnScreen({ thread, form }) : undefined), [watched, visible, thread, form])
}

/** Whether Next gives way to what the person already sees (`nextGivesWay`). */
export const useNextGivesWay = (next: WaitingThread | null) =>
  nextGivesWay(useSyncExternalStore(subscribeAsksOnScreen, asksOnScreen, asksOnScreen), next)
