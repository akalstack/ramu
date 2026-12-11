import { BellRing, CalendarClock } from '@/icons'
import type { MessageOrigin } from '@ramu/shared/types'
import { messageSender, senderLabel } from '@ramu/shared/chat/messageSender'
import { t, useLanguage } from '../../../i18n'
import { MarkdownText } from '../../../chat/MarkdownText'
import { IncomingMessage, isLongMessage } from '../../../chat/IncomingMessage'

/**
 * A message Ramu sent the thread by itself (a check failed, a review came, a routine ran), as an incoming message:
 * "Ramu" or "Routine · <name>" on the sender line, what happened under it, and the full message the agent read one
 * Show more away. A routine's words are what the person wrote for it, so they show, clamped when long.
 */
export function RamuEventRow({ from, at }: { from: Extract<MessageOrigin, { kind: 'ramu' }>; at?: number }) {
  useLanguage()
  const sender = messageSender(from)
  const label = senderLabel(sender as Exclude<typeof sender, { kind: 'person' }>, t)
  const detail = from.detail ?? ''
  const body = detail ? (
    <MarkdownText density="compact" className="msg assistant text-foreground">
      {detail}
    </MarkdownText>
  ) : undefined
  if (sender.kind === 'routine')
    return (
      <IncomingMessage
        label={label}
        icon={<CalendarClock />}
        sender={label}
        at={at}
        body={body}
        more={isLongMessage(detail) ? 'long' : undefined}
        data-incoming-kind="routine"
      />
    )
  return (
    <IncomingMessage
      label={`${label}: ${t(from.title, from.values)}`}
      icon={<BellRing />}
      sender={label}
      at={at}
      lead={<span className="[overflow-wrap:anywhere] text-foreground">{t(from.title, from.values)}</span>}
      body={body}
      more={body ? 'hidden' : undefined}
      data-incoming-kind="ramu"
    />
  )
}
