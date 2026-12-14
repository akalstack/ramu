import { useState } from 'react'
import { BellRing, CalendarClock, ChevronDown, ChevronRight } from '@/icons'
import { Button } from '@/components/desktop-button'
import type { MessageOrigin } from '@ramu/shared/types'
import { messageSender, senderLabel } from '@ramu/shared/chat/messageSender'
import { ramuMessageShown } from '@ramu/shared/chat/ramuMessages'
import { useAllRamuMessages } from '../../../chat/ramuMessagesDisplay'
import { t, useLanguage } from '../../../i18n'
import { MarkdownText } from '../../../chat/MarkdownText'
import { IncomingMessage, isLongMessage } from '../../../chat/IncomingMessage'
import { CardTime } from '../../../chat/TranscriptCard'

/**
 * A message Ramu sent the thread by itself (a check failed, a review came, a conflict to fix while landing). A routine's
 * words are what the person wrote for it, so they show as an incoming message, clamped when long. A message whose news
 * the person sees elsewhere (the Deliver card, a command's row) is left out unless they chose Show Ramu's messages in
 * the thread's menu. Anything else is one quiet system line, like the compaction divider: what happened, said to the
 * person, with the instructions the agent read behind Details, since they are written for the agent.
 */
export function RamuEventRow({ from, at }: { from: Extract<MessageOrigin, { kind: 'ramu' }>; at?: number }) {
  useLanguage()
  const all = useAllRamuMessages()
  const sender = messageSender(from)
  const label = senderLabel(sender as Exclude<typeof sender, { kind: 'person' }>, t)
  const detail = from.detail ?? ''
  const body = detail ? (
    <MarkdownText density="compact" className="msg assistant text-foreground">
      {detail}
    </MarkdownText>
  ) : undefined
  // Written for the agent: only news the person sees nowhere else shows, unless they asked for all of Ramu's messages.
  if (!ramuMessageShown(from, all)) return null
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
  return <RamuNote summary={t(from.title, from.values)} sender={label} detail={detail} at={at} />
}

function RamuNote({ summary, sender, detail, at }: { summary: string; sender: string; detail: string; at?: number }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className="my-3 flex min-w-0 flex-col gap-1.5"
      role="note"
      aria-label={`${sender}: ${summary}`}
      data-incoming-kind="ramu"
    >
      <div className="flex min-w-0 items-center gap-3 text-control text-muted-foreground">
        <span className="h-px min-w-4 flex-1 bg-line" aria-hidden="true" />
        <span className="inline-flex min-w-0 items-center gap-2">
          <BellRing size={14} className="flex-none" aria-hidden="true" />
          <span className="min-w-0 truncate" title={summary}>
            {summary}
          </span>
          {at !== undefined && (
            <>
              <span aria-hidden="true">·</span>
              <CardTime at={at} />
            </>
          )}
          {detail && (
            <Button
              variant="ghost"
              size="xs"
              className="h-auto flex-none gap-0.5 px-1.5 text-caption text-muted-foreground"
              aria-expanded={open}
              onClick={() => setOpen((shown) => !shown)}
            >
              {t('Details')}
              {open ? <ChevronDown data-icon="inline-end" /> : <ChevronRight data-icon="inline-end" />}
            </Button>
          )}
        </span>
        <span className="h-px min-w-4 flex-1 bg-line" aria-hidden="true" />
      </div>
      {open && detail && (
        <div className="mx-auto w-full max-w-[min(640px,100%)] rounded-(--radius-m) bg-fill px-3 py-2 text-muted-foreground">
          <MarkdownText density="compact" className="msg assistant">
            {detail}
          </MarkdownText>
        </div>
      )}
    </div>
  )
}
