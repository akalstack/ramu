import { useState } from 'react'
import { ChevronDown, CircleAlert, PenLine, Pencil, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { t as translate } from '../../../i18n'
import { UserMessage } from './UserMessage'
import type { Attachment } from '@ramu/shared/types'
import { unsentDetail, unsentReason, visibleText } from '../lib/messages'
import type { PendingSubmission as Submission } from '../lib/pendingSubmission'
import { MessageActions } from './MessageActions'
import { MessageTime } from './MessageTime'
import { CopyButton } from './CopyButton'
import { useFailedUploads } from '../../../composer/uploads'
import { ICON_BUTTON_CLASS } from '../styles'

/** A message this device still holds, waiting for files: what it says, and what can be done with it. */
export interface WaitingSend {
  note: string
  onEdit?: () => void
  onCancel?: () => void
}
const NONE: Attachment[] = []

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
  onSendWithout,
  waiting,
}: {
  submission: Submission
  /** Open in the message box, so it is not sent again until it is saved. */
  editing?: boolean
  onRetry: () => void
  onEdit: () => void
  onRemove: () => void
  /** Sends it without the files that did not get to the host. */
  onSendWithout: () => void
  /** While its files are on their way: how far they are, and what can still be done about it. */
  waiting?: WaitingSend | null
}) {
  const failed = submission.state === 'failed'
  const missing = useFailedUploads(failed ? submission.attachments : NONE)
  const rest = !!visibleText(submission.payload.outgoing).trim() || submission.attachments.length > missing.length
  const detail = failed ? unsentDetail(submission.error) : null
  const [showDetail, setShowDetail] = useState(false)
  return (
    <SentMessage
      text={submission.payload.outgoing}
      attachments={submission.attachments}
      at={submission.sentAt}
      start
      failed={failed}
      waiting={waiting}
      editing={editing}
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
            {missing.length > 0 && rest && (
              <Button
                variant="ghost"
                size="xs"
                disabled={editing}
                onClick={onSendWithout}
                className="min-w-0 max-w-full"
              >
                <span className="truncate">
                  {missing.length === 1
                    ? translate('Send without {0}', { 0: missing[0]!.name })
                    : translate('Send without the {0} files', { 0: missing.length })}
                </span>
              </Button>
            )}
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
            <pre className="m-0 max-h-32 overflow-y-auto rounded-(--radius-s) bg-fill p-2 text-left font-mono text-caption whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere] select-text">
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
  waiting,
  editing = false,
  children,
}: {
  /** As it goes to the host, so its quotes and attached context show as they will. */
  text: string
  attachments: Attachment[]
  /** When it was sent, shown where the host's copy shows its time. */
  at?: number
  start: boolean
  failed?: boolean
  waiting?: WaitingSend | null
  /** Open in the message box. */
  editing?: boolean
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
        failed ? null : waiting ? (
          <MessageActions latest className="gap-1 text-caption">
            <span className="min-w-0 truncate text-muted-foreground tabular-nums">
              {editing ? translate('Open in the message box') : waiting.note}
            </span>
            {!editing && waiting.onEdit && (
              <Button
                variant="ghost"
                size="icon-xs"
                className={ICON_BUTTON_CLASS}
                aria-label={translate('Edit message')}
                title={translate('Edit message')}
                onClick={waiting.onEdit}
              >
                <Pencil size={13} />
              </Button>
            )}
            {waiting.onCancel && (
              <Button
                variant="ghost"
                size="icon-xs"
                className={ICON_BUTTON_CLASS}
                aria-label={translate('Cancel message')}
                title={translate('Cancel message')}
                onClick={waiting.onCancel}
              >
                <X size={13} />
              </Button>
            )}
          </MessageActions>
        ) : (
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
