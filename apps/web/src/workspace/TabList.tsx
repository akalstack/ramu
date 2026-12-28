import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from 'cn'
import { showsListTools, type ListChoice } from '@ramu/shared/chat/workViews'
import { Button } from '@/components/desktop-button'
import { ListTools } from '@/components/list-tools'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { QuietNote } from '@/components/quiet-note'
import type { LucideIcon } from '@/icons'
import { t } from '../i18n'

/**
 * The sides of every list in the panel, the full pages' own: with a row's or a heading's padding inside it, text starts
 * where the toolbar above does.
 */
export const TAB_LIST_CLASS = 'px-3 pb-3'

/** The search and filters of one of the panel's lists, once it is long enough to need them. */
export function TabTools<V extends Record<string, string>>({
  label,
  total,
  view,
  empty,
  narrowed,
  filters,
  onChange,
}: {
  label: string
  /** How many the list holds, narrowed or not. */
  total: number
  view: V
  /** The view that shows everything. */
  empty: V
  narrowed: number
  filters: readonly ListChoice[]
  onChange: (view: V) => void
}) {
  if (!showsListTools(total, view)) return null
  return (
    <ListTools
      label={label}
      query={view.query!}
      filters={filters}
      onChange={(key, value) => onChange({ ...view, [key]: value })}
      narrowed={narrowed}
      onClear={() => onChange(empty)}
    />
  )
}

/** One of the panel's lists: its tools, then its rows, across the whole panel. */
export function TabList({
  label,
  tools,
  children,
  note,
  reveal,
}: {
  label: string
  tools?: ReactNode
  children?: ReactNode
  /** In the rows' place while there are none. */
  note?: ReactNode
  /** The `data-key` of the row open beside the list, which comes into sight when it changes. */
  reveal?: string | null
}) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reveal) root.current?.querySelector(`[data-key="${CSS.escape(reveal)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [reveal])
  return (
    <div ref={root} role="group" aria-label={label} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {tools}
      {note || (
        <OverlayScrollArea className="min-h-0 flex-1" contentClassName={cn(TAB_LIST_CLASS, 'flex flex-col pt-1')}>
          {children}
        </OverlayScrollArea>
      )}
    </div>
  )
}

/** Nothing in the list fits what was searched or chosen. */
export function NoMatches({ icon, children, onClear }: { icon: LucideIcon; children: ReactNode; onClear: () => void }) {
  return (
    <QuietNote
      icon={icon}
      action={
        <Button variant="secondary" size="sm" onClick={onClear}>
          {t('Clear filters')}
        </Button>
      }
    >
      {children}
    </QuietNote>
  )
}
