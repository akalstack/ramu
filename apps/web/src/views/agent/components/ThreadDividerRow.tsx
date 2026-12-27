import { Fragment, type ReactNode } from 'react'
import { needsAccess, threadDivider, type DividerEvent, type DividerNames } from '@ramu/shared/chat/threadDivider'
import type { AgentEvent, AgentSettings } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronRight, RotateCcw, AlertTriangle } from '@/icons'
import { accessName } from '../../../chat/AgentControls'
import { FoldPanel } from '../../../chat/FoldPanel'
import { MarkdownText } from '../../../chat/MarkdownText'
import { notifyError } from '../../../chat/Notifications'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { resumeTime } from '../../../models/limitCopy'
import { settingsNames, useModelSets } from '../../../models/ModelSets'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { useAccountLabel } from '../../../settings/accountNames'
import { useHost } from '../../../workspace/HostProvider'
import { handoffLine } from '../handoffLine'
import { useRememberedOpen } from '../lib/openRows'
import { canReviewAccess, omissionsLine } from '../setupOmissions'
import { TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'
import { DividerLine } from './DividerLine'
import { THOUGHT_BODY_CLASS } from './ThinkingRow'

const MCP_ATTENTION_LABELS = {
  'approval-needed': 'Approval needed',
  'sign-in-required': 'Sign-in required',
  unsupported: 'Unsupported',
  'not-checked': 'Not checked',
} as const

function useDividerNames(): DividerNames {
  const { catalogs } = useModelSets()
  const login = useAccountLabel('mention')
  return {
    model: (settings) => settingsNames(settings, catalogs).model,
    effort: (settings) => settingsNames(settings, catalogs).effort,
    login: (settings) => login(settings.provider, settings.accountId),
    access: (settings) => accessName(settings.access, settings.provider),
    time: resumeTime,
  }
}

/**
 * What happened to the thread, with nothing between, as one divider. Its words open what there is to read about it. The
 * way back shows beside them under the pointer or the keyboard, over the line, so nothing moves.
 */
export function ThreadDividerRow({
  events,
  back,
  memoryKey,
  note,
}: {
  events: readonly DividerEvent[]
  /** Words after the event's own, such as when a change that waits applies. */
  note?: string
  /** Goes back to the settings before; left out once it would change nothing. */
  back?: { label?: string; run: (settings: AgentSettings) => void }
  memoryKey?: string
}) {
  useLanguage()
  const [open, setOpen] = useRememberedOpen(memoryKey)
  const divider = threadDivider(events, useDividerNames(), t)
  if (!divider) return null
  const handoffs = events.flatMap((event) =>
    event.kind === 'settings' && event.handoff ? (handoffLine(event.handoffInfo, t) ?? []) : [],
  )
  const facts = [...divider.facts, ...handoffs]
  const more = facts.length > 0 || !!divider.summary
  const text = note ? `${divider.text} · ${note}` : divider.text
  const words = (
    <span className="min-w-0 truncate tabular-nums">
      {divider.parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && ' · '}
          {part.map((word, at) => (
            <Fragment key={at}>
              {at > 0 && ' '}
              {word.provider && (
                <ProviderIcon provider={word.provider} size={12} className="mr-1 inline-block align-[-2px]" />
              )}
              {word.text}
            </Fragment>
          ))}
        </Fragment>
      ))}
      {note && ` · ${note}`}
    </span>
  )
  const undo = back && divider.back && (back.label ?? t('Change back to {0}', { 0: divider.back.label }))
  return (
    <Collapsible open={more && open} onOpenChange={setOpen} className="group/divider min-w-0" data-thread-divider="">
      <DividerLine label={text}>
        <span className="relative flex min-w-0 items-center" title={divider.exact ? `${text}\n${divider.exact}` : text}>
          {more ? (
            <CollapsibleTrigger
              render={
                <Button
                  variant="ghost"
                  className="group/words h-auto min-w-0 gap-1 border-0 p-0 text-caption font-normal text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent"
                />
              }
            >
              {words}
              <ChevronRight
                size={11}
                aria-hidden="true"
                className="flex-none [transition:transform_0.15s_var(--ease)] group-aria-expanded/words:rotate-90"
              />
            </CollapsibleTrigger>
          ) : (
            // The separator says it already.
            <span className="flex min-w-0" aria-hidden="true">
              {words}
            </span>
          )}
          {undo && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="absolute start-full ms-1 bg-(--surface) opacity-0 group-hover/divider:opacity-100 focus-visible:opacity-100"
              aria-label={undo}
              title={undo}
              onClick={() => back!.run(divider.back!.settings)}
            >
              <RotateCcw aria-hidden="true" />
            </Button>
          )}
        </span>
      </DividerLine>
      {more && (
        <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={[facts, divider.summary]}>
          <div className="flex min-w-0 flex-col gap-1.5 pt-1 pb-2 text-caption text-muted-foreground">
            {facts.map((fact) => (
              <p key={fact} className="m-0 text-center [overflow-wrap:anywhere]">
                {fact}
              </p>
            ))}
            {divider.summary && (
              <MarkdownText density="compact" className={THOUGHT_BODY_CLASS}>
                {divider.summary}
              </MarkdownText>
            )}
          </div>
        </FoldPanel>
      )}
    </Collapsible>
  )
}

/** The transcript's own divider: a run of events, the way back while it does something, and what the person must see to. */
export function ThreadEvents({
  events,
  sessionId,
  newest,
  memoryKey,
  onReviewAccess,
  moveEarlier,
}: {
  events: readonly DividerEvent[]
  sessionId: string
  /** The thread runs on what this changed, so going back still does something. */
  newest: boolean
  memoryKey?: string
  onReviewAccess?: () => void
  /** Offers to move the threads started before a login change to the new login. */
  moveEarlier?: ReactNode
}) {
  const { invoke } = useHost()
  // A later change checked again, so only the last one's findings still hold.
  const last = events.findLast((event) => event.kind === 'settings')
  return (
    <>
      <ThreadDividerRow
        events={events}
        memoryKey={memoryKey}
        back={
          newest
            ? {
                run: (settings) =>
                  // Settings naming no login ran on the default one: name it, or the host keeps the current login.
                  void invoke('agent.configure', sessionId, { accountId: 'default', ...settings }).catch((error) =>
                    notifyError(errorText(error), 'Model'),
                  ),
              }
            : undefined
        }
      />
      {last && needsAccess(last) && <AccessRow event={last} onReviewAccess={onReviewAccess} />}
      {moveEarlier}
    </>
  )
}

/** What the thread cannot reach after a change: the person has to act on it, so it is a row under the divider. */
function AccessRow({
  event,
  onReviewAccess,
}: {
  event: Extract<AgentEvent, { kind: 'settings' }>
  onReviewAccess?: () => void
}) {
  const notReady = event.mcpAttention?.length
    ? t('MCP connectors are not ready on this login: {servers}.', {
        servers: event.mcpAttention
          .map((entry) => `${entry.name} (${t(MCP_ATTENTION_LABELS[entry.status])})`)
          .join(', '),
      })
    : ''
  const words = [notReady, omissionsLine(event.setupOmissions)].filter(Boolean).join(' ')
  const review = notReady
    ? () => window.dispatchEvent(new Event('ramu:mcp-status'))
    : canReviewAccess(event.setupOmissions)
      ? onReviewAccess
      : undefined
  if (!words) return null
  return (
    <TranscriptRow
      label={words}
      role="status"
      icon={<AlertTriangle />}
      title={words}
      ongoing
      actions={
        review && (
          <Button variant="ghost" size="xs" onClick={review}>
            {t('Review access')}
          </Button>
        )
      }
    >
      <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">{words}</p>
    </TranscriptRow>
  )
}
