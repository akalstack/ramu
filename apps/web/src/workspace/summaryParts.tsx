import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { cn } from 'cn'
import { SUMMARY_SHOWN } from '@ramu/shared/chat/threadSummary'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'

/**
 * The look of every row in the card: one line, the icon in one column, values at the right edge. Its text is the size of
 * the app's controls, one step under the conversation it sits beside.
 */
const ROW =
  'h-8 min-h-8 w-full min-w-0 justify-start gap-2.5 px-2 text-control font-normal text-foreground [&>svg]:size-4 [&>svg]:flex-none [&>svg:first-child:not([data-tinted])]:text-muted-foreground'

/**
 * One row of the summary. With `onClick`, or as the trigger of a popover, it is a button; otherwise plain text that may
 * hold its own control. `quiet` rows (where the thread belongs) sit back from what it is doing and what came of it.
 */
export function Row({
  icon,
  value,
  quiet = false,
  className,
  children,
  ...button
}: {
  icon: ReactNode
  /** What stands at the right edge: a count, a state, an arrow. */
  value?: ReactNode
  quiet?: boolean
} & Omit<ComponentProps<typeof Button>, 'value' | 'variant' | 'size'>) {
  const look = cn(ROW, quiet && 'text-muted-foreground', className as string | undefined)
  const body = (
    <>
      {icon}
      <span className="flex min-w-0 flex-1 items-center gap-2 text-left">{children}</span>
      {value !== undefined && (
        <span className="flex flex-none items-center gap-1.5 text-muted-foreground tabular-nums [&>svg]:size-3.5">
          {value}
        </span>
      )}
    </>
  )
  if (!button.onClick)
    return (
      <div className={cn('flex items-center', look)} title={button.title}>
        {body}
      </div>
    )
  return (
    <Button {...button} variant="ghost" className={look}>
      {body}
    </Button>
  )
}

/**
 * A row that acts, with its alternatives in a menu at its end. At rest it is a row like the others with a quiet arrow;
 * pointing at either part, or opening the menu, lights the whole of it and draws the line between them.
 */
export function SplitRow({
  icon,
  busy,
  title,
  onClick,
  menuLabel,
  items,
  children,
}: {
  icon: ReactNode
  /** Holds the lit look with both parts off while the action runs. */
  busy: boolean
  title: string
  onClick: () => void
  menuLabel: string
  /** Without any it is one row, with no arrow. */
  items: MenuEntry[]
  children: ReactNode
}) {
  // The part under the pointer lies one light step over the lit row.
  const part = 'hover:bg-fill dark:hover:bg-fill aria-expanded:bg-fill'
  return (
    <div
      className={cn(
        'group/split flex w-full items-center rounded-(--radius-control) hover:bg-fill has-[[aria-expanded=true]]:bg-fill',
        busy && 'bg-fill',
      )}
    >
      <Row
        icon={icon}
        title={title}
        disabled={busy}
        className={cn('w-auto flex-1', items.length > 0 && 'rounded-r-none', part)}
        onClick={onClick}
      >
        <span className="min-w-0 truncate">{children}</span>
      </Row>
      {items.length > 0 && (
        <>
          <span
            aria-hidden="true"
            className="h-4 w-px flex-none group-hover/split:bg-(--line-2) group-has-[[aria-expanded=true]]/split:bg-(--line-2)"
          />
          <Menu
            variant="ghost"
            label={menuLabel}
            align="end"
            items={items}
            disabled={busy}
            // The width of a row in the card, so the menu hangs from the whole row and not from its arrow.
            menuClassName="w-[308px]!"
            className={cn('size-8 flex-none rounded-l-none p-0 text-muted-foreground', part)}
            icon={<ChevronDown className="size-3.5" aria-hidden="true" />}
          />
        </>
      )}
    </div>
  )
}

/** The arrow of a row that opens something under itself. */
export function RowArrow({ open }: { open?: boolean }) {
  return <ChevronDown className={cn('transition-transform', open && 'rotate-180')} aria-hidden="true" />
}

/** A quiet row that folds the rows under it. Open, it takes no fill: the rows below already say so. */
export function FoldRow({
  open,
  onToggle,
  ...row
}: { open: boolean; onToggle: () => void } & Pick<ComponentProps<typeof Row>, 'icon' | 'title' | 'children'>) {
  return (
    <Row
      {...row}
      quiet
      className="aria-expanded:bg-transparent aria-expanded:text-muted-foreground"
      aria-expanded={open}
      value={<RowArrow open={open} />}
      onClick={onToggle}
    />
  )
}

/** The first few of a list, and the rest behind View all, which `counts` sums up. */
export function ShortList({ rows, counts, icon }: { rows: ReactNode[]; counts: string; icon: ReactNode }) {
  useLanguage()
  const [all, setAll] = useState(false)
  return (
    <>
      {rows.slice(0, SUMMARY_SHOWN)}
      {all && (
        <div data-unfolded="" className="flex flex-col gap-0.5">
          {rows.slice(SUMMARY_SHOWN)}
        </div>
      )}
      {rows.length > SUMMARY_SHOWN && (
        <FoldRow icon={icon} open={all} title={counts} onToggle={() => setAll((open) => !open)}>
          {all ? (
            t('Show less')
          ) : (
            <>
              <span className="flex-none">{t('View all')}</span>
              <span className="min-w-0 truncate text-caption">{counts}</span>
            </>
          )}
        </FoldRow>
      )}
    </>
  )
}

/**
 * One of the card's groups under a small heading that says what its rows are, which also parts it from the group before.
 * A group whose rows are all empty (the chat fills some in through portals) is not drawn, heading and all.
 */
export function SummaryGroup({
  label,
  totals,
  children,
}: {
  label: string
  /** What its rows come to, at the end of the heading; with it (`summary-totals`) a group may stand without rows. */
  totals?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className="summary-group flex flex-col gap-0.5 px-2 pt-1 [&:not(:has(.summary-slot_>_*,.summary-totals))]:hidden"
    >
      <h3
        id={id}
        className="m-0 flex h-6 items-center justify-between gap-2 px-2 text-caption font-medium text-(--text-3)"
      >
        {label}
        {totals}
      </h3>
      {children}
    </section>
  )
}

/** The place of one kind of row, in the order the card gives it; nothing shows while it is empty. */
export function SummarySlot({
  name,
  slotRef,
  className,
  children,
}: {
  name: string
  className?: string
  slotRef?: (element: HTMLElement | null) => void
  children?: ReactNode
}) {
  return (
    <div
      ref={slotRef}
      data-summary-row={name}
      className={cn('summary-slot flex min-w-0 flex-col gap-0.5 empty:hidden', className)}
    >
      {children}
    </div>
  )
}

/** What a row opens hangs from it at the card's own width, so its edges and the card's are one line. */
export const SUMMARY_POPOVER = {
  align: 'center',
  sideOffset: 4,
  className:
    'w-[calc(var(--anchor-width)+16px)] max-w-none max-h-[min(60vh,var(--available-height))] gap-0 p-0 text-control',
} as const
