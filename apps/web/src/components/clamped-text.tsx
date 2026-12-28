import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'
import { t, useLanguage } from '../i18n'

/** Clamped text hides some of itself when its box is shorter than what it holds; a pixel of rounding is not hidden text. */
export const clampOverflows = (box: { scrollHeight: number; clientHeight: number }) =>
  box.scrollHeight - box.clientHeight > 1

/**
 * Long plain text (a goal's objective, why it stands where it does) held to `lines` lines, with its line breaks kept
 * and selectable, and Show more / Show less under it only when lines are hidden. It opens in place and only when asked,
 * so nothing around it moves on its own.
 */
export function ClampedText({
  text,
  lines = 6,
  className,
  children,
}: {
  text: string
  lines?: number
  className?: string
  /** The same text drawn another way, such as in code colours. */
  children?: ReactNode
}) {
  useLanguage()
  const box = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [overflows, setOverflows] = useState(false)
  // Measured while clamped, before paint, and again as the box's width changes; an open box keeps its Show less.
  useLayoutEffect(() => {
    const el = box.current
    if (!el || open) return
    const measure = () => setOverflows(clampOverflows(el))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [text, lines, open])
  return (
    <div className="flex min-w-0 flex-col items-start">
      <p
        ref={box}
        data-opens-whole=""
        className={cn(
          'm-0 w-full whitespace-pre-wrap [overflow-wrap:anywhere] select-text',
          !open && 'overflow-hidden [display:-webkit-box] [-webkit-box-orient:vertical]',
          className,
        )}
        style={open ? undefined : { WebkitLineClamp: lines }}
      >
        {children || text}
      </p>
      {(overflows || open) && (
        <Button
          variant="ghost"
          size="xs"
          className="-ml-2 gap-1 font-normal"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? t('Show less') : t('Show more')}
          <ChevronDown size={12} className={cn('transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
