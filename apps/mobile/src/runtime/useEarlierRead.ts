import { useEffect, useRef } from 'react'
import { useStore } from './store'
import type { Chat } from './types'

/**
 * Reads the turns older than the ones held, part by part, for as long as something is looked for in them: words, an
 * agent, a command. Stops when it was found, when nothing older is left, or when the host is away.
 */
export function useEarlierRead(chat: Chat | undefined, wanted: boolean, onFailed?: () => void) {
  const store = useStore()
  const { computerId, sessionId } = chat ?? {}
  const latest = useRef({ store, onFailed })
  useEffect(() => {
    latest.current = { store, onFailed }
  })
  const left =
    wanted && !!computerId && !!sessionId && store.isOnline(computerId) && store.earlierLeft(computerId, sessionId)
  useEffect(() => {
    if (!left || !computerId || !sessionId) return
    let stopped = false
    void (async () => {
      while (!stopped && latest.current.store.earlierLeft(computerId, sessionId))
        await latest.current.store.readEarlier(computerId, sessionId, 'wide')
    })().catch(() => {
      if (!stopped) latest.current.onFailed?.()
    })
    return () => {
      stopped = true
    }
  }, [left, computerId, sessionId])
}
