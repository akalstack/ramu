import { useEffect, useRef, useState } from 'react'
import { saysChanged } from './hostSubscription'
import { useStore } from './store'

/**
 * A card a host keeps, read as its row shows and again whenever the host announces a change or comes back. `card` is
 * null only once the host said it has none: a read that failed leaves what was shown and sets `failed`.
 */
export function useHostCard<T>(computerId: string, cardId: string, load: () => Promise<T | null>) {
  const store = useStore()
  // Stable across store changes, so the card reads once rather than on every streamed update.
  const { subscribe } = store
  const online = store.isOnline(computerId)
  const [card, setCard] = useState<T | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })
  useEffect(() => {
    let current = true
    const read = () =>
      loadRef.current().then(
        (next) => {
          if (!current) return
          setCard(next)
          setFailed(false)
        },
        () => current && setFailed(true),
      )
    void read()
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = subscribe(computerId, (...[channel]) => {
      if (!saysChanged(channel, 'workspace:changed')) return
      clearTimeout(timer)
      timer = setTimeout(() => void read(), 400)
    })
    return () => {
      current = false
      clearTimeout(timer)
      off()
    }
  }, [subscribe, computerId, cardId, online])
  return { card, setCard, failed }
}
