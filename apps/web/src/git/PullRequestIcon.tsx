import {
  ArrowDown,
  Bot,
  CircleCheck,
  CircleDot,
  CircleX,
  Eye,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  ListOrdered,
  Lock,
  MessageSquare,
  MessageSquareReply,
  TriangleAlert,
  Zap,
} from '@/icons'
import type { PullRequestSummary, TaskPullRequest } from '@ramu/shared/types'
import { pullRequestGlyph, type PullRequestTone } from '@ramu/shared/pullRequests'
import {
  PULL_REQUEST_GLYPH_TONE,
  pullRequestChecksChip,
  type PullRequestBadge,
  type PullRequestStateIcon,
} from '@ramu/shared/pullRequestState'
import { cn } from 'cn'
import { BADGE_SHAPE, BADGE_WORDS, TONE_TEXT as APP_TONE_TEXT, TONE_WASH, type Tone } from '@/components/tone'
import { t } from '../i18n'

/** Pull request tones are app tones; `muted` is the app's neutral. */
const APP_TONE: Record<PullRequestTone, Tone> = {
  ok: 'ok',
  warn: 'warn',
  bad: 'bad',
  muted: 'neutral',
  accent: 'accent',
}
const TONE_TEXT: Record<PullRequestTone, string> = {
  ok: APP_TONE_TEXT.ok,
  warn: APP_TONE_TEXT.warn,
  bad: APP_TONE_TEXT.bad,
  muted: APP_TONE_TEXT.neutral,
  accent: APP_TONE_TEXT.accent,
}

const TONE_FILL: Record<PullRequestTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-need',
  bad: 'bg-bad',
  muted: 'bg-muted-foreground',
  accent: 'bg-brand',
}

/** One mark per badge, the same as the phone's, so a badge reads at a glance even before its words. */
const STATE_ICON: Record<PullRequestStateIcon, typeof CircleX> = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  merged: GitMerge,
  closed: GitPullRequestClosed,
  reply: MessageSquareReply,
  agent: Bot,
  eye: Eye,
  comment: MessageSquare,
  approved: CircleCheck,
  updated: GitCommitHorizontal,
  running: CircleDot,
  failed: CircleX,
  conflict: TriangleAlert,
  behind: ArrowDown,
  ready: GitMerge,
  blocked: Lock,
  queued: ListOrdered,
  auto: Zap,
}

const GLYPHS = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  merged: GitMerge,
  closed: GitPullRequestClosed,
}

/**
 * A pull request's shape in its state colour, with a dot when its stage needs attention (failing checks, conflicts,
 * replies ready) or an agent is working on it, so a row says both what it is and what it is waiting on. The dot sits in
 * a gap cut out of the shape rather than on a ring of a guessed background colour, so it reads cleanly on any row,
 * hover or selection.
 */
export function PullRequestIcon({
  pr,
  state,
  size = 13,
  className,
  tinted = false,
}: {
  pr: Pick<PullRequestSummary, 'state' | 'draft'>
  /** Its status, when the row knows: its tone puts a dot on the shape while it needs attention. */
  state?: PullRequestBadge | null
  size?: number
  className?: string
  /** Draws the shape in its status' colour instead of its state's, with no dot: a row's one sign of it. */
  tinted?: boolean
}) {
  const glyph = pullRequestGlyph(pr)
  const Icon = GLYPHS[glyph]
  const tone = state?.tone ?? null
  const working = state?.key === 'agent-working'
  const dot = !tinted && pr.state === 'open' && tone && (tone === 'bad' || tone === 'warn' || working) ? tone : null
  // The dot scales with the icon and sits in its corner, inside the box so no row can cut it; the gap is a fixed 1.5px.
  const diameter = Math.max(5, Math.round(size * 0.42))
  const center = size - diameter / 2
  const gap = diameter / 2 + 1.5
  const cut = `radial-gradient(circle at ${center}px ${center}px, transparent ${gap}px, black ${gap + 0.5}px)`
  return (
    <span className={cn('relative inline-flex flex-none', className)} style={{ width: size, height: size }}>
      <Icon
        size={size}
        strokeWidth={size <= 14 ? 1.85 : 2}
        className={TONE_TEXT[(tinted && tone) || PULL_REQUEST_GLYPH_TONE[glyph]]}
        style={dot ? { maskImage: cut, WebkitMaskImage: cut } : undefined}
        aria-hidden="true"
      />
      {dot && (
        <span
          className={cn('absolute rounded-full', TONE_FILL[dot], working && 'animate-pulse motion-reduce:animate-none')}
          style={{ width: diameter, height: diameter, right: 0, bottom: 0 }}
          aria-hidden="true"
        />
      )}
    </span>
  )
}

const ROW_MARK_TEXT: typeof TONE_TEXT = {
  ...TONE_TEXT,
  ok: 'text-(--row-ok)',
  warn: 'text-(--row-need)',
  bad: 'text-(--row-bad)',
}

/** A pull request state's own mark in its colour, for a line whose words already say it. */
export function PullRequestStateMark({
  icon,
  tone,
  running,
  size = 14,
  inRow,
}: Pick<PullRequestBadge, 'icon' | 'tone'> & {
  running?: boolean
  size?: number
  /** In a list of threads, where its colour stays quieter than the titles. */
  inRow?: boolean
}) {
  const Icon = STATE_ICON[icon]
  return (
    <Icon
      size={size}
      className={cn(
        'flex-none',
        (inRow ? ROW_MARK_TEXT : TONE_TEXT)[tone],
        running && 'animate-pulse motion-reduce:animate-none',
      )}
      aria-hidden="true"
      data-pr-mark={icon}
    />
  )
}

const label = (badge: PullRequestBadge) => t(badge.label, badge.values)

/**
 * A pull request's status as a compact chip: 20px tall, a 12px mark, then the words at 11.5px, in a faint tint of its tone.
 * Its detail header and the thread cards draw the same chip from the same shared status, so they read alike.
 */
export function StateBadge({
  state,
  title,
  className,
  iconOnly = false,
}: {
  state: PullRequestBadge
  title?: string
  className?: string
  /** Where there is no room for words: the mark alone, its words in the tooltip. */
  iconOnly?: boolean
}) {
  const Icon = STATE_ICON[state.icon]
  return (
    <span
      title={title ?? (iconOnly ? label(state) : undefined)}
      data-pr-state={state.key}
      className={cn(
        BADGE_SHAPE,
        iconOnly && 'w-5 justify-center px-0',
        'tabular-nums',
        TONE_WASH[APP_TONE[state.tone]],
        className,
      )}
    >
      <Icon
        size={12}
        strokeWidth={2}
        aria-hidden="true"
        className={cn('flex-none', state.running && 'animate-pulse motion-reduce:animate-none')}
      />
      {iconOnly ? <span className="sr-only">{label(state)}</span> : <span className={BADGE_WORDS}>{label(state)}</span>}
    </span>
  )
}

/** A status as its mark and coloured words with no fill, where a list repeats it row after row: the same words and colour. */
export function StateWord({
  state,
  title,
  className,
  mark = true,
}: {
  state: PullRequestBadge
  title?: string
  className?: string
  /** False beside a mark of its own, such as a row's icon. */
  mark?: boolean
}) {
  const Icon = STATE_ICON[state.icon]
  return (
    <span
      className={cn('inline-flex flex-none items-center gap-1 whitespace-nowrap', TONE_TEXT[state.tone], className)}
      title={title}
      data-pr-state={state.key}
    >
      {mark && (
        <Icon
          size={12}
          strokeWidth={2.2}
          aria-hidden="true"
          className={cn(state.running && 'animate-pulse motion-reduce:animate-none')}
        />
      )}
      {label(state)}
    </span>
  )
}

/**
 * A small checks chip beside an open pull request on summaries and cards: one stable element whose mark, words
 * and tone change in place as checks move between running, passed and failed. Hidden when merged, closed or absent.
 */
export function ChecksChip({
  pr,
  className,
}: {
  pr: Pick<TaskPullRequest, 'state' | 'checks'> | null | undefined
  className?: string
}) {
  const chip = pullRequestChecksChip(pr)
  if (!chip) return null
  const Icon = chip.state === 'failure' ? CircleX : chip.state === 'success' ? CircleCheck : CircleDot
  return (
    <span
      data-pr-checks={chip.state}
      className={cn(
        'inline-flex h-4 flex-none items-center gap-1 rounded-full px-1.5 text-[10.5px] leading-none font-medium whitespace-nowrap tabular-nums',
        TONE_WASH[APP_TONE[chip.tone]],
        className,
      )}
      title={t(chip.label)}
    >
      <Icon size={10} strokeWidth={2.2} aria-hidden="true" className="flex-none" />
      <span>{t(chip.label)}</span>
    </span>
  )
}

/**
 * A pull request's repository and number in a list row. On a short line the repository is cut and the number stays
 * whole. A list whose rows are all of one repository gives none.
 */
export function PullRequestName({
  repository,
  number,
  title,
  className,
}: {
  repository?: string | null
  /** With its sign, as the service writes it. */
  number: string
  title?: string
  className?: string
}) {
  return (
    <span className={cn('flex min-w-0 gap-1', className)} title={title}>
      {repository && <span className="min-w-0 truncate">{repository}</span>}
      <span className="flex-none tabular-nums">{number}</span>
    </span>
  )
}
