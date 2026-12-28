import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { cn } from 'cn'
import { ArrowLeft, X } from '@/icons'
import { t } from '../i18n'
import { ListShown, sharedPlace } from '../lib/listDetail'
import { BESIDE_ITEMS, listCss, listRange, type ListPane } from '../workspace/paneSizes'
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
  pane = 'items',
  keeps = BESIDE_ITEMS,
  tools,
  listClassName,
  detailClassName,
}: {
  list: ReactNode
  /** The chosen item, or null while nothing is chosen. */
  detail: ReactNode | null
  onClose?: () => void
  /** Leaves an item that has the whole page, where that is not the same as closing it. An item with its own way back has neither. */
  onBack?: () => void
  /** False while the page itself picked the item, as its first: with room for one, the list then comes first. */
  chosen?: boolean
  /** The list's name, which its way back carries too. */
  label: string
  /** How wide the list is beside the item. */
  pane?: ListPane
  /** The least the item keeps beside the list; with less room it takes the list's place. */
  keeps?: number
  /** What goes above the item, such as the way to the next one; it stays while items change. */
  tools?: ReactNode
  listClassName?: string
  detailClassName?: string
}) {
  const [fits, measure] = useRoom(listRange(pane).min + keeps)
  const open = detail !== null && detail !== undefined && detail !== false
  const place = sharedPlace(open, fits, chosen)
  const section = useRef<HTMLElement>(null)
  const item = useRef<HTMLDivElement>(null)
  const left = useRef<HTMLElement | null>(null)
  // The keyboard goes along when one takes the other's place, and back to the row it came from.
  const was = useRef(place)
  useLayoutEffect(() => {
    const before = was.current
    was.current = place
    if (before === place) return
    const active = document.activeElement
    const lost = !active || active === document.body
    if (place === 'detail' && (lost || section.current?.contains(active))) item.current?.focus({ preventScroll: true })
    else if (before !== 'list' && place === 'list' && (lost || item.current?.contains(active)))
      left.current?.focus({ preventScroll: true })
  }, [place])
  return (
    // min-w-0: a wide detail (a content-sized reply box, a long word) shrinks into the page instead of widening it.
    <div ref={measure} data-list-place={place} className="flex min-h-0 min-w-0 flex-1">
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
        style={place === 'both' ? { width: `min(${listCss(pane)}, 100% - ${keeps}px)` } : undefined}
        onFocus={(event) => {
          // What the list draws elsewhere on the page, such as in the item's header, is no row to come back to.
          if (event.currentTarget.contains(event.target)) left.current = event.target
        }}
      >
        <ListShown.Provider value={place !== 'detail'}>{list}</ListShown.Provider>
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
          {((place === 'detail' && onBack) || tools) && (
            <div className="flex h-10 flex-none items-center gap-1 border-b border-(--line) px-3">
              {place === 'detail' && onBack && (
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
              )}
              {tools && <div className="ml-auto flex flex-none items-center">{tools}</div>}
              {tools && place === 'both' && onClose && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  aria-label={t('Close')}
                  title={t('Close')}
                  onClick={onClose}
                >
                  <X size={16} />
                </Button>
              )}
            </div>
          )}
          <div
            ref={item}
            tabIndex={-1}
            className={cn(
              'flex min-h-0 min-w-0 flex-1 flex-col overflow-auto outline-none [scrollbar-gutter:stable]',
              detailClassName,
            )}
          >
            {detail}
          </div>
        </div>
      )}
    </div>
  )
}
