import { Linking, Pressable, View } from 'react-native'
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
} from '../icons'
import type { PullRequestSummary, TaskPullRequest } from '@ramu/shared/types'
import { outsideRepository, pullRequestGlyph } from '@ramu/shared/pullRequests'
import {
  PULL_REQUEST_GLYPH_TONE,
  linkedPullRequests,
  pullRequestChecksChip,
  type PullRequestBadge,
  type PullRequestStateIcon,
} from '@ramu/shared/pullRequestState'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { StatusGlyph } from './StatusGlyph'
import { Pill, T, paletteTone } from './ui'

const GLYPHS = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  merged: GitMerge,
  closed: GitPullRequestClosed,
}

/**
 * A pull request's shape in its state colour, with a small dot when its state needs attention (failing checks,
 * conflicts, replies ready) or an agent works on it, as the desktop draws it.
 */
export function PullRequestGlyph({
  pr,
  state,
  size = 13,
  color,
}: {
  pr: Pick<PullRequestSummary, 'state' | 'draft'>
  /** Its status, when the row knows: its tone puts a dot on the shape while it needs attention. */
  state?: PullRequestBadge | null
  size?: number
  /** Draws the shape in this colour (a list row's, tinted by its state) instead of its own, with no dot. */
  color?: string
}) {
  const { c } = useTheme()
  const glyph = pullRequestGlyph(pr)
  const Icon = GLYPHS[glyph]
  const tone = state?.tone ?? null
  const dot =
    !color && pr.state === 'open' && tone && (tone === 'bad' || tone === 'warn' || state?.key === 'agent-working')
  return (
    <View style={{ width: size, height: size }}>
      <Icon
        size={size}
        color={color ?? c[paletteTone(PULL_REQUEST_GLYPH_TONE[glyph])]}
        strokeWidth={size <= 14 ? 1.85 : 2}
      />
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

/** One mark per badge, the same as the desktop's, so a badge reads at a glance even before its words. */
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

/** A pull request state's own mark in its colour, for a line whose words already say it. */
export function PullRequestStateMark({
  icon,
  tone,
  size = 15,
}: Pick<PullRequestBadge, 'icon' | 'tone'> & { size?: number }) {
  const { c } = useTheme()
  const Icon = STATE_ICON[icon]
  return <Icon size={size} color={c[paletteTone(tone)]} />
}

/**
 * A pull request's status as a small tinted badge with its mark, as the desktop draws it. A list row and its detail
 * header draw the same badge from the same shared status, so they always read alike.
 */
export function StateBadge({
  state,
  shrink = false,
}: {
  state: PullRequestBadge
  /** Lets the label give way (cut with an ellipsis) beside a title that needs the width. */
  shrink?: boolean
}) {
  const say = useSay()
  const label = say(state.label, state.values)
  return (
    <Pill tone={paletteTone(state.tone)} icon={STATE_ICON[state.icon]} shrink={shrink} label={label}>
      {label}
    </Pill>
  )
}

/**
 * A small checks chip beside an open pull request on thread rows: one stable element whose mark, words and tone
 * change in place as checks move between running, passed and failed. Hidden when merged, closed or absent.
 */
export function ChecksChip({ pr }: { pr: Pick<TaskPullRequest, 'state' | 'checks'> | null | undefined }) {
  const say = useSay()
  const chip = pullRequestChecksChip(pr)
  if (!chip) return null
  const label = say(chip.label)
  const Icon = chip.state === 'failure' ? CircleX : chip.state === 'success' ? CircleCheck : CircleDot
  return (
    <Pill tone={paletteTone(chip.tone)} icon={Icon} shrink={false} label={label}>
      {label}
    </Pill>
  )
}

/** The rolled-up checks as one mark and a word, or nothing when the pull request has no checks. */
export function ChecksLine({ checks, compact }: { checks: PullRequestSummary['checks']; compact?: boolean }) {
  const say = useSay()
  if (!checks) return null
  const [status, tone, label] =
    checks === 'failure'
      ? (['failed', 'bad', 'Checks failed'] as const)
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

/**
 * Every pull request a thread links, for its details sheet: number, title, repository and status, each
 * opening on its Git host, with the one the row shows marked.
 */
export function LinkedPullRequests({ pr }: { pr: TaskPullRequest }) {
  const say = useSay()
  const { items, hidden } = linkedPullRequests(pr)
  return (
    <View
      style={{ paddingHorizontal: space.l, paddingTop: space.s, gap: space.s }}
      accessibilityLabel={say('Linked pull requests')}
    >
      <T size={font.caption} tone="text2" weight="600">
        {say('Linked pull requests')}
      </T>
      {items.map(({ pr: row, chosen, badge }) => {
        const repo = outsideRepository(row.repoId)
        return (
          <Pressable
            key={row.url}
            accessibilityRole="link"
            accessibilityLabel={`#${row.number} ${row.title}`}
            onPress={() => void Linking.openURL(row.url)}
            style={{ gap: 3, minWidth: 0 }}
          >
            <T size={font.control} numberOfLines={1}>
              {`#${row.number} ${row.title}`}
            </T>
            {repo || chosen ? (
              <T size={font.caption} tone="text2" numberOfLines={1}>
                {[repo, chosen ? say('Shown on the row') : null].filter(Boolean).join(' · ')}
              </T>
            ) : null}
            <View style={{ flexDirection: 'row' }}>
              <StateBadge state={badge} />
            </View>
          </Pressable>
        )
      })}
      {hidden > 0 ? (
        <T size={font.caption} tone="text2">
          {say('and {0} more', { 0: hidden })}
        </T>
      ) : null}
    </View>
  )
}
