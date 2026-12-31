import { withChatAppQuote } from '@ramu/shared/chat/chatAppQuote'
import { copiedMessage, messageSender } from '@ramu/shared/chat/messageSender'
import { userMessageShown } from '@ramu/shared/chat/messageShown'
import type { ThreadReportOrigin } from '@ramu/shared/types'
import { RamuEventRow } from './RamuEventRow'
import { ThreadMessageCard, type ThreadNews } from './StartedThreads'
import { UserMessage } from './UserMessage'
import { CopyButton } from './CopyButton'
import { MessageActions } from './MessageActions'
import { MessageTime } from './MessageTime'
import { Attachments } from '../../../composer/Attachments'
import { t } from '../../../i18n'

type Props = React.ComponentProps<typeof UserMessage> & {
  /** The reports of this message still to draw here, when a started thread's own row shows the others. */
  reports?: readonly ThreadReportOrigin[]
  /** What has come since for the threads it reports, and which of them have their card further up. */
  news?: ThreadNews
  later?: ReadonlySet<string>
  older?: ReadonlySet<string>
  /** The message right above is from the same sender, whose header names both. */
  follows?: boolean
}

/**
 * A message the thread received, from whoever sent it. Waiting and delivered messages are both drawn here, so one takes
 * its final layout as it appears, and only the row under it (`actions`) changes when the agent takes it.
 */
export function UserEntry({ reports, news, later, older, follows, ...props }: Props) {
  const { event: e, actions } = props
  const sender = messageSender(e.from)
  // Written for the agent, or nothing but Ramu's own words: nothing is drawn, so nothing goes under it either.
  if (!userMessageShown(e)) return null
  // Every report in it is on the row of the thread that sent it.
  if (reports && !reports.length) return null
  if (e.from && (e.from.kind === 'ramu' || sender.kind !== 'person')) {
    // Waiting, its place in line stands here; delivered, a row of the same height takes over.
    const words = e.from.kind === 'ramu' && sender.kind !== 'routine' ? undefined : e.from.detail
    const row =
      actions ??
      (e.steered || (words && e.from.kind !== 'thread-report') ? (
        <MessageActions>
          {/* The header that says when stands on the message above. */}
          {follows && <MessageTime at={e.at} />}
          {words && <CopyButton text={copiedMessage(e.from, words, t)} />}
        </MessageActions>
      ) : null)
    // An incoming message's bubble holds only words, so its files sit under it.
    const status = e.attachments?.length ? (
      <div className="flex min-w-0 flex-col items-end gap-1">
        <Attachments files={e.attachments} />
        {row}
      </div>
    ) : (
      row
    )
    const card =
      e.from.kind === 'ramu' ? (
        <RamuEventRow
          from={e.from}
          at={e.at}
          status={status}
          steered={e.steered}
          follows={follows}
          here={props.taskId}
        />
      ) : (
        <ThreadMessageCard
          from={e.from}
          at={e.at}
          reports={reports}
          news={news}
          later={later}
          older={older}
          here={props.taskId}
          status={status}
          steered={e.steered}
          follows={follows}
        />
      )
    return row ? <div className="group/message min-w-0">{card}</div> : card
  }
  // The person's own words from a chat app of theirs keep their bubble, showing what they wrote there.
  const via = sender.kind === 'person' ? sender.via : undefined
  return (
    <UserMessage
      {...props}
      event={via && sender.kind === 'person' ? { ...e, text: withChatAppQuote(e.from, sender.text ?? e.text, t) } : e}
      via={via}
      onEdit={via ? undefined : props.onEdit}
    />
  )
}
