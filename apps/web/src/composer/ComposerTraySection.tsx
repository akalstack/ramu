import type { ComponentProps, MouseEvent, ReactNode } from 'react'
import { ChevronUp } from '@/icons'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { trayChip } from '@ramu/shared/chat/trayChip'
import { useInTrayStack, useTraySection } from './TrayStack'

/**
 * One accessible disclosure treatment for questions, the message queue and live work.
 *
 * Inside a `TrayStack` the section is a chip in the tray's row; opening it shows its content above the row, in place,
 * so the transcript makes room and no message is covered. The chip is the only title, and the section's actions join
 * the end of the row while it is open. Elsewhere it is a full-width row that opens in place.
 * Every chip follows `trayChip`'s one rule for its count, green dot and amber badge.
 */
export function ComposerTraySection({
  title,
  live = false,
  needsYou = false,
  icon,
  count,
  actions,
  children,
  className,
  open: controlled,
  defaultOpen,
  onOpenChange,
  'aria-label': name,
  ...props
}: Omit<ComponentProps<typeof Collapsible>, 'title' | 'onOpenChange'> & {
  title: ReactNode
  /** The work is happening right now, such as an agent driving the browser; the chip shows a green dot. */
  live?: boolean
  /** Something in it waits on the person; the chip shows the amber badge instead of the dot or a count. */
  needsYou?: boolean
  icon: ReactNode
  /** How many items the section holds, shown once: after the chip's name as "Name · 3", never in its card. */
  count?: number
  actions?: ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  // A section whose caller does not hold its state takes the stack's, so opening it closes the stack's other one.
  const [stacked, setStacked] = useTraySection(defaultOpen ?? false)
  const inStack = useInTrayStack()
  const mark = trayChip({ count, live, needsYou })
  const open = controlled ?? stacked
  const setOpen = (next: boolean) => {
    if (controlled === undefined) setStacked(next)
    onOpenChange?.(next)
  }
  const label = (text: ReactNode, shown: number | null = count ?? null) => (
    <span className="composer-tray-title">
      {text}
      {shown !== null && (
        <>
          <span aria-hidden className="composer-tray-count-dot">
            ·
          </span>
          <span className="composer-tray-count">{shown}</span>
        </>
      )}
    </span>
  )
  if (inStack)
    return (
      <Collapsible
        className={cn('composer-tray-section composer-tray-chip', className)}
        open={open}
        onOpenChange={setOpen}
        {...props}
      >
        <CollapsibleTrigger render={<Button variant="ghost" />} className="composer-tray-chip-trigger">
          {icon}
          {label(title, mark.count)}
          {mark.mark === 'needs-you' ? (
            <StatusGlyph status="needs-you" size={12} />
          ) : (
            // A still green dot: a chip that spins beside the message box pulls the eye from the conversation.
            mark.mark === 'live' && <span aria-hidden className="composer-tray-live" />
          )}
        </CollapsibleTrigger>
        {open && actions && <div className="composer-tray-actions">{actions}</div>}
        <CollapsibleContent
          keepMounted
          className="composer-tray-card"
          role="group"
          aria-label={name}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            setOpen(false)
          }}
        >
          <div className="composer-tray-details">{children}</div>
        </CollapsibleContent>
      </Collapsible>
    )
  return (
    <Collapsible
      className={cn('composer-tray-section', className)}
      open={open}
      onOpenChange={setOpen}
      aria-label={name}
      {...props}
    >
      <div className="composer-tray-header row-fill">
        <CollapsibleTrigger render={<Button variant="ghost" />} className="composer-tray-trigger row-main">
          {icon}
          {label(title)}
          {/* The section opens upward from the message box: up to open it, down once open. */}
          <ChevronUp className="composer-tray-chevron" />
        </CollapsibleTrigger>
        {actions && <div className="composer-tray-actions">{actions}</div>}
      </div>
      <CollapsibleContent keepMounted className="composer-tray-panel">
        <div className="composer-tray-details">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * A tray section's list of rows: it scrolls down once it is taller than a few rows, and never sideways. The rows keep
 * their own height, since a flex column would otherwise squeeze two-line rows into each other instead of scrolling.
 */
export const TRAY_LIST_CLASS =
  'm-0 flex max-h-60 list-none flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain p-0 [&>li]:flex-none'

/**
 * One row of a tray section, the same in every one: the status glyph or icon in the lead, the whole name in the UI
 * font (wrapping, up to three lines), its state or command line quietly under it, and the
 * row's actions (Stop, Close, Cancel) in its trailing slot. The actions show while the pointer or focus is on the row,
 * as the agents panel's Stop does; a device without hover shows them always.
 */
export function TrayRow({
  lead,
  title,
  tooltip,
  detail,
  actions,
  onClick,
  onAuxClick,
  onContextMenu,
  onKeyDown,
  menu,
  disabled,
  label,
}: {
  lead: ReactNode
  title: string
  /** The row's tooltip when the whole title is not all it should say; the title by default. */
  tooltip?: string
  detail?: ReactNode
  actions?: ReactNode
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  /** A middle click, such as opening a server in the person's own browser. */
  onAuxClick?: (event: MouseEvent<HTMLButtonElement>) => void
  onContextMenu?: (event: MouseEvent<HTMLLIElement>) => void
  onKeyDown?: (event: React.KeyboardEvent<HTMLLIElement>) => void
  menu?: ReactNode
  disabled?: boolean
  /** The row's accessible name when it opens something, such as "Open output". */
  label?: string
}) {
  const has = (node: ReactNode) => node !== undefined && node !== null && node !== false
  return (
    <li
      className={cn(
        'composer-tray-row group/tray-row flex min-h-12 min-w-0 items-center gap-1 rounded-(--radius-s) pr-1.5',
        onClick && !disabled && 'row-fill',
      )}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      {menu}
      <Row
        lines={2}
        className="row-main h-auto min-h-12 w-auto min-w-0 flex-1 rounded-(--radius-s) bg-transparent py-1 hover:bg-transparent [&_.row-title]:line-clamp-3 [&_.row-title]:[overflow-wrap:anywhere] [&_.row-title]:whitespace-normal"
        lead={lead}
        title={title}
        reason={detail}
        tooltip={tooltip ?? title}
        {...(onClick ? { onClick, onAuxClick, disabled, 'aria-label': label ? `${label}: ${title}` : undefined } : {})}
      />
      {has(actions) && (
        <span className="flex flex-none items-center gap-0.5 opacity-0 group-has-focus-visible/tray-row:opacity-100 group-hover/tray-row:opacity-100 [@media(hover:none)]:opacity-100">
          {actions}
        </span>
      )}
    </li>
  )
}

/** A card's one quiet line for an empty list or a host that is offline, in the rows' inset. */
export function TrayNote({ children, tone = 'quiet' }: { children: ReactNode; tone?: 'quiet' | 'bad' }) {
  return (
    <p
      role={tone === 'bad' ? 'alert' : 'status'}
      // Joined by hand: merging classes reads `text-caption` as a colour and drops it for the tone.
      className={`m-0 px-2 py-1.5 text-caption ${tone === 'bad' ? 'text-bad' : 'text-muted-foreground'}`}
    >
      {children}
    </p>
  )
}
