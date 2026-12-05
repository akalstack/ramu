import { CircleAlert } from '@/icons'
import { Message, MessageContent } from '@/components/ui/message'
import { Button } from '@/components/desktop-button'
import { t as translate } from '../../../i18n'
import { Attachments } from '../../../composer/Attachments'
import { UserBubble, USER_MARKDOWN_CLASS } from './UserMessage'
import { ReferenceText } from '../../../chat/ChatReferences'
import type { Attachment } from '@ramu/shared/types'
import { unsentReason } from '../lib/messages'
import type { PendingSubmission as Submission } from '../lib/pendingSubmission'
import { useSentRise } from '../../../chat/ChatMotion'

/**
 * A message shown the moment it is sent; the host's copy replaces it without a second one. A send that failed stays in
 * place, dimmed and marked, with Retry, Edit (in the message box, sent again in its place once saved) and Remove.
 */
export function PendingSubmission({
  submission,
  onRetry,
  editing = false,
  onEdit,
  onRemove,
}: {
  submission: Submission
  /** Open in the message box, so it is not sent again until it is saved. */
  editing?: boolean
  onRetry: () => void
  onEdit: () => void
  onRemove: () => void
}) {
  const failed = submission.state === 'failed'
  return (
    <SentMessage text={submission.text} attachments={submission.attachments} start failed={failed}>
      {failed && (
        <div className="flex flex-wrap items-center justify-end gap-1 text-control text-muted-foreground" role="alert">
          <CircleAlert size={13} className="flex-none text-bad" aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{unsentReason(submission.error)}</span>
          <Button variant="ghost" size="xs" disabled={editing} onClick={onRetry}>
            {translate('Retry')}
          </Button>
          <Button variant="ghost" size="xs" disabled={editing} onClick={onEdit}>
            {translate('Edit')}
          </Button>
          <Button variant="ghost" size="xs" onClick={onRemove}>
            {translate('Remove')}
          </Button>
        </div>
      )}
    </SentMessage>
  )
}

/**
 * A message this device sent that the host has not echoed yet, drawn as the host's copy will be. `start` begins its rise
 * from the message box; a copy shown in its place later (`start` false) carries the same rise on.
 */
export function SentMessage({
  text,
  attachments,
  start,
  failed = false,
  children,
}: {
  text: string
  attachments: Attachment[]
  start: boolean
  failed?: boolean
  children?: React.ReactNode
}) {
  const rise = useSentRise<HTMLDivElement>(start)
  return (
    // Spaced and sized as the host's copy is (UserShell), so the bubble neither moves nor re-wraps when it takes over.
    <Message align="end" className="mt-3.5" aria-busy={!failed}>
      <MessageContent ref={rise} className="max-w-[86%] origin-bottom-right items-end">
        <div className={`flex max-w-full min-w-0 flex-col items-end gap-2 ${failed ? 'opacity-60' : ''}`}>
          {attachments.length > 0 && <Attachments files={attachments} />}
          {text && (
            <UserBubble>
              <ReferenceText text={text} className={USER_MARKDOWN_CLASS} />
            </UserBubble>
          )}
        </div>
        {children}
      </MessageContent>
    </Message>
  )
}
