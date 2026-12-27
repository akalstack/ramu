import { useState, type ReactNode } from 'react'
import { Check, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import {
  resolvedApprovalDetail,
  type PermissionRequestEvent,
  type SavedApprovalScope,
} from '@ramu/shared/chat/resolvedApprovals'
import { t as translate, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { TOOL_SECTION_LABEL_CLASS } from '../styles'
import { textLanguage } from '@ramu/shared/chat/toolLanguage'
import { CommandBox, TOOL_TEXT_CLASS, ToolCode, ToolPart } from '../../../chat/ToolText'
import { FullAccessWhy } from './FullAccessWhy'

/**
 * Expanded detail for a resolved approval (allowed, denied, cancelled or expired), shared by standalone resolved
 * approval rows and approvals folded into a tool row.
 */
export function ResolvedApprovalDetail({
  event,
  outcome,
  pattern,
  embedded = false,
  shownTarget,
  renderMarkdown,
  onForget,
  busy = false,
  error = null,
}: {
  event: PermissionRequestEvent
  outcome: string | undefined
  pattern?: string
  /** Rendered inside a tool call's expanded card rather than a standalone approval disclosure. */
  embedded?: boolean
  /** The command the card already shows, so it is not repeated here. */
  shownTarget?: string
  renderMarkdown?: (text: string) => ReactNode
  onForget?: (scope: SavedApprovalScope) => void | Promise<void>
  busy?: boolean
  error?: string | null
}) {
  useLanguage()
  const [forgetBusy, setForgetBusy] = useState(false)
  const [forgetError, setForgetError] = useState<string | null>(null)

  const detail = resolvedApprovalDetail(event, outcome, pattern)
  const isAllowed = detail.outcome.state === 'allowed'
  const isDenied = detail.outcome.state === 'denied'

  const runForget = async () => {
    if (!detail.outcome.savedScope || !onForget) return
    setForgetBusy(true)
    setForgetError(null)
    try {
      await onForget(detail.outcome.savedScope)
    } catch (reason) {
      setForgetError(errorText(reason))
    } finally {
      setForgetBusy(false)
    }
  }

  const shownError = error || forgetError
  const hasReasons = detail.reasons.length > 0 || !!detail.fullAccess || !!detail.reviewRule
  const showOutward = !embedded && !!event.outward
  const showExtraDetails = !embedded && !!detail.extraDetails

  return (
    <div className="resolved-approval-detail flex min-w-0 flex-col" data-approval-outcome={detail.outcome.state}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption">
          {embedded && <span className="sr-only">{translate('Approval')}</span>}
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              isAllowed ? 'text-ok' : isDenied ? 'text-bad' : 'text-muted-foreground'
            }`}
          >
            {isAllowed ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}
            {translate(detail.outcome.detailLabel)}
          </span>
          {detail.outcome.pattern && (
            <code
              className="rounded-(--radius-xs) bg-(--code-bg) px-1.5 py-0.5 font-mono text-caption text-foreground [overflow-wrap:anywhere]"
              title={translate('Pattern')}
            >
              {detail.outcome.pattern}
            </code>
          )}
          {detail.toolName && (
            <span className="text-muted-foreground" title={translate('Tool')}>
              · {detail.toolName}
            </span>
          )}
        </div>
        {embedded && detail.outcome.savedScope && onForget && (
          <div className="flex flex-none items-center gap-1">
            <Button variant="ghost" size="xs" disabled={busy || forgetBusy} onClick={() => void runForget()}>
              {translate('Forget')}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'agent-setup' } }))
              }
            >
              {translate('Manage approvals')}
            </Button>
          </div>
        )}
      </div>

      {detail.target && detail.target !== shownTarget?.trim() && (
        <div className="border-t border-border">
          {detail.targetKind === 'command' ? (
            <CommandBox command={detail.target} />
          ) : (
            <ToolPart
              label={translate(detail.targetKind === 'path' ? 'Path' : 'Input')}
              copyLabel={translate(detail.targetKind === 'path' ? 'Copy path' : 'Copy input')}
              copy={detail.target}
            >
              <pre className={`${TOOL_TEXT_CLASS} max-h-48 px-2.5 py-[7px] pr-9 text-foreground`}>
                <ToolCode text={detail.target} language={textLanguage(detail.target)} />
              </pre>
            </ToolPart>
          )}
        </div>
      )}

      {hasReasons && (
        <div className="space-y-1 border-t border-border p-[8px_12px_10px]">
          <span className={TOOL_SECTION_LABEL_CLASS}>{translate('Reason')}</span>
          {detail.reasons.map((reason, index) => (
            <p
              key={index}
              className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-caption text-muted-foreground"
            >
              {reason}
            </p>
          ))}
          {detail.fullAccess && (
            <FullAccessWhy reason={detail.fullAccess.reason} className="m-0 text-caption text-muted-foreground" />
          )}
          {detail.reviewRule && (
            <p className="m-0 text-caption text-muted-foreground">
              {translate('Always ask')}: {detail.reviewRule}
            </p>
          )}
        </div>
      )}

      {showOutward && event.outward && (
        <div className="space-y-1 border-t border-border p-[8px_12px_10px]">
          <span className={TOOL_SECTION_LABEL_CLASS}>
            {event.outward.destination}
            {event.outward.recipients.length ? ` → ${event.outward.recipients.join(', ')}` : ''}
          </span>
          {event.outward.content && event.outward.content.trim() !== detail.target && (
            <pre className="m-0 max-h-48 overflow-auto scroll-fade-y whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-caption text-muted-foreground select-text">
              {event.outward.content}
            </pre>
          )}
        </div>
      )}

      {showExtraDetails && detail.extraDetails && (
        <div className="space-y-1 border-t border-border p-[8px_12px_10px]">
          {detail.extraDetails.kind === 'code' ? (
            <pre className="m-0 max-h-48 overflow-auto scroll-fade-y whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-caption text-muted-foreground select-text">
              {detail.extraDetails.text}
            </pre>
          ) : renderMarkdown ? (
            renderMarkdown(detail.extraDetails.text)
          ) : (
            <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-caption text-muted-foreground">
              {detail.extraDetails.text}
            </p>
          )}
        </div>
      )}

      {shownError && (
        <p role="alert" className="m-0 border-t border-border px-3 py-2 text-caption text-bad">
          {shownError}
        </p>
      )}
    </div>
  )
}
