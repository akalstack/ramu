import type { ComponentProps, ReactNode } from 'react'
import { cn } from 'cn'
import { RowButton } from './row-button'
import { CountBadge } from './count-badge'
import { SelectionGlide } from './selection-glide'
import { OfflineMark } from './offline-mark'
import { pickThen, useChosen } from '../lib/selection'

type RowProps = {
  /** The lead slot, 18px square: a `StatusGlyph`, an emoji or a 16px line icon. */
  lead?: ReactNode
  title: ReactNode
  /** A quiet reason after the title (under it when `lines` is 2); it truncates before the title does. */
  reason?: ReactNode
  /**
   * 2 puts the reason on its own line under the title, so a long title keeps the whole first line: the lists of a page
   * (Work, Needs you, Pull requests, Issues, Routines, Artifacts) read this way. 48px tall.
   */
  lines?: 1 | 2
  /**
   * Fixed-width columns between the text and the meta (a stage, a diff, a host mark), each sized by its caller so a list
   * of rows lines them up. They never shrink; the reason and then the title give way first.
   */
  aside?: ReactNode
  /** Right-aligned meta: a time, a count, a host. Times use tabular numbers. */
  meta?: ReactNode
  /**
   * One icon button (`icon-xs`) for a two-line row that opens something. It takes the meta's place at the end of the
   * first line while the row is pointed at or has keyboard focus. The place is always wide enough for either, so the
   * title never moves and the two never meet.
   */
  action?: ReactNode
  /**
   * `nav` is 30px (sidebar and other navigation), `content` 36px (lists in a pane), `dense` 28px (a long section list
   * that must fit without scrolling, such as Settings').
   */
  height?: 'nav' | 'content' | 'dense'
  selected?: boolean
  /** The row is what this device last read from a host that is offline now: a quieter title and a small mark. */
  offline?: boolean
  /**
   * For a list whose rows each open a view: the group's name and this row's key in it. The row looks selected from the
   * click on, before its view is drawn, and the group's one highlight glides to it.
   */
  choice?: { group: string; key: string; className?: string }
  className?: string
}

/** The meta of a row with an action: as wide as the button at least, and away while the button shows. */
const META_BEHIND_ACTION =
  'min-w-6 text-right group-hover/list-row:opacity-0 group-has-focus-visible/list-row:opacity-0'
/**
 * The button over the meta, 24px on the 20px first line and clear of the second. It lies beside the row's own button, since one
 * button can't hold another, and swaps with the meta at once: a fade would draw one over the other.
 */
const ACTION_CLASS =
  'row-action pointer-events-none absolute top-[3px] right-2 flex size-6 opacity-0 group-hover/list-row:pointer-events-auto group-hover/list-row:opacity-100 group-has-focus-visible/list-row:pointer-events-auto group-has-focus-visible/list-row:opacity-100'

/**
 * The one list row (docs/contributing/ui.md "One row everywhere"): lead, title, quiet reason and right-aligned meta.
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
  lines = 1,
  aside,
  meta,
  action,
  height = 'content',
  selected: open = false,
  offline = false,
  choice,
  className,
  onClick,
  ...rest
}: RowProps &
  Omit<ComponentProps<typeof RowButton>, 'title' | 'children' | 'size' | 'stacked'> & {
    /**
     * Details the row does not show, such as a provider and status. Never repeat the title here: a text title already
     * shows its full text on hover while it is cut off.
     */
    tooltip?: string
  }) {
  const { tooltip: asked, ...buttonProps } = rest
  const selected = useChosen(choice?.group, choice?.key ?? '', open)
  // A tooltip that only repeats the title moves onto the title, where Ramu's tooltip shows it only while it is cut off.
  const titleTip = typeof title === 'string' && (!asked?.trim() || asked.trim() === title.trim()) ? title : undefined
  const tooltip = titleTip === undefined ? asked : undefined
  const has = (node: ReactNode) => node !== undefined && node !== null && node !== false
  const asideSpan = (offline || has(aside)) && (
    <span className="row-aside flex flex-none items-center gap-2.5 text-caption text-muted-foreground">
      {offline && <OfflineMark />}
      {aside}
    </span>
  )
  const titleTone = offline ? 'text-muted-foreground' : 'text-foreground'
  // On two lines the time has the title line's end to itself, so it shows whole ("Dec 5"), never cut.
  const metaSpan = (has(meta) || has(action)) && (
    <span
      className={cn(
        'row-meta text-caption text-(--text-3) tabular-nums',
        has(action) && META_BEHIND_ACTION,
        // Text truncates; a mark (a needs-you glyph, a dot) keeps its whole shape, halo included.
        lines === 2
          ? 'flex-none whitespace-nowrap'
          : typeof meta === 'string' || typeof meta === 'number'
            ? 'min-w-0 max-w-[40%] shrink truncate'
            : 'flex flex-none items-center',
      )}
    >
      {meta}
    </span>
  )
  const leadSpan = lead !== undefined && (
    <span className="row-lead grid size-[18px] flex-none place-items-center text-[length:14px] leading-none text-muted-foreground">
      {lead}
    </span>
  )
  // Two lines read as a mail list: the title and its time on the first, the reason and the columns on the second, each
  // on the line it belongs to rather than floating between them.
  const body =
    lines === 2 ? (
      <>
        {leadSpan}
        <span className="row-text flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden whitespace-nowrap">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className={cn('row-title min-w-0 flex-1 truncate', titleTone)} title={titleTip}>
              {title}
            </span>
            {metaSpan}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="row-reason min-w-0 flex-1 truncate text-caption text-muted-foreground">
              {has(reason) ? reason : null}
            </span>
            {asideSpan}
          </span>
        </span>
      </>
    ) : (
      <>
        {leadSpan}
        <span className="row-text flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden whitespace-nowrap">
          <span
            className={cn('row-title min-w-0 shrink-0 basis-auto truncate [max-width:100%]', titleTone)}
            title={titleTip}
          >
            {title}
          </span>
          {has(reason) && (
            <span className="row-reason min-w-0 flex-1 truncate text-caption text-muted-foreground">{reason}</span>
          )}
        </span>
        {asideSpan}
        {metaSpan}
      </>
    )
  const shape = cn(
    'list-row flex w-full min-w-0 flex-none items-center gap-2 overflow-hidden rounded-(--radius-row) px-2 py-0',
    lines === 2
      ? 'h-12 min-h-12 items-start py-1.5 [&_.row-lead]:h-5'
      : height === 'nav'
        ? 'h-(--row-nav) min-h-(--row-nav)'
        : height === 'dense'
          ? 'h-7 min-h-7'
          : 'h-(--row-content) min-h-(--row-content)',
    'text-[length:var(--font-control)]',
    choice ? 'relative isolate overflow-visible' : selected && 'bg-(--selected)',
    className,
  )
  if (!onClick)
    return (
      <div className={shape} title={tooltip} data-selected={selected || undefined}>
        {body}
      </div>
    )
  const button = (
    <RowButton
      {...buttonProps}
      onClick={choice ? (event) => pickThen(choice.group, choice.key, () => onClick(event)) : onClick}
      title={tooltip}
      aria-current={selected || undefined}
      className={cn(
        shape,
        'whitespace-nowrap',
        choice && selected && 'hover:bg-transparent',
        // The row stays lit while the pointer is on its button.
        has(action) && !selected && 'group-hover/list-row:bg-hover',
      )}
    >
      {choice && selected && <SelectionGlide group={choice.group} className={choice.className ?? 'bg-(--selected)'} />}
      {body}
    </RowButton>
  )
  if (!has(action)) return button
  return (
    <div className="group/list-row relative flex-none">
      {button}
      <span className={ACTION_CLASS}>{action}</span>
    </div>
  )
}

/**
 * A titled run of rows in a list: a 26px caption heading in the third text colour with an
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
        <span className="min-w-0 truncate" title={title}>
          {title}
        </span>
        <CountBadge count={count} showZero />
      </h2>
      {children}
    </section>
  )
}
