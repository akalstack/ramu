import { useEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import { RefreshCw } from '@/icons'

/**
 * For something that is also read by itself: the read under way is `busy` only when the person asked for it. Returns
 * that, and what to call as they do.
 */
export function useAskedFor(running: boolean): [busy: boolean, ask: () => void] {
  const [asked, setAsked] = useState(false)
  const [was, setWas] = useState(running)
  if (was !== running) {
    setWas(running)
    if (!running) setAsked(false)
  }
  return [asked && running, () => setAsked(true)]
}

/**
 * The arrows on a button that reads something again. They turn from the press, at one speed, and always finish the turn
 * they are on, so a read that ends at once still shows one whole turn and none ends in a jump. Only the icon goes on:
 * what was read shows as soon as it is there. `busy` is a read the person asked for, never one in the background. A
 * button is not dimmed while they turn (`Button`). For a plain wait, use `LoadingIcon`.
 */
export function RefreshIcon({ busy, size = 14, className }: { busy: boolean; size?: number; className?: string }) {
  const icon = useRef<HTMLSpanElement>(null)
  const [turning, setTurning] = useState(busy)
  if (busy && !turning) setTurning(true)
  useEffect(() => {
    const turned = icon.current
    if (busy || !turning || !turned) return
    const stop = () => setTurning(false)
    // Nothing turns with reduced motion or in a view kept out of sight, so no turn would ever end.
    if (!turned.getAnimations?.().length) return stop()
    turned.addEventListener('animationiteration', stop)
    turned.addEventListener('animationcancel', stop)
    return () => {
      turned.removeEventListener('animationiteration', stop)
      turned.removeEventListener('animationcancel', stop)
    }
  }, [busy, turning])
  return (
    <span
      ref={icon}
      className={cn('inline-flex flex-none', turning && 'refresh-turn', className)}
      data-turning={turning || undefined}
      aria-hidden="true"
    >
      <RefreshCw size={size} />
    </span>
  )
}
