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
import { outsideRepository } from '@ramu/shared/pullRequests'
import { pullRequestGlyph } from '@ramu/shared/pullRequests'
import {
  PULL_REQUEST_GLYPH_TONE,
  linkedPullRequests,
  type PullRequestBadge,
  type PullRequestState,
  type PullRequestStateIcon,
} from '@ramu/shared/pullRequestState'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { StatusGlyph } from './StatusGlyph'
import { T, paletteTone } from './ui'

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
  /** Its most urgent badge, when the row knows: its tone puts a dot on the shape while it needs attention. */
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
        // The dot scales with the glyph and hangs just past its corner, ringed in the page colour to part it from the shape.
        <View
          style={{
            position: 'absolute',
            right: -1.5,
            bottom: -1.5,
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
  passed: CircleCheck,
  conflict: TriangleAlert,
  behind: ArrowDown,
  ready: GitMerge,
  blocked: Lock,
  queued: ListOrdered,
  auto: Zap,
}

/**
 * One side of a pull request's state as a small tinted badge with its mark, as the desktop draws it. A list row and its
 * detail header draw the same badges from the same shared state, so they always read alike.
 */
export function StateBadge({
  state,
  size = font.caption,
  shrink = false,
}: {
  state: PullRequestBadge
  size?: number
  /** Lets the label give way (cut with an ellipsis) beside a title that needs the width. */
  shrink?: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const tone = paletteTone(state.tone)
  const Icon = STATE_ICON[state.icon]
  const color = c[tone]
  const wash =
    state.tone === 'ok'
      ? c.okWash
      : state.tone === 'warn'
        ? c.needWash
        : state.tone === 'bad'
          ? c.badWash
          : state.tone === 'accent'
            ? c.accentWash
            : c.fill
  return (
    <View
      accessible
      accessibilityLabel={say(state.label, state.values)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: radius.full,
        backgroundColor: wash,
        flexShrink: shrink ? 1 : 0,
        minWidth: 0,
      }}
    >
      <Icon size={size - 1} color={color} strokeWidth={2.2} />
      <T size={size - 1} weight="600" tone={tone} numberOfLines={1} style={{ flexShrink: 1 }}>
        {say(state.label, state.values)}
      </T>
    </View>
  )
}

/** Every badge a pull request has, in the shared order, wrapping on a narrow screen: a detail header's state. */
export function StateBadges({ state, size }: { state: PullRequestState; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, flexShrink: 1, minWidth: 0 }}>
      {state.badges.map((badge) => (
        <StateBadge key={badge.key} state={badge} {...(size ? { size } : {})} />
      ))}
    </View>
  )
}

/**
 * A list row's state, the most urgent badge and "+N" for the rest, which a long press shows in full. The row's lead
 * mark is the lifecycle badge's own mark and colour, so the row has room for the title; with nothing more urgent to
 * say, the lifecycle badge itself.
 */
export function ListStateBadges({ state }: { state: PullRequestState }) {
  const say = useSay()
  const rest = state.more.length
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, minWidth: 0 }}>
      <StateBadge state={state.urgent ?? state.lifecycle} shrink />
      {rest > 0 ? (
        <T
          size={font.caption - 1}
          weight="600"
          tone="text2"
          accessibilityLabel={say('Also: {0}', { 0: state.more.map((b) => say(b.label, b.values)).join(', ') })}
        >
          {say('+{0}', { 0: rest })}
        </T>
      ) : null}
    </View>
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
 * Every pull request a thread links, for its details sheet: number, title, repository, lifecycle and most urgent badge,
 * each opening on its Git host, with the one the row shows marked.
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
      {items.map(({ pr: row, chosen, lifecycle, urgent }) => {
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
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
              <StateBadge state={lifecycle} />
              {urgent ? <StateBadge state={urgent} /> : null}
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
