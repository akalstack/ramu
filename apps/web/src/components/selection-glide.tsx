import { useLayoutEffect, useRef } from 'react'
import { cn } from 'cn'
import { byKeyboard, motionOff, springFrom } from '../lib/spring'

const last = new Map<string, { rect: DOMRect; at: number }>()
/** The old highlight leaves in the commit the new one arrives in; a later one is a new selection, not a move. */
const SAME_COMMIT_MS = 120

/** Whether a highlight can be seen where it is: not in a fold, nor scrolled out of its list. */
function inSight(element: Element, rect: DOMRect): boolean {
  if (!rect.width || !rect.height) return false
  const list = element.closest('[data-slot="scroll-area-viewport"]')?.getBoundingClientRect()
  return !list || (rect.bottom > list.top && rect.top < list.bottom && rect.right > list.left && rect.left < list.right)
}

/**
 * The fill of the chosen row or tab in a group. It glides from the one chosen before, wherever that was a moment ago,
 * so the eye follows the change and a second pick turns it around midway. A choice made with the keyboard moves it at
 * once, and so does one with nothing in sight to come from. The item it sits in needs `relative isolate`.
 */
export function SelectionGlide({ group, className }: { group: string; className?: string }) {
  const fill = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const element = fill.current
    if (!element) return
    const from = last.get(group)
    if (from && performance.now() - from.at < SAME_COMMIT_MS && !motionOff() && !byKeyboard()) {
      const to = element.getBoundingClientRect()
      if (to.height > 0)
        springFrom(element, {
          x: from.rect.left - to.left,
          y: from.rect.top - to.top,
          scaleY: from.rect.height / to.height,
        })
    }
    return () => {
      const rect = element.getBoundingClientRect()
      if (inSight(element, rect)) last.set(group, { rect, at: performance.now() })
      else last.delete(group)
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
