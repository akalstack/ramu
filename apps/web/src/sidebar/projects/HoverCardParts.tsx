import { cn } from 'cn'
import type { ReactNode } from 'react'
import { Button } from '@/components/desktop-button'
import { HoverCardContent } from '@/components/ui/hover-card'
import { ChevronRight, Pin, PinOff } from '@/icons'
import { t } from '../../i18n'

/** The card beside a row of the sidebar: up to three groups of one-line rows, with a thin line between them. */
export function RowCard({ instant, children }: { instant?: boolean; children: ReactNode }) {
  return (
    <HoverCardContent
      data-warm={instant || undefined}
      side="right"
      align="start"
      sideOffset={6}
      alignOffset={-4}
      className="row-hover-card relative z-1200 flex w-[320px] max-w-[calc(100vw_-_24px)] flex-col divide-y divide-(--line) rounded-(--radius-m) p-0"
    >
      {children}
    </HoverCardContent>
  )
}

export const CardGroup = ({ children }: { children: ReactNode }) => (
  <div className="flex min-w-0 flex-col p-1 empty:hidden">{children}</div>
)

/** The name at the top, with Pin at its right edge where the person may pin it. */
export function CardTitle({
  icon,
  title,
  note,
  lines = 1,
  pinned,
  pinLabel,
  onPin,
}: {
  icon?: ReactNode
  title: string
  /** Said under the whole title in the tooltip. */
  note?: string
  lines?: 1 | 2
  pinned: boolean
  /** Names what is pinned, for those who listen. */
  pinLabel: string
  onPin?: () => void
}) {
  return (
    <div className="flex min-w-0 items-start gap-2 py-0.5 pr-0.5 pl-1.5">
      {icon && <span className="grid h-5 w-3.5 flex-none place-items-center text-muted-foreground">{icon}</span>}
      <strong
        className={cn(
          'min-w-0 flex-1 text-control leading-5 font-semibold',
          lines === 2 ? 'line-clamp-2 [overflow-wrap:anywhere]' : 'truncate',
        )}
        title={[title, note].filter(Boolean).join('\n')}
      >
        {title}
      </strong>
      {onPin && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-5 flex-none text-muted-foreground"
          aria-label={pinLabel}
          title={t(pinned ? 'Unpin' : 'Pin')}
          onClick={(event) => {
            event.stopPropagation()
            onPin()
          }}
        >
          {pinned ? <PinOff size={14} /> : <Pin size={14} />}
        </Button>
      )}
    </div>
  )
}

/**
 * One fact: an icon and its value on one line. What the icon stands for is its tooltip and its name for those who
 * listen. With `onOpen` the row is a button that lights up and ends in an arrow; without, it is plain text.
 */
export function CardRow({
  icon,
  name,
  title,
  onOpen,
  children,
}: {
  icon?: ReactNode
  /** What the icon stands for. */
  name?: string
  /** The whole value, for the tooltip of a line that is cut. */
  title?: string
  onOpen?: () => void
  children: ReactNode
}) {
  const body = (
    <>
      <span
        className="grid h-full w-3.5 flex-none place-items-center text-muted-foreground [&_svg]:size-3.5"
        title={name}
      >
        {icon}
        {name && <span className="sr-only">{name}: </span>}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1 text-left">{children}</span>
      {onOpen && (
        <ChevronRight size={12} className="size-3! flex-none text-muted-foreground" aria-hidden="true" data-opens="" />
      )}
    </>
  )
  const look = 'flex h-6 min-h-0 w-full min-w-0 items-center gap-2 px-1.5 py-0 text-caption font-normal text-foreground'
  if (!onOpen)
    return (
      <div className={look} title={title}>
        {body}
      </div>
    )
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(look, 'justify-start rounded-(--radius-s) hover:bg-hover')}
      title={title}
      onClick={(event) => {
        // The card belongs to its row, which opens on a click.
        event.stopPropagation()
        onOpen()
      }}
    >
      {body}
    </Button>
  )
}

export const CardText = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={cn('min-w-0 truncate', className)}>{children}</span>
)

/** The end of a path says which folder it is, so a long one loses its start. */
export const CardPath = ({ path }: { path: string }) => (
  <span className="block min-w-0 truncate text-left text-muted-foreground [direction:rtl]">
    <bdi>{path}</bdi>
  </span>
)
