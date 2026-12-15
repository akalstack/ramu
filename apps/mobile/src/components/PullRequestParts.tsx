import { View } from 'react-native'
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
} from '../icons'
import type { PullRequestReviewStage, PullRequestStage, PullRequestSummary } from '@ramu/shared/types'
import {
  PULL_REQUEST_REVIEW_STAGE_TONE,
  PULL_REQUEST_STAGE_TONE,
  pullRequestGlyph,
  pullRequestReviewFollowUp,
  pullRequestStageWord,
  reviewedByYou,
  type PullRequestTone,
} from '@ramu/shared/pullRequests'
import { font, radius, useTheme } from '../theme'
import { useSay } from '../i18n'
import { StatusGlyph } from './StatusGlyph'
import { T, paletteTone } from './ui'

const GLYPHS = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  merged: GitMerge,
  closed: GitPullRequestClosed,
}

/** The shape's colour as the hosting services draw it: open green, draft grey, merged violet, closed red. */
const GLYPH_TONE: Record<keyof typeof GLYPHS, PullRequestTone> = {
  open: 'ok',
  draft: 'muted',
  merged: 'accent',
  closed: 'bad',
}

/**
 * A pull request's shape in its state colour, with a small dot when its stage needs attention (failing checks,
 * conflicts, replies ready) or an agent works on it, as the desktop draws it.
 */
export function PullRequestGlyph({
  pr,
  stage,
  reviewStage,
  size = 13,
  color,
}: {
  pr: Pick<PullRequestSummary, 'state' | 'draft'>
  stage?: PullRequestStage
  reviewStage?: PullRequestReviewStage
  size?: number
  /** Draws the shape in this colour (a list row's, tinted by its stage) instead of its state's, with no dot. */
  color?: string
}) {
  const { c } = useTheme()
  const glyph = pullRequestGlyph(pr)
  const Icon = GLYPHS[glyph]
  const tone = reviewStage ? PULL_REQUEST_REVIEW_STAGE_TONE[reviewStage] : stage ? PULL_REQUEST_STAGE_TONE[stage] : null
  const dot =
    !color &&
    pr.state === 'open' &&
    tone &&
    (tone === 'bad' || tone === 'warn' || (!reviewStage && stage === 'agent-working'))
  return (
    <View style={{ width: size, height: size }}>
      <Icon size={size} color={color ?? c[paletteTone(GLYPH_TONE[glyph])]} strokeWidth={size <= 14 ? 1.85 : 2} />
      {dot ? (
        // The dot scales with the glyph and sits in its corner, inside the box so no row can cut it, ringed in the page
        // colour to part it from the shape.
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: Math.max(6, Math.round(size * 0.46)),
            height: Math.max(6, Math.round(size * 0.46)),
            borderRadius: 99,
            borderWidth: 1.5,
            borderColor: c.window,
            backgroundColor: c[paletteTone(tone)],
          }}
        />
      ) : null}
    </View>
  )
}

/** One mark per stage, the same as the desktop's, so the pill reads at a glance. */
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

/**
 * The stage as a small tinted pill with its mark, for rows and headers, as the desktop draws it. Given the pull request,
 * it reads as the list row does: "Review requested" while the person's review is owed, "You reviewed" once given.
 */
export function StageText({
  stage,
  pr,
  size = font.caption,
}: {
  stage: PullRequestStage
  pr?: Pick<PullRequestSummary, 'group' | 'viewerReview'> & Partial<Pick<PullRequestSummary, 'updatedAt'>>
  size?: number
}) {
  const say = useSay()
  const { c } = useTheme()
  const reviewed = pr ? reviewedByYou(pr, stage) : false
  const followUp = pr
    ? pullRequestReviewFollowUp({ group: pr.group, viewerReview: pr.viewerReview, updatedAt: pr.updatedAt ?? 0 })
    : null
  const word = pullRequestStageWord(stage, { reviewed, asked: pr?.group === 'review', followUp })
  const requested = !reviewed && pr?.group === 'review' && stage === 'review-required'
  const tone = followUp && followUp.kind !== 'unknown' ? word.tone : requested ? 'warn' : PULL_REQUEST_STAGE_TONE[stage]
  const Icon = STAGE_ICON[stage]
  const color = c[paletteTone(tone)]
  const wash =
    tone === 'ok'
      ? c.okWash
      : tone === 'warn'
        ? c.needWash
        : tone === 'bad'
          ? c.badWash
          : tone === 'accent'
            ? c.accentWash
            : c.fill
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: radius.full,
        backgroundColor: wash,
        flexShrink: 0,
      }}
    >
      <Icon size={size - 1} color={color} strokeWidth={2.2} />
      <T size={size - 1} weight="600" tone={paletteTone(tone)} numberOfLines={1}>
        {say(word.label, word.values)}
      </T>
    </View>
  )
}

/** The rolled-up checks as one mark and a word, or nothing when the pull request has no checks. */
export function ChecksLine({ checks, compact }: { checks: PullRequestSummary['checks']; compact?: boolean }) {
  const say = useSay()
  if (!checks) return null
  const [status, tone, label] =
    checks === 'failure'
      ? (['failed', 'bad', 'Checks failing'] as const)
      : checks === 'pending'
        ? (['running', 'run', 'Checks running'] as const)
        : (['done', 'ok', 'Checks passed'] as const)
  return (
    <View
      accessible
      accessibilityLabel={say(label)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }}
    >
      <StatusGlyph status={status} size={12} label={null} />
      {compact ? null : (
        <T size={font.caption} tone={tone}>
          {say(label)}
        </T>
      )}
    </View>
  )
}
