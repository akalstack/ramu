import { useState } from 'react'
import { ChevronDown, CircleAlert, PenLine } from '@/icons'
import { Button } from '@/components/desktop-button'
import { t as translate } from '../../../i18n'
import { UserMessage } from './UserMessage'
import type { Attachment } from '@ramu/shared/types'
import { unsentDetail, unsentReason, visibleText } from '../lib/messages'
import type { PendingSubmission as Submission } from '../lib/pendingSubmission'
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
      text={submission.payload.outgoing}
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
  children,
}: {
  /** As it goes to the host, so its quotes and attached context show as they will. */
  text: string
  attachments: Attachment[]
  /** When it was sent, shown where the host's copy shows its time. */
  at?: number
  start: boolean
  failed?: boolean
  /** What a send that failed shows under the bubble, in place of the time and copy. */
  children?: React.ReactNode
}) {
  return (
    <UserMessage
      event={{ kind: 'user', text, ...(attachments.length ? { attachments } : {}), ...(at ? { at } : {}) }}
      latest
      start={start}
      failed={failed}
      busy={!failed}
      below={children}
      actions={
        failed ? null : (
          <MessageActions latest>
            <MessageTime at={at} />
            <CopyButton text={visibleText(text)} />
            <Button
              variant="ghost"
              size="icon-xs"
              className={`${ICON_BUTTON_CLASS} copy-btn`}
              aria-label={translate('Change message')}
              disabled
            >
              <PenLine size={14} />
            </Button>
          </MessageActions>
        )
      }
    />
  )
}
