import { useLayoutEffect, useRef } from 'react'
import { cn } from 'cn'
import { byKeyboard, motionOff, springFrom } from '../lib/spring'

const last = new Map<string, { rect: DOMRect; at: number }>()
/** The old highlight leaves in the commit the new one arrives in; a later one is a new selection, not a move. */
const SAME_COMMIT_MS = 120

/**
 * The fill of the chosen row or tab in a group. It glides from the one chosen before, so the eye follows the change;
 * a choice made with the keyboard moves it at once. The item it sits in needs `relative isolate`.
 */
export function SelectionGlide({ group, className }: { group: string; className?: string }) {
  const fill = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const element = fill.current
    if (!element) return
    const from = last.get(group)
    if (from && performance.now() - from.at < SAME_COMMIT_MS && !motionOff() && !byKeyboard()) {
      const to = element.getBoundingClientRect()
      if (to.height > 0 && from.rect.height > 0)
        springFrom(element, {
          x: from.rect.left - to.left,
          y: from.rect.top - to.top,
          scaleY: from.rect.height / to.height,
        })
    }
    return () => {
      last.set(group, { rect: element.getBoundingClientRect(), at: performance.now() })
    }
  }, [group])
  return (
    <span
      ref={fill}
      aria-hidden="true"
      data-selection-glide=""
      className={cn('pointer-events-none absolute inset-0 -z-1 origin-top-left rounded-[inherit]', className)}
    />
  )
}
