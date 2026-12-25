import { messageSender } from '@ramu/shared/chat/messageSender'
import { userMessageShown } from '@ramu/shared/chat/messageShown'
import type { ThreadReportOrigin } from '@ramu/shared/types'
import { RamuEventRow } from './RamuEventRow'
import { ThreadMessageCard, type ThreadNews } from './StartedThreads'
import { UserMessage } from './UserMessage'
import { CopyButton } from './CopyButton'
import { MessageActions } from './MessageActions'

type Props = React.ComponentProps<typeof UserMessage> & {
  /** The reports of this message still to draw here, when a started thread's own row shows the others. */
  reports?: readonly ThreadReportOrigin[]
  /** What has come since for the threads it reports, and which of them have their card further up. */
  news?: ThreadNews
  later?: ReadonlySet<string>
}

/**
 * A message the thread received, from whoever sent it. Waiting and delivered messages are both drawn here, so one takes
 * its final layout as it appears, and only the row under it (`actions`) changes when the agent takes it.
 */
export function UserEntry({ reports, news, later, ...props }: Props) {
  const { event: e, actions } = props
  const sender = messageSender(e.from)
  // Written for the agent, or nothing but Ramu's own words: nothing is drawn, so nothing goes under it either.
  if (!userMessageShown(e)) return null
  // Every report in it is on the row of the thread that sent it.
  if (reports && !reports.length) return null
  if (e.from && (e.from.kind === 'ramu' || sender.kind !== 'person')) {
    // One that joined a running turn waited with a status row under it; it keeps a row of that height once delivered.
    const row =
      actions ??
      (e.steered ? (
        <MessageActions>
          {e.from.kind !== 'ramu' && e.from.detail && <CopyButton text={e.from.detail} />}
        </MessageActions>
      ) : null)
    const card =
      e.from.kind === 'ramu' ? (
        <RamuEventRow from={e.from} at={e.at} status={row} />
      ) : (
        <ThreadMessageCard
          from={e.from}
          at={e.at}
          reports={reports}
          news={news}
          later={later}
          here={props.taskId}
          status={row}
        />
      )
    return row ? <div className="group/message min-w-0">{card}</div> : card
  }
  // The person's own words from a chat app of theirs keep their bubble, showing what they wrote there.
  const via = sender.kind === 'person' ? sender.via : undefined
  return (
    <UserMessage
      {...props}
      event={via ? { ...e, text: sender.kind === 'person' && sender.text ? sender.text : e.text } : e}
      via={via}
      onEdit={via ? undefined : props.onEdit}
    />
  )
}
