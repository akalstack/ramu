import { WAIT_SHOW_DELAY_MS } from '@ramu/shared/chat/delayedStatus'
import { useEffect, useState } from 'react'
import type { OutboxItem } from './store'

/** Draws its component again as each of these messages has been on its way long enough to say so; how many have. */
export function useSendsLasting(items: readonly Pick<OutboxItem, 'createdAt'>[]): number {
  const [, setWake] = useState(0)
  const now = Date.now()
  const left = items.map((item) => item.createdAt + WAIT_SHOW_DELAY_MS).filter((at) => at > now)
  const next = left.length ? Math.min(...left) : null
  useEffect(() => {
    if (next === null) return
    const timer = setTimeout(() => setWake((n) => n + 1), Math.max(0, next - Date.now()))
    return () => clearTimeout(timer)
  }, [next])
  return items.length - left.length
}
