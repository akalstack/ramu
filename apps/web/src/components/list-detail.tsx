import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { cn } from 'cn'
import { ArrowLeft } from '@/icons'
import { t } from '../i18n'
import { sharedPlace } from '../lib/listDetail'
import { BESIDE_ITEMS, listCss, listRange } from '../workspace/paneSizes'
import { useRoom } from '../workspace/useRoom'
import { Button } from './desktop-button'

/**
 * A page's list with the chosen item beside it. Until something is chosen the list takes the whole page, so an empty
 * or unchosen page never shows a blank column next to a "choose one" message. In a page too narrow for both, the item
 * takes the list's place, under a button that leads back to it. Escape inside the detail closes it.
 */
export function ListDetail({
  list,
  detail,
  onClose,
  onBack = onClose,
  chosen = true,
  label,
  listClassName,
}: {
  list: ReactNode
  /** The chosen item, or null while nothing is chosen. */
  detail: ReactNode | null
  onClose?: () => void
  /** Leaves an item that has the whole page, where that is not the same as closing it. */
  onBack?: () => void
  /** False while the page itself picked the item, as its first: with room for one, the list then comes first. */
  chosen?: boolean
  /** The list's name, which its way back carries too. */
  label: string
  listClassName?: string
}) {
  const [fits, measure] = useRoom(listRange('items').min + BESIDE_ITEMS)
  const open = detail !== null && detail !== undefined && detail !== false
  const place = sharedPlace(open, fits, chosen)
  const section = useRef<HTMLElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const left = useRef<HTMLElement | null>(null)
  // The keyboard goes along when one takes the other's place, and back to the row it came from.
  const was = useRef(place)
  useLayoutEffect(() => {
    const before = was.current
    was.current = place
    if (before === place) return
    const active = document.activeElement
    const lost = !active || active === document.body
    if (place === 'detail' && (lost || section.current?.contains(active))) pane.current?.focus({ preventScroll: true })
    else if (before === 'detail' && place === 'list' && (lost || pane.current?.contains(active)))
      left.current?.focus({ preventScroll: true })
  }, [place])
  return (
    // min-w-0: a wide detail (a content-sized reply box, a long word) shrinks into the page instead of widening it.
    <div ref={measure} className="flex min-h-0 min-w-0 flex-1">
      <section
        ref={section}
        aria-label={label}
        className={cn(
          'flex min-h-0 min-w-0 flex-col',
          place === 'both' ? 'flex-none border-r border-(--line)' : 'flex-1',
          listClassName,
          // Hidden rather than taken away, so its scroll place, filters and folded groups are there on the way back.
          place === 'detail' && 'hidden',
        )}
        style={place === 'both' ? { width: listCss('items') } : undefined}
        onFocus={(event) => {
          left.current = event.target
        }}
      >
        {list}
      </section>
      {open && (
        <div
          className={cn('flex min-h-0 min-w-0 flex-1 flex-col', place === 'list' && 'hidden')}
          onKeyDown={(event) => {
            const leave = place === 'detail' ? onBack : onClose
            if (event.key !== 'Escape' || !leave || event.defaultPrevented) return
            const target = event.target as HTMLElement
            if (target.closest('input, textarea, [contenteditable="true"], [role="menu"], [role="dialog"]')) return
            event.stopPropagation()
            leave()
          }}
        >
          {place === 'detail' && onBack && (
            <div className="flex h-10 flex-none items-center border-b border-(--line) px-3">
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                aria-label={t('Back to {0}', { 0: label })}
                onClick={onBack}
              >
                <ArrowLeft size={14} />
                {label}
              </Button>
            </div>
          )}
          <div
            ref={pane}
            tabIndex={-1}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto outline-none [scrollbar-gutter:stable]"
          >
            {detail}
          </div>
        </div>
      )}
    </div>
  )
}
