import type { ReactNode } from 'react'
import { BellRing, CalendarClock } from '@/icons'
import type { MessageOrigin } from '@ramu/shared/types'
import { messageSender, senderLabel, senderLine } from '@ramu/shared/chat/messageSender'
import { ramuMessageShown } from '@ramu/shared/chat/ramuMessages'
import { t, useLanguage } from '../../../i18n'
import { MarkdownText } from '../../../chat/MarkdownText'
import { IncomingMessage } from '../../../chat/IncomingMessage'
import { CardTime } from '../../../chat/CardTime'
import { TranscriptRow } from '../../../chat/TranscriptRow'

/**
 * A message Ramu sent the thread by itself (a check failed, a review came). A routine's
 * words are what the person wrote for it, so they show as an incoming message. A message whose news the person sees
 * elsewhere (a command's row) is left out. Anything else is one quiet row: what happened, said to the person, which
 * opens to the instructions the agent read, since they are written for the agent.
 */
export function RamuEventRow({
  from,
  at,
  status,
}: {
  from: Extract<MessageOrigin, { kind: 'ramu' }>
  at?: number
  /** Where the message stands while it waits, with its actions. */
  status?: ReactNode
}) {
  useLanguage()
  const sender = messageSender(from)
  const label = senderLabel(sender as Exclude<typeof sender, { kind: 'person' }>, t)
  const detail = from.detail ?? ''
  // Written for the agent: only news the person sees nowhere else shows.
  if (!ramuMessageShown(from)) return null
  if (sender.kind === 'routine')
    return (
      <IncomingMessage
        label={label}
        icon={<CalendarClock />}
        {...senderLine(sender, t)}
        at={at}
        text={detail}
        status={status}
        data-incoming-kind="routine"
      />
    )
  const summary = t(from.title, from.values)
  return (
    <TranscriptRow
      label={`${label}: ${summary}`}
      role="note"
      icon={<BellRing />}
      title={summary}
      aside={at !== undefined && <CardTime at={at} />}
      status={status}
      data-incoming-kind="ramu"
    >
      {detail && (
        <MarkdownText density="compact" className="msg assistant text-muted-foreground">
          {detail}
        </MarkdownText>
      )}
    </TranscriptRow>
  )
}
