import type { ReactNode } from 'react'
import { cn } from 'cn'
import { listCss } from '../workspace/paneSizes'

/**
 * A page's list with the chosen item beside it. Until something is chosen the list takes the whole page, so an empty
 * or unchosen page never shows a blank column next to a "choose one" message. Escape inside the detail closes it.
 */
export function ListDetail({
  list,
  detail,
  onClose,
  label,
  listClassName,
}: {
  list: ReactNode
  /** The chosen item, or null while nothing is chosen. */
  detail: ReactNode | null
  onClose?: () => void
  label?: string
  listClassName?: string
}) {
  const open = detail !== null && detail !== undefined && detail !== false
  return (
    // min-w-0: a wide detail (a content-sized reply box, a long word) shrinks into the page instead of widening it.
    <div className="flex min-h-0 min-w-0 flex-1">
      <section
        aria-label={label}
        className={cn(
          'flex min-h-0 min-w-0 flex-col',
          open ? 'flex-none border-r border-(--line)' : 'flex-1',
          listClassName,
        )}
        style={open ? { width: listCss('items') } : undefined}
      >
        {list}
      </section>
      {open && (
        <div
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto [scrollbar-gutter:stable]"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !onClose || event.defaultPrevented) return
            const target = event.target as HTMLElement
            if (target.closest('input, textarea, [contenteditable="true"], [role="menu"], [role="dialog"]')) return
            event.stopPropagation()
            onClose()
          }}
        >
          {detail}
        </div>
      )}
    </div>
  )
}
