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
import type { PullRequestSummary } from '@ramu/shared/types'
import { pullRequestGlyph, type PullRequestTone } from '@ramu/shared/pullRequests'
import {
  PULL_REQUEST_GLYPH_TONE,
  type PullRequestBadge,
  type PullRequestState,
  type PullRequestStateIcon,
} from '@ramu/shared/pullRequestState'
import { cn } from 'cn'
import { TONE_TEXT as APP_TONE_TEXT, TONE_WASH, type Tone } from '@/components/tone'
import { listChips } from './pullRequestChips'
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
  passed: CircleCheck,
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
  /** Its most urgent badge, when the row knows: its tone puts a dot on the shape while it needs attention. */
  state?: PullRequestBadge | null
  size?: number
  className?: string
  /** Draws the shape in its stage's colour instead of its state's, with no dot: a thread row's one sign of it. */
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

const label = (badge: PullRequestBadge) => t(badge.label, badge.values)

/**
 * One side of a pull request's state as a compact chip: 20px tall, a 12px mark, then the words at 11.5px, in a faint tint of its tone.
 * A list row, its detail header and the thread cards draw the same chip from the same shared state, so they read alike.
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
        'inline-flex h-5 max-w-full min-w-0 flex-none items-center gap-1 rounded-full',
        iconOnly ? 'w-5 justify-center px-0' : 'px-[7px]',
        'text-[length:11.5px] leading-none font-semibold whitespace-nowrap tabular-nums',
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
      {iconOnly ? (
        <span className="sr-only">{label(state)}</span>
      ) : (
        <span className="min-w-0 truncate">{label(state)}</span>
      )}
    </span>
  )
}

/** Every badge a pull request has, in the shared order, wrapping where the header is narrow: a detail header's state. */
export function StateBadges({ state, className }: { state: PullRequestState; className?: string }) {
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
      {state.badges.map((badge) => (
        <StateBadge key={badge.key} state={badge} />
      ))}
    </span>
  )
}

/**
 * A list row's state: at most two chips (conflicts or failed checks, then review, then ready to merge; Open is left
 * out as the row's own mark says it) and the rest as a "+N" chip. Its tooltip names every badge, as the detail shows
 * them all.
 */
export function ListStateBadges({
  state,
  title,
  className,
}: {
  state: PullRequestState
  /** What it waits on, added to the tooltip. */
  title?: string
  className?: string
}) {
  const { shown, extra } = listChips(state)
  const tip = [title, ...state.badges.map(label)].filter(Boolean).join(' · ')
  if (!shown.length && !extra.length) return null
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1', className)} title={tip}>
      {shown.map((badge, index) => (
        <StateBadge key={badge.key} state={badge} className={index ? 'min-w-0 flex-shrink' : undefined} />
      ))}
      {extra.length > 0 && (
        <span
          data-pr-more=""
          title={extra.map(label).join(' · ')}
          className="inline-flex h-5 min-w-5 flex-none items-center justify-center rounded-full bg-fill px-1.5 text-[length:11.5px] leading-none font-medium text-muted-foreground tabular-nums"
        >
          +{extra.length}
        </span>
      )}
    </span>
  )
}

/** A badge as its mark and one coloured word, where a row has no room for a badge: the same words and colour. */
export function StateWord({
  state,
  title,
  className,
}: {
  state: PullRequestBadge
  title?: string
  className?: string
}) {
  const Icon = STATE_ICON[state.icon]
  return (
    <span
      className={cn('inline-flex flex-none items-center gap-1 whitespace-nowrap', TONE_TEXT[state.tone], className)}
      title={title}
      data-pr-state={state.key}
    >
      <Icon
        size={12}
        strokeWidth={2.2}
        aria-hidden="true"
        className={cn(state.running && 'animate-pulse motion-reduce:animate-none')}
      />
      {label(state)}
    </span>
  )
}
