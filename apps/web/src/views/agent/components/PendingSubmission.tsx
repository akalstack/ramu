import { useState } from 'react'
import { ChevronDown, CircleAlert, Pencil } from '@/icons'
import { Message, MessageContent } from '@/components/ui/message'
import { Button } from '@/components/desktop-button'
import { t as translate } from '../../../i18n'
import { Attachments } from '../../../composer/Attachments'
import { UserBubble, USER_MARKDOWN_CLASS } from './UserMessage'
import { ReferenceText } from '../../../chat/ChatReferences'
import type { Attachment } from '@ramu/shared/types'
import { unsentDetail, unsentReason } from '../lib/messages'
import type { PendingSubmission as Submission } from '../lib/pendingSubmission'
import { useSentRise } from '../../../chat/ChatMotion'
import { MessageActions } from './MessageActions'
import { MessageTime } from './MessageTime'
import { CopyButton } from './CopyButton'
import { ICON_BUTTON_CLASS } from '../styles'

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
  const detail = failed ? unsentDetail(submission.error) : null
  const [showDetail, setShowDetail] = useState(false)
  return (
    <SentMessage
      text={submission.text}
      attachments={submission.attachments}
      at={submission.sentAt}
      start
      failed={failed}
    >
      {failed ? (
        <>
          <div
            className="flex flex-wrap items-center justify-end gap-1 text-control text-muted-foreground"
            role="alert"
          >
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
            {detail && (
              <Button
                variant="ghost"
                size="xs"
                aria-expanded={showDetail}
                onClick={() => setShowDetail((value) => !value)}
              >
                {showDetail ? translate('Hide details') : translate('Details')}
                <ChevronDown aria-hidden="true" className={showDetail ? 'rotate-180' : undefined} />
              </Button>
            )}
          </div>
          {showDetail && detail && (
            <pre className="m-0 max-h-32 overflow-auto rounded-(--radius-s) bg-fill p-2 text-left font-mono text-caption whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere] select-text">
              {detail.slice(0, 2000)}
            </pre>
          )}
        </>
      ) : undefined}
    </SentMessage>
  )
}

/**
 * A message this device sent that the host has not echoed yet, drawn as the host's copy will be, its time, copy and edit
 * row included (edit waits for the host's copy), so nothing under it moves when the host's copy takes its place. `start`
 * begins its rise from the message box; a copy shown in its place later (`start` false) carries the same rise on.
 */
export function SentMessage({
  text,
  attachments,
  at,
  start,
  failed = false,
  note,
  children,
}: {
  text: string
  attachments: Attachment[]
  /** When it was sent, shown where the host's copy shows its time. */
  at?: number
  start: boolean
  failed?: boolean
  /** Drawn in place of the bubble when the message reads as something else once sent (answers to questions). */
  note?: React.ReactNode
  /**
   * The row under the bubble while the message is not the host's yet (a steer's actions, a failed send's reason). A
   * steer's is the same height as the time and copy row that replaces it, so the bubble's bottom does not move.
   */
  children?: React.ReactNode
}) {
  const rise = useSentRise<HTMLDivElement>(start)
  return (
    // Spaced and sized as the host's copy is (UserShell), so the bubble neither moves nor re-wraps when it takes over.
    <Message align="end" className="mt-3.5" aria-busy={!failed}>
      <MessageContent ref={rise} className="max-w-[86%] origin-bottom-right items-end gap-2">
        <div className={`flex max-w-full min-w-0 flex-col items-end gap-2 ${failed ? 'opacity-60' : ''}`}>
          {attachments.length > 0 && <Attachments files={attachments} />}
          {note}
          {text && (
            <UserBubble>
              <ReferenceText text={text} className={USER_MARKDOWN_CLASS} />
            </UserBubble>
          )}
        </div>
        {children ??
          (!failed && (
            <MessageActions latest className="mt-0.5 mr-1">
              <MessageTime at={at} />
              <CopyButton text={text} />
              <Button
                variant="ghost"
                size="icon-xs"
                className={`${ICON_BUTTON_CLASS} copy-btn`}
                aria-label={translate('Edit message')}
                disabled
              >
                <Pencil size={14} />
              </Button>
            </MessageActions>
          ))}
      </MessageContent>
    </Message>
  )
}
