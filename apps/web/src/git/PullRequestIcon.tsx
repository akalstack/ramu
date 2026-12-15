import {
  Bot,
  CircleCheck,
  CircleDot,
  CircleX,
  Eye,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  MessageSquare,
  MessageSquareReply,
  TriangleAlert,
} from '@/icons'
import type { PullRequestReviewStage, PullRequestStage, PullRequestSummary } from '@ramu/shared/types'
import {
  PULL_REQUEST_REVIEW_STAGE_LABEL,
  PULL_REQUEST_REVIEW_STAGE_TONE,
  PULL_REQUEST_STAGE_LABEL,
  PULL_REQUEST_STAGE_TONE,
  pullRequestGlyph,
  pullRequestStageWord,
  type PullRequestReviewFollowUp,
  type PullRequestTone,
} from '@ramu/shared/pullRequests'
import { cn } from 'cn'
import { Pill, TONE_TEXT as APP_TONE_TEXT, type Tone } from '@/components/tone'
import { StatusGlyph } from '@/components/status-glyph'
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

/** One mark per stage, so the pill reads at a glance even before its words. */
const STAGE_ICON: Record<PullRequestStage, typeof CircleX> = {
  'replies-ready': MessageSquareReply,
  'agent-working': Bot,
  conflicts: TriangleAlert,
  'checks-failing': CircleX,
  'changes-requested': MessageSquare,
  draft: GitPullRequestDraft,
  'checks-pending': CircleDot,
  'review-required': Eye,
  ready: CircleCheck,
  merged: GitMerge,
  closed: GitPullRequestClosed,
}

const REVIEW_STAGE_ICON: Record<PullRequestReviewStage, typeof CircleX> = {
  reviewing: Eye,
  'review-sent': MessageSquare,
  approved: CircleCheck,
  'changes-requested': MessageSquare,
  'updated-since-review': CircleDot,
}

const GLYPHS = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  merged: GitMerge,
  closed: GitPullRequestClosed,
}

/** The colour of the pull request's shape: open, draft, merged and closed, as the hosting services draw them. */
const GLYPH_TONE: Record<keyof typeof GLYPHS, PullRequestTone> = {
  open: 'ok',
  draft: 'muted',
  merged: 'accent',
  closed: 'bad',
}

export const stageLabel = (stage: PullRequestStage) => t(PULL_REQUEST_STAGE_LABEL[stage])

/**
 * A pull request's shape in its state colour, with a dot when its stage needs attention (failing checks, conflicts,
 * replies ready) or an agent is working on it, so a row says both what it is and what it is waiting on. The dot sits in
 * a gap cut out of the shape rather than on a ring of a guessed background colour, so it reads cleanly on any row,
 * hover or selection.
 */
export function PullRequestIcon({
  pr,
  stage,
  reviewStage,
  size = 13,
  className,
  tinted = false,
}: {
  pr: Pick<PullRequestSummary, 'state' | 'draft'>
  stage?: PullRequestStage
  reviewStage?: PullRequestReviewStage
  size?: number
  className?: string
  /** Draws the shape in its stage's colour instead of its state's, with no dot: a thread row's one sign of it. */
  tinted?: boolean
}) {
  const glyph = pullRequestGlyph(pr)
  const Icon = GLYPHS[glyph]
  const tone = reviewStage ? PULL_REQUEST_REVIEW_STAGE_TONE[reviewStage] : stage ? PULL_REQUEST_STAGE_TONE[stage] : null
  const working = !reviewStage && stage === 'agent-working'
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
        className={TONE_TEXT[(tinted && tone) || GLYPH_TONE[glyph]]}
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

/** A stage word's colour, from the theme's status roles. */
const WORD_TONE: Record<PullRequestTone, string> = {
  ok: 'text-ok',
  warn: 'text-need',
  bad: 'text-bad',
  muted: 'text-(--text-3)',
  accent: 'text-brand',
}

/**
 * The stage as one coloured word at a row's end or under a pull request's title (docs/contributing/ui.md): amber, red or green
 * only while the next step is the person's, the third text colour while it waits on others, and the running ring while
 * checks run or an agent works on it.
 */
export function StageWord({
  stage,
  reviewed = false,
  asked = false,
  yours = true,
  followUp = null,
  title,
  className,
}: {
  stage: PullRequestStage
  /** The person has reviewed it as it stands (`reviewedByYou`). */
  reviewed?: boolean
  /** Their review was asked for and is still owed, which reads as "Review requested" rather than a wait. */
  asked?: boolean
  /** Whether its next step is the person's; otherwise it reads quietly whatever the stage. */
  yours?: boolean
  /** Post-review activity on a reviewed pull request, when known. */
  followUp?: PullRequestReviewFollowUp | null
  title?: string
  className?: string
}) {
  const word = pullRequestStageWord(stage, { reviewed, asked, yours, followUp })
  return (
    <span
      className={cn('inline-flex flex-none items-center gap-1 whitespace-nowrap', WORD_TONE[word.tone], className)}
      title={title}
    >
      {word.running && <StatusGlyph status="running" size={12} label={null} />}
      {t(word.label, word.values)}
    </span>
  )
}

/** The stage as a small tinted pill with its mark, the one place a list row or header says where a pull request stands. */
export function StageChip({
  stage,
  reviewStage,
  reviewed = false,
  className,
}: {
  stage: PullRequestStage
  /** Where the person's review stands on a pull request this thread is reviewing rather than authoring. */
  reviewStage?: PullRequestReviewStage
  /** The person has reviewed it as it stands (`reviewedByYou`). */
  reviewed?: boolean
  className?: string
}) {
  if (reviewStage) {
    const Icon = REVIEW_STAGE_ICON[reviewStage]
    return (
      <Pill
        tone={APP_TONE[PULL_REQUEST_REVIEW_STAGE_TONE[reviewStage]]}
        icon={<Icon strokeWidth={2.2} />}
        className={className}
      >
        {t(PULL_REQUEST_REVIEW_STAGE_LABEL[reviewStage])}
      </Pill>
    )
  }
  const Icon = STAGE_ICON[stage]
  return (
    <Pill tone={APP_TONE[PULL_REQUEST_STAGE_TONE[stage]]} icon={<Icon strokeWidth={2.2} />} className={className}>
      {reviewed ? t('You reviewed') : stageLabel(stage)}
    </Pill>
  )
}
