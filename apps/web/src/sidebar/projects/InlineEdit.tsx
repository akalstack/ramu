import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { cn } from 'cn'
import { Input } from '@/components/desktop-input'
import { t, useLanguage } from '../../i18n'

/** How long after it opens the field takes focus back: a double-click also opens the thread, whose composer asks for it. */
const SETTLE_MS = 600

const keep = (event: SyntheticEvent) => event.stopPropagation()

/**
 * A title edited in its own line: the text stays where the title was, at its size, in a 20px field with a light fill and
 * one thin line, so the row keeps its height. The fill reaches 4px past the text on both sides. `className` carries the
 * title's own color and weight. Clicks and drags inside select text; they never reach the row.
 */
export function InlineEdit({
  value,
  onDone,
  readOnly = false,
  className,
}: {
  value: string
  onDone: (v: string | null) => void
  readOnly?: boolean
  className?: string
}) {
  useLanguage()
  const [v, setV] = useState(value)
  const ref = useRef<HTMLInputElement>(null)
  const openedAt = useRef(-Infinity)
  useEffect(() => {
    openedAt.current = performance.now()
    ref.current?.select()
  }, [])
  return (
    <Input
      ref={ref}
      size="inline"
      className={cn(
        // Marked important over the page's field rules, which set a taller, bordered box.
        'inline-edit -mx-1 h-5! min-h-5! min-w-0 flex-1 rounded-(--radius-xs)! border-0! bg-(--row-hover)! px-1! py-0! text-[length:inherit]! leading-5! shadow-[inset_0_-1px_0_var(--line-2)]!',
        className,
      )}
      aria-label={t('Name')}
      maxLength={200}
      value={v}
      readOnly={readOnly}
      autoFocus
      onClick={keep}
      onDoubleClick={keep}
      onMouseDown={keep}
      onPointerDown={keep}
      onDragStart={keep}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (performance.now() - openedAt.current < SETTLE_MS && document.hasFocus()) {
          requestAnimationFrame(() => ref.current?.focus())
          return
        }
        if (!readOnly) onDone(v.trim() || null)
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (!readOnly && e.key === 'Enter') onDone(v.trim() || null)
        if (e.key === 'Escape') onDone(null)
      }}
    />
  )
}
