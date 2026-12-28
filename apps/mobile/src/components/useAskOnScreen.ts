import { useContext, useEffect } from 'react'
import { putAskOnScreen } from '@ramu/shared/asksOnScreen'
import { InteractiveVisibility } from './InteractiveVisibility'

/** Says while its row is on screen that something there waits on the person, so Next does not float over it. */
export function useAskOnScreen(asks: boolean, { thread, form }: { thread?: string; form: boolean }) {
  const seen = useContext(InteractiveVisibility) && asks && (form || !!thread)
  useEffect(() => (seen ? putAskOnScreen({ thread, form }) : undefined), [seen, thread, form])
}
