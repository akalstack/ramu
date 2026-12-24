import { createContext, useContext, useEffect, useState } from 'react'

/** Set while a thread is being put in place, so nothing it already holds makes an entrance. */
export const SettlingContext = createContext(false)

/**
 * Whether the transcript is still being put in place: from the first render, or from the moment it fell `behind` (off
 * screen, reading, reconnecting), until the frames that draw what it holds have passed.
 */
export function useSettling(behind: boolean): boolean {
  const [settling, setSettling] = useState(true)
  if (behind && !settling) setSettling(true)
  useEffect(() => {
    if (behind) return
    // Two frames: the list draws rows it has not measured yet in the one after they were added.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setSettling(false))
    })
    return () => cancelAnimationFrame(frame)
  }, [behind])
  return behind || settling
}

/**
 * Whether a reply being written may reveal its text. The native view fades in everything it is mounted with while its
 * animation is on, so that waits until the text differs from what was here when it was mounted or last put in place.
 * A reply that started in front of the reader (`fresh`) reveals from its first word.
 */
export function useReveal(text: string, streaming: boolean, fresh: boolean): boolean {
  const settling = useContext(SettlingContext)
  const [held, setHeld] = useState(() => (fresh ? null : text))
  if (settling && held !== text) setHeld(text)
  return streaming && !settling && text !== held
}
