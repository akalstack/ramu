import type { ReactNode } from 'react'
import { questionPreview } from '@ramu/shared/chat/questions'
import { CardTime } from './CardTime'
import { MarkdownText } from './MarkdownText'
import { TranscriptRow } from './TranscriptRow'

/** A first line longer than this may be cut on the row, so the row opens to all of it. */
const ONE_LINE = 80

/**
 * The one look for user input the person did not type (another thread, a chat app, a routine): a row with its mark and
 * name and the first line of what it says, which opens to the whole message. The person's own messages keep the
 * right-aligned bubble, so who said what reads at a glance.
 */
export function IncomingMessage({
  label,
  icon,
  sender,
  meta,
  at,
  text,
  ...data
}: {
  /** The sender line as plain words, for assistive tech. */
  label: string
  icon: ReactNode
  /** The sender line as drawn: plain words, or with the thread or person as a link. */
  sender: ReactNode
  meta?: ReactNode
  at?: number
  /** The words the agent received. */
  text: string
} & Record<`data-${string}`, string | undefined>) {
  const words = text.trim()
  const first = questionPreview(words.split('\n')[0] ?? '')
  return (
    <TranscriptRow
      label={label}
      role="note"
      icon={icon}
      title={<span data-incoming-sender="">{sender}</span>}
      note={meta}
      ongoing
      aside={at !== undefined && <CardTime at={at} />}
      line={first ? { text: first, tone: 'muted', preview: true } : undefined}
      memoryKey={at === undefined ? undefined : `message:${label}:${at}`}
      data-incoming=""
      {...data}
    >
      {(words.includes('\n') || words.length > ONE_LINE) && (
        <MarkdownText density="compact" className="msg assistant text-foreground">
          {words}
        </MarkdownText>
      )}
    </TranscriptRow>
  )
}
