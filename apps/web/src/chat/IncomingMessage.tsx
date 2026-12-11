import { useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { CardActions, CardFold, CardTime } from './TranscriptCard'

/**
 * Words longer than this, or on more lines than `LONG_LINES`, fold to a few lines with Show more, so a long message
 * from elsewhere never pushes the conversation out of view.
 */
const LONG_WORDS = 600
const LONG_LINES = 10

export const isLongMessage = (text: string) => text.length > LONG_WORDS || text.split('\n').length > LONG_LINES

/**
 * The one look for user input the person did not type (another thread, a chat app, a routine, Ramu itself): full
 * width and left-aligned like the agent's side, on a quiet surface with a hairline border, under a sender line with
 * its mark and name. The person's own messages keep the right-aligned bubble, so who said what reads at a glance.
 */
export function IncomingMessage({
  label,
  icon,
  sender,
  meta,
  at,
  lead,
  body,
  more,
  className,
  ...data
}: {
  /** The sender line as plain words, for assistive tech. */
  label: string
  icon: ReactNode
  /** The sender line as drawn: plain words, or with the thread or person as a link. */
  sender: ReactNode
  meta?: ReactNode
  at?: number
  /** A line shown above the words even when they fold, such as what Ramu noticed. */
  lead?: ReactNode
  /** The words the agent received, folded when long. */
  body?: ReactNode
  /** Folds `body`: `hidden` keeps it closed until Show more, `long` clamps it. */
  more?: 'long' | 'hidden'
  className?: string
} & Record<`data-${string}`, string | undefined>) {
  const [open, setOpen] = useState(false)
  return (
    <section
      className={cn(
        'my-2 flex w-full min-w-0 flex-col rounded-(--radius-m) border border-line bg-surface text-control',
        className,
      )}
      role="note"
      aria-label={label}
      data-incoming=""
      {...data}
    >
      <header className="flex min-h-8 min-w-0 items-center gap-2 px-3 pt-1.5 text-caption text-muted-foreground">
        <span className="grid size-4 flex-none place-items-center [&>svg]:size-3.5" aria-hidden="true">
          {icon}
        </span>
        <span className="min-w-0 flex-initial truncate font-medium" data-incoming-sender="">
          {sender}
        </span>
        {meta ? <span className="min-w-0 flex-1 truncate">{meta}</span> : <span className="flex-1" />}
        {at !== undefined && <CardTime at={at} />}
      </header>
      {(lead || (body && (more !== 'hidden' || open))) && (
        <div className="flex min-w-0 flex-col gap-1 px-3 pb-2.5 pl-9 [&_.ramu-prose>:first-child]:mt-0 [&_.ramu-prose>:last-child]:mb-0">
          {lead}
          {body && (more !== 'hidden' || open) && <CardFold folded={more === 'long' && !open}>{body}</CardFold>}
        </div>
      )}
      {more && body && <CardActions more={{ open, onToggle: () => setOpen(!open) }} />}
    </section>
  )
}
