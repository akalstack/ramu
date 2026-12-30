import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import {
  DIVIDER_SHARE,
  dividerFit,
  needsAccess,
  threadDivider,
  type DividerEvent,
  type DividerNames,
  type DividerWord,
  type ThreadDivider,
} from '@ramu/shared/chat/threadDivider'
import { deviceClock } from '@ramu/shared/chat/deviceClock'
import type { AgentEvent, AgentSettings } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { MiddleCut } from '@/components/middle-cut'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronRight, RotateCcw, AlertTriangle } from '@/icons'
import { accessName } from '../../../chat/AgentControls'
import { FoldPanel } from '../../../chat/FoldPanel'
import { MarkdownText } from '../../../chat/MarkdownText'
import { notifyError } from '../../../chat/Notifications'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { settingsNames, useModelSets } from '../../../models/ModelSets'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { useAccountLabel } from '../../../settings/accountNames'
import { useHost } from '../../../workspace/HostProvider'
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
  const clock = deviceClock(useLanguage())
  return {
    model: (settings) => settingsNames(settings, catalogs).model,
    effort: (settings) => settingsNames(settings, catalogs).effort,
    login: (settings) => login(settings.provider, settings.accountId),
    access: (settings) => accessName(settings.access, settings.provider),
    range: (from, to) => clock.range(from, to, Date.now()),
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
  const text = note ? `${divider.text} · ${note}` : divider.text
  const undo = back && divider.back && (back.label ?? t('Change back to {0}', { 0: divider.back.label }))
  return (
    <DividerRow
      parts={note ? [...divider.parts, [{ text: note }]] : divider.parts}
      text={text}
      details={divider.details}
      errors={divider.errors}
      summary={divider.summary}
      open={open}
      setOpen={setOpen}
      action={
        undo && (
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
        )
      }
    />
  )
}

/** The line itself: as many parts as its width has room for, and a button only when there is more than it says. */
function DividerRow({
  parts,
  text,
  details,
  errors,
  summary,
  open,
  setOpen,
  action,
}: Pick<ThreadDivider, 'parts' | 'text' | 'details' | 'errors' | 'summary'> & {
  open: boolean
  setOpen: (open: boolean) => void
  action: ReactNode
}) {
  const [line, { count, cut }] = useDividerFit(parts)
  const left = parts.length - count
  // Words that are only cut show whole as every cut text does; opening is for what the line does not say.
  const more = left > 0 || errors.length > 0 || !!summary
  const words = (
    <span className="flex min-w-0 whitespace-pre tabular-nums" title={details.join('\n') || undefined}>
      {parts.slice(0, count).map((part, index) => (
        <Fragment key={index}>
          {index > 0 && <span className="flex-none"> · </span>}
          {part.map((word, at) => (
            <DividerWords key={at} word={word} />
          ))}
        </Fragment>
      ))}
      {left > 0 && <span className="flex-none"> · +{left}</span>}
    </span>
  )
  return (
    <Collapsible open={more && open} onOpenChange={setOpen} className="group/divider min-w-0" data-thread-divider="">
      <DividerLine label={text} ref={line}>
        <span className="relative flex max-w-4/5 min-w-0 items-center">
          {more ? (
            <CollapsibleTrigger
              render={
                <Button
                  variant="ghost"
                  aria-label={text}
                  className="group/words h-auto min-w-0 shrink gap-1 border-0 p-0 text-caption font-normal text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent"
                />
              }
            >
              {words}
              <ChevronRight
                size={CHEVRON}
                aria-hidden="true"
                className="flex-none [transition:transform_0.15s_var(--ease)] group-aria-expanded/words:rotate-90"
              />
            </CollapsibleTrigger>
          ) : (
            // The separator says it already; cut words can be reached to show whole.
            <span className="flex min-w-0" aria-hidden={!cut}>
              {words}
            </span>
          )}
          {action}
        </span>
      </DividerLine>
      {more && (
        <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={[details, errors, summary]}>
          <div className="flex min-w-0 flex-col gap-1.5 pt-1 pb-2 text-caption text-muted-foreground select-text">
            {[
              ...(left || cut ? parts.map((part) => part.map((word) => word.text).join('')) : []),
              ...details,
              ...errors,
            ].map((line) => (
              <p key={line} className="m-0 [overflow-wrap:anywhere]">
                {line}
              </p>
            ))}
            {summary && (
              <MarkdownText density="compact" className={THOUGHT_BODY_CLASS}>
                {summary}
              </MarkdownText>
            )}
          </div>
        </FoldPanel>
      )}
    </Collapsible>
  )
}

const MARK = 12
const CHEVRON = 11

/** An earlier value gives way first, what it is now only once that is gone; the words around them never do. */
function DividerWords({ word }: { word: DividerWord }) {
  const mark = word.provider && (
    <ProviderIcon provider={word.provider} size={MARK} className="mr-1 inline-block flex-none self-center" />
  )
  if (!word.cut) return <span className="flex-none">{word.text}</span>
  return (
    <span className={cn('flex', word.cut === 'first' ? 'min-w-[4ch] shrink-[1000]' : 'min-w-0')}>
      {mark}
      <MiddleCut text={word.text} />
    </span>
  )
}

/**
 * How many parts the line has room for, measured in its own font whenever its width or the text size changes. Without a
 * size to go by, as before it is drawn, all of them show.
 */
function useDividerFit(parts: readonly DividerWord[][]) {
  const line = useRef<HTMLDivElement>(null)
  const key = JSON.stringify(parts)
  const [measured, setMeasured] = useState<{ key: string; count: number; cut: boolean } | null>(null)
  useLayoutEffect(() => {
    const element = line.current
    const context = element && document.createElement('canvas').getContext('2d')
    if (!element || !context || typeof ResizeObserver === 'undefined') return
    const words = JSON.parse(key) as DividerWord[][]
    const update = () => {
      if (!element.clientWidth) return
      const style = getComputedStyle(element)
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const width = (text: string) => context.measureText(text).width
      const next = dividerFit(
        words.map((part) => part.reduce((sum, word) => sum + width(word.text) + (word.provider ? MARK + 4 : 0), 0)),
        element.clientWidth * DIVIDER_SHARE - CHEVRON - 4,
        width(' · '),
        width('+9'),
      )
      setMeasured((was) =>
        was?.key === key && was.count === next.count && was.cut === next.cut ? was : { key, ...next },
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    // The words change height with the text size, which may leave the line as wide as it was.
    if (element.children[1]) observer.observe(element.children[1])
    return () => observer.disconnect()
  }, [key])
  return [line, measured?.key === key ? measured : { count: parts.length, cut: false }] as const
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
