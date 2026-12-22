import { useState, type ReactNode } from 'react'
import { CardActions, CardFold, CardHeader, TranscriptCard } from './TranscriptCard'

/**
 * Words longer than this, or on more lines than `LONG_LINES`, fold to a few lines with Show more, so a long message
 * from elsewhere never pushes the conversation out of view.
 */
const LONG_WORDS = 600
const LONG_LINES = 10

export const isLongMessage = (text: string) => text.length > LONG_WORDS || text.split('\n').length > LONG_LINES

/**
 * The one look for user input the person did not type (another thread, a chat app, a routine, Ramu itself): full
 * width and left-aligned like the agent's side, on the shared TranscriptCard surface, under a CardHeader with its
 * mark and name. The person's own messages keep the right-aligned bubble, so who said what reads at a glance.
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
    <TranscriptCard label={label} role="note" className={className} data-incoming="" {...data}>
      <CardHeader icon={icon} title={<span data-incoming-sender="">{sender}</span>} meta={meta} at={at} />
      {(lead || (body && (more !== 'hidden' || open))) && (
        <div className="flex min-w-0 flex-col gap-1.5 px-3.5 pb-3 pl-[38px]">
          {lead}
          {body && (more !== 'hidden' || open) && <CardFold folded={more === 'long' && !open}>{body}</CardFold>}
        </div>
      )}
      {more && body && <CardActions more={{ open, onToggle: () => setOpen(!open) }} />}
    </TranscriptCard>
  )
}
