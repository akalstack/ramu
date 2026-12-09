import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import {
  resolvedApprovalDetail,
  type PermissionRequestEvent,
  type SavedApprovalScope,
} from '@ramu/shared/chat/resolvedApprovals'
import { t as translate, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { TOOL_SECTION_LABEL_CLASS } from '../styles'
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
  renderMarkdown?: (text: string) => ReactNode
  onForget?: (scope: SavedApprovalScope) => void | Promise<void>
  busy?: boolean
  error?: string | null
}) {
  useLanguage()
  const [copied, setCopied] = useState(false)
  const [forgetBusy, setForgetBusy] = useState(false)
  const [forgetError, setForgetError] = useState<string | null>(null)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    [],
  )

  const detail = resolvedApprovalDetail(event, outcome, pattern)
  const isAllowed = detail.outcome.state === 'allowed'
  const isDenied = detail.outcome.state === 'denied'
  const targetLabel = detail.targetKind === 'command' ? 'Command' : detail.targetKind === 'path' ? 'Path' : 'Input'
  const copyAriaLabel =
    detail.targetKind === 'command' ? 'Copy command' : detail.targetKind === 'path' ? 'Copy path' : 'Copy input'

  const copyTarget = (text: string) => {
    void import('../../../ipc')
      .then(({ copyText }) => copyText(text))
      .then(() => {
        setCopied(true)
        if (timer.current !== null) window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setCopied(false), 1400)
      })
      .catch(() => {})
  }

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
          {embedded && <span className={TOOL_SECTION_LABEL_CLASS}>{translate('Approval')}</span>}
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
            <Button
              variant="ghost"
              size="xs"
              className="h-5 px-1.5"
              disabled={busy || forgetBusy}
              onClick={() => void runForget()}
            >
              {translate('Forget')}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="h-5 px-1.5"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'agent-setup' } }))
              }
            >
              {translate('Manage approvals')}
            </Button>
          </div>
        )}
      </div>

      {detail.target && (
        <div className="space-y-1.5 border-t border-border p-[8px_12px_10px]">
          <div className="flex items-center justify-between gap-2">
            <span className={TOOL_SECTION_LABEL_CLASS}>{translate(targetLabel)}</span>
            <Button
              variant="ghost"
              size="xs"
              className="h-5 gap-1 px-1.5 text-caption text-muted-foreground hover:text-foreground"
              aria-label={copied ? translate('Copied') : translate(copyAriaLabel)}
              onClick={() => copyTarget(detail.target!)}
            >
              {copied ? <Check size={12} className="text-ok" aria-hidden /> : <Copy size={12} aria-hidden />}
              {copied ? translate('Copied') : translate('Copy')}
            </Button>
          </div>
          <pre className="m-0 max-h-48 overflow-auto scroll-fade-y whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-caption text-foreground select-text">
            {detail.target}
          </pre>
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
