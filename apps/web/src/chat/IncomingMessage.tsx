import type { ReactNode } from 'react'
import { withoutSenderOpening } from '@ramu/shared/chat/eventMarks'
import { cn } from 'cn'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Message, MessageContent } from '@/components/ui/message'
import { t, useLanguage } from '../i18n'
import { useRememberedOpen } from '../views/agent/lib/openRows'
import { INCOMING_BUBBLE_CLASS, SENT_MESSAGE_CLASS } from '../views/agent/styles'
import { QuotedText } from './ChatReferences'
import { CardTime } from './CardTime'
import { ShowMore } from '@/components/show-more'
import { Folded } from './FoldedText'
import { MarkdownText } from './MarkdownText'

/** The lines a message shows before Show more. */
const LINES = 4

/**
 * The one look for what the agent was told by someone other than the person (another thread or project, a routine, a
 * chat app, Ramu): the person's bubble in place, width and corners, but outlined and not filled, under a header that
 * always names who sent it. `follows` leaves that header to the message right above, from the same sender.
 */
export function IncomingMessage({
  label,
  icon,
  name,
  sender = name,
  meta,
  steered = false,
  follows = false,
  at,
  text,
  quote,
  read,
  status,
  ...data
}: {
  /** The sender in plain words, for assistive tech. */
  label: string
  icon: ReactNode
  /** Who sent it. */
  name: string
  /** The name as drawn, where it opens the sender. */
  sender?: ReactNode
  meta?: ReactNode
  /** It changed a turn that was already running. */
  steered?: boolean
  follows?: boolean
  at?: number
  text: string
  /** The message it answers, drawn as a chip before its words. */
  quote?: string | null
  /** What the agent read, where `text` only says to the person what it was about. */
  read?: string
  /** Where the message stands while it waits, or its actions. */
  status?: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  useLanguage()
  const key = at === undefined ? undefined : `message:${label}:${at}`
  const [rest, setRest] = useRememberedOpen(read ? key : undefined)
  const words = withoutSenderOpening(text, name)
  return (
    <Message
      align="end"
      role="note"
      aria-label={label}
      className={cn(SENT_MESSAGE_CLASS, follows && '-mt-3')}
      data-incoming=""
      {...(follows ? { 'data-incoming-follows': '' } : {})}
      {...data}
    >
      <MessageContent className="w-auto max-w-[80%] items-end gap-2">
        <Bubble variant="outline" align="end" className="max-w-full">
          <BubbleContent className={INCOMING_BUBBLE_CLASS}>
            {!follows && (
              <div
                className="mb-1 flex min-w-0 items-center gap-1.5 text-caption leading-5 text-muted-foreground"
                data-incoming-header=""
              >
                <span className="flex-none [&>svg]:size-3.5!" aria-hidden="true">
                  {icon}
                </span>
                <span className="min-w-0 truncate font-medium text-foreground" data-incoming-sender="">
                  {sender}
                </span>
                {meta && <span className="min-w-0 shrink-[4] truncate">{meta}</span>}
                {steered && (
                  <span className="flex-none" data-incoming-steered="">
                    · {t('Steered')}
                  </span>
                )}
                {at !== undefined && (
                  <span className="ml-auto flex-none pl-3">
                    <CardTime at={at} />
                  </span>
                )}
              </div>
            )}
            <Folded text={words} lines={LINES} memoryKey={read ? undefined : key}>
              {quote ? (
                <QuotedText quote={quote} text={words} className="msg assistant text-foreground" />
              ) : (
                <MarkdownText className="msg assistant text-foreground">{words}</MarkdownText>
              )}
            </Folded>
            {read && (
              <>
                {rest && (
                  <MarkdownText density="compact" className="msg assistant mt-1 text-muted-foreground">
                    {read}
                  </MarkdownText>
                )}
                <ShowMore open={rest} onToggle={() => setRest(!rest)} />
              </>
            )}
          </BubbleContent>
        </Bubble>
        {status && (
          <div className="flex max-w-full min-w-0 justify-end" data-row-status="">
            {status}
          </div>
        )}
      </MessageContent>
    </Message>
  )
}
