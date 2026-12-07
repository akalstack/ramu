import type { ComponentProps, ReactNode } from 'react'
import { cn } from 'cn'
import { RowButton } from './row-button'

type RowProps = {
  /** The lead slot, 18px square: a `StatusGlyph`, an emoji or a 16px line icon. */
  lead?: ReactNode
  title: ReactNode
  /** A quiet reason after the title; it truncates before the title does. */
  reason?: ReactNode
  /**
   * Fixed-width columns between the text and the meta (a stage, a diff, a host mark), each sized by its caller so a list
   * of rows lines them up. They never shrink; the reason and then the title give way first.
   */
  aside?: ReactNode
  /** Right-aligned meta: a time, a count, a host. Times use tabular numbers. */
  meta?: ReactNode
  /**
   * `nav` is 30px (sidebar and other navigation), `content` 36px (lists in a pane), `dense` 28px (a long section list
   * that must fit without scrolling, such as Settings').
   */
  height?: 'nav' | 'content' | 'dense'
  selected?: boolean
  className?: string
}

/**
 * The one list row (DIRECTION.md "One row everywhere"): lead, title, quiet reason and right-aligned meta.
 *
 * `<Row lead={<StatusGlyph status="running" />} title="Fix login" reason="Running checks" meta="4m" onClick={open} />`
 *
 * Rows have a fixed height and never grow; long text ends in an ellipsis. A state change swaps what is in the lead slot,
 * which keeps its size, so nothing shifts. With `onClick` the row is a button (`RowButton`); without, a plain row that
 * a feature can wrap. Extra button props (`title`, `aria-*`, `onContextMenu`, data attributes) pass through.
 */
export function Row({
  lead,
  title,
  reason,
  aside,
  meta,
  height = 'content',
  selected = false,
  className,
  onClick,
  ...rest
}: RowProps &
  Omit<ComponentProps<typeof RowButton>, 'title' | 'children' | 'size' | 'stacked'> & {
    /** The row's tooltip; `title` is its visible text. */
    tooltip?: string
  }) {
  const { tooltip, ...buttonProps } = rest
  const body = (
    <>
      {lead !== undefined && (
        <span className="row-lead grid size-[18px] flex-none place-items-center text-[length:14px] leading-none text-muted-foreground">
          {lead}
        </span>
      )}
      <span className="row-text flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden whitespace-nowrap">
        <span className="row-title min-w-0 shrink-0 basis-auto truncate text-foreground [max-width:100%]">{title}</span>
        {reason !== undefined && reason !== null && reason !== false && (
          <span className="row-reason min-w-0 flex-1 truncate text-caption text-muted-foreground">{reason}</span>
        )}
      </span>
      {aside !== undefined && aside !== null && aside !== false && (
        <span className="row-aside flex flex-none items-center gap-2.5 text-caption text-muted-foreground">
          {aside}
        </span>
      )}
      {meta !== undefined && meta !== null && meta !== false && (
        <span className="row-meta min-w-0 max-w-[40%] shrink truncate text-caption text-(--text-3) tabular-nums">
          {meta}
        </span>
      )}
    </>
  )
  const shape = cn(
    'list-row flex w-full min-w-0 flex-none items-center gap-2 overflow-hidden rounded-(--radius-row) px-2 py-0',
    height === 'nav'
      ? 'h-(--row-nav) min-h-(--row-nav)'
      : height === 'dense'
        ? 'h-7 min-h-7'
        : 'h-(--row-content) min-h-(--row-content)',
    'text-[length:var(--font-control)]',
    selected && 'bg-(--selected)',
    className,
  )
  if (!onClick)
    return (
      <div className={shape} title={tooltip} data-selected={selected || undefined}>
        {body}
      </div>
    )
  return (
    <RowButton
      {...buttonProps}
      onClick={onClick}
      title={tooltip}
      aria-current={selected || undefined}
      className={cn(shape, 'whitespace-nowrap')}
    >
      {body}
    </RowButton>
  )
}

/**
 * A titled run of rows in a list (DIRECTION.md `.sec`): a 26px caption heading in the third text colour with an
 * optional lead (a host's dot, a small icon) and a plain count, then its rows.
 */
export function RowSection({
  title,
  lead,
  count,
  children,
  className,
}: {
  title: string
  lead?: ReactNode
  count?: number
  children: ReactNode
  className?: string
}) {
  return (
    <section aria-label={title} className={cn('flex flex-col', className)}>
      <h2 className="m-0 mt-2.5 flex h-[26px] min-w-0 flex-none items-center gap-1.5 px-2 text-caption font-medium text-(--text-3)">
        {lead}
        <span className="min-w-0 truncate">{title}</span>
        {count !== undefined && <span className="flex-none font-normal tabular-nums">{count}</span>}
      </h2>
      {children}
    </section>
  )
}
