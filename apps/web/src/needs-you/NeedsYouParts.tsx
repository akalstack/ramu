import { createContext, useContext, type ReactElement, type ReactNode } from 'react'
import {
  CircleAlert,
  GitMerge,
  GitPullRequest,
  KeyRound,
  HardDrive,
  MemoryStick,
  MessageCircleQuestion,
  ShieldCheck,
  Target,
} from '@/icons'
import type { BriefMark, BriefTone } from '@ramu/shared/needsYou'
import type { ComputerStatus } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import { TONE_TEXT, ToneMark, type Tone } from '@/components/tone'
import { HoverCard, HoverCardTrigger } from '@/components/ui/hover-card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { t } from '../i18n'
import { PAGE_EMPTY_CLASS } from '@/components/page-tabs'
import { timeAgo } from '../Menu'
import { StatusDot, statusText } from '../workspace/computers'

/** An empty tab: what will show up here and where it comes from, centred in the pane as every page's empty state is. */
export function NeedsYouEmpty({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return (
    <Empty className={PAGE_EMPTY_CLASS}>
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{detail}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

/** One line for a host whose activity is stale or incomplete, with the way back when there is one. */
export function HostNotice({
  name,
  status,
  stale,
  failed,
  onRetry,
}: {
  name: string
  status: ComputerStatus
  /** What is shown is the last activity seen before the host went away. */
  stale: boolean
  /** The host answered, but some of its activity could not be loaded. */
  failed: boolean
  onRetry?: () => void
}) {
  return (
    <div role="status" className="flex min-h-6 items-center gap-2 text-caption text-muted-foreground">
      <StatusDot status={status} />
      <span className="text-muted-foreground">{name}</span>
      <span className="min-w-0 flex-1 truncate">
        {failed
          ? t('Some host activity could not be loaded.')
          : [statusText(status), stale ? t('Showing last known activity') : ''].filter(Boolean).join(' · ')}
      </span>
      {onRetry && (
        <Button variant="ghost" size="xs" onClick={onRetry}>
          {t('Retry')}
        </Button>
      )}
    </div>
  )
}

const MARK: Record<BriefMark, typeof CircleAlert> = {
  failed: CircleAlert,
  conflicts: GitMerge,
  'pull-request': GitPullRequest,
  approval: ShieldCheck,
  question: MessageCircleQuestion,
  connector: KeyRound,
  goal: Target,
  memory: MemoryStick,
  disk: HardDrive,
}
/** Brief tones as app tones: what waits on the person is marked in the primary accent, and its text stays muted. */
const BRIEF_TONE: Record<BriefTone | 'ok', Tone> = { bad: 'bad', warn: 'accent', neutral: 'neutral', ok: 'ok' }
export const BRIEF_TONE_TEXT: Record<BriefTone, string> = {
  bad: TONE_TEXT.bad,
  warn: TONE_TEXT.neutral,
  neutral: TONE_TEXT.neutral,
}

/** The round mark that starts an Needs you row that is not a thread: what it is, tinted by how much it asks of you. */
export function NeedsYouMark({ tone = 'neutral', children }: { tone?: BriefTone | 'ok'; children: ReactNode }) {
  return <ToneMark tone={BRIEF_TONE[tone]}>{children}</ToneMark>
}

/** What kind of thing a Brief row asks for, at a glance. */
export function BriefMarkIcon({ mark, tone }: { mark: BriefMark; tone: BriefTone }) {
  const Icon = MARK[mark]
  return (
    <NeedsYouMark tone={tone}>
      <Icon />
    </NeedsYouMark>
  )
}

/** Rows of one tab or section, in a single flat card. */
export function NeedsYouList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div
      aria-label={label}
      className="@container flex flex-col divide-y divide-(--line) overflow-hidden rounded-(--radius-m) bg-card"
    >
      {children}
    </div>
  )
}

/**
 * Set by Needs you's detail pane: a row drawn inside it is the selected item's step (its details, its actions and any
 * answer form, always open) rather than a row of a list, since the list beside it already names the item.
 */
export const NeedsYouDetail = createContext(false)

/**
 * Every Needs you row, on every tab: a mark, the title over one line of details, and the age (or a state) at the far
 * right. The row opens what it is about; `actions` sit beside it and `children` (an answer form) under it.
 */
export function NeedsYouRow({
  mark,
  title,
  meta,
  metaTitle,
  at,
  trailing,
  onOpen,
  disabled = false,
  actions,
  actionsOnHover = false,
  hoverCard,
  label,
  wrapTitle = false,
  children,
}: {
  /** What kind of thing it is. A thread has none: its state is beside its time. */
  mark?: ReactNode
  title: ReactNode
  /** Let a long title take a second line rather than cut it to a few words, as the morning brief's rows do. */
  wrapTitle?: boolean
  meta?: ReactNode
  /** The whole of a detail the one line cuts short, such as why a goal is blocked, shown on hover. */
  metaTitle?: string
  /** When it last changed; shown as its age unless `trailing` replaces it. */
  at?: number
  trailing?: ReactNode
  /** Left out for a row with nothing to open. */
  onOpen?: () => void
  disabled?: boolean
  /** Actions shown beside the row. */
  actions?: ReactNode
  /** Show the actions only while the row is hovered or focused, so quiet lists stay quiet. */
  actionsOnHover?: boolean
  /** A preview card shown while hovering the row. */
  hoverCard?: ReactElement | false | null
  label?: string
  children?: ReactNode
}) {
  const detail = useContext(NeedsYouDetail)
  if (detail)
    return (
      <div className="flex flex-col gap-3" data-triage-step="">
        {meta && <p className="m-0 text-[length:var(--font-body)] text-muted-foreground">{meta}</p>}
        {actions && (
          <div className="flex flex-wrap items-center gap-2" data-triage-actions="">
            {actions}
          </div>
        )}
        {children}
      </div>
    )
  const content = (
    <>
      {mark}
      <span className="min-w-0 flex-1">
        <span
          className={`block font-medium text-foreground ${wrapTitle ? 'line-clamp-2 [overflow-wrap:anywhere]' : 'truncate'}`}
        >
          {title}
        </span>
        {meta && (
          <span className="block truncate text-caption text-muted-foreground" title={metaTitle}>
            {meta}
          </span>
        )}
      </span>
      {trailing ?? (
        <span className="min-w-6 flex-none text-right text-caption text-muted-foreground tabular-nums">
          {at ? timeAgo(at) : ''}
        </span>
      )}
    </>
  )
  const buttonProps = {
    size: 'lg' as const,
    className: 'min-w-60 flex-1 basis-60 rounded-none px-3 py-2.5 hover:bg-transparent! focus-visible:bg-hover',
    disabled,
    focusableWhenDisabled: true,
    'aria-disabled': disabled,
    'aria-label': label,
    onClick: () => !disabled && onOpen?.(),
  }
  return (
    <article className="group/row flex flex-col transition-colors hover:bg-hover" data-thread-motion-row="">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {!onOpen ? (
          // A row about nothing to open (a rule in Learned) is plain text beside its actions.
          <div className="flex min-h-12 min-w-60 flex-1 basis-60 items-center gap-3 px-3 py-2.5 text-[length:var(--font-body)]">
            {content}
          </div>
        ) : hoverCard ? (
          <HoverCard>
            <HoverCardTrigger render={<RowButton {...buttonProps} />} delay={400} closeDelay={120}>
              {content}
            </HoverCardTrigger>
            {hoverCard}
          </HoverCard>
        ) : (
          <RowButton {...buttonProps}>{content}</RowButton>
        )}
        {actions && (
          <div
            className={`flex-none flex-wrap items-center gap-1.5 pr-3 ${actionsOnHover ? 'hidden group-focus-within/row:flex group-hover/row:flex' : 'flex'}`}
          >
            {actions}
          </div>
        )}
      </div>
      {children && <div className={`px-3 pb-3${mark ? ' pl-14' : ''}`}>{children}</div>}
    </article>
  )
}

/** One heading style for every block on Needs you, so what needs you reads first and the rest quietly. */
export function FeedSection({
  title,
  count,
  label,
  className = '',
  action,
  children,
}: {
  title: string
  count?: number
  label?: string
  className?: string
  /** Shown at the end of the heading row, such as "See all". */
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className={`feed-section flex flex-col gap-2 ${className}`} aria-label={label ?? title}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h2 className="text-control font-medium text-muted-foreground">
          {title}
          {count !== undefined && <span className="tabular-nums"> · {count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}
