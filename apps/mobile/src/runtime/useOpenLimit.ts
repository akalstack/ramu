import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { OPEN_LIMIT_MS } from './conversationOpen'

/**
 * Calls `onLate` once what is drawn has said it is loading for `OPEN_LIMIT_MS`. Time spent in the background does not
 * count: no read runs there, so coming back starts the wait again.
 */
export function useOpenLimit(onLate: () => void): void {
  const latest = useRef(onLate)
  useEffect(() => {
    latest.current = onLate
  }, [onLate])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const start = () => {
      clearTimeout(timer)
      timer = setTimeout(() => latest.current(), OPEN_LIMIT_MS)
    }
    start()
    const app = AppState.addEventListener('change', (next) => {
      if (next === 'active') start()
      else if (next === 'background') clearTimeout(timer)
    })
    return () => {
      clearTimeout(timer)
      app.remove()
    }
  }, [])
}
