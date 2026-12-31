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
import { pullRequestGlyph } from '@ramu/shared/pullRequests'
import {
  PULL_REQUEST_GLYPH_TONE,
  pullRequestChecksChip,
  pullRequestGlance,
  type PullRequestBadge,
  type PullRequestStateIcon,
  type PullRequestTotal,
} from '@ramu/shared/pullRequestState'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { SheetGroup, SheetOption } from './SheetOptions'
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
  inRow,
}: Pick<PullRequestBadge, 'icon' | 'tone'> & {
  size?: number
  /** In a list of threads, where its colour stays quieter than the titles. */
  inRow?: boolean
}) {
  const { c } = useTheme()
  const Icon = STATE_ICON[icon]
  const name = paletteTone(tone)
  const soft = inRow && (name === 'ok' || name === 'need' || name === 'bad')
  return <Icon size={size} color={soft ? c.rowMark[name] : c[name]} />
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
 * A small checks chip beside an open pull request on lists of them: one stable element whose mark, words and tone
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

/** How a thread's pull requests stand, on one line: "2 failed · 4 checks running · 36 merged", each with its mark. */
export function PullRequestTotals({ totals }: { totals: readonly PullRequestTotal[] }) {
  const say = useSay()
  const { c } = useTheme()
  const words = totals.map(({ label, values }) => say(label, values))
  return (
    <View
      accessible
      accessibilityLabel={words.join(', ')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0, overflow: 'hidden' }}
    >
      {totals.map((total, index) => {
        const Icon = STATE_ICON[total.icon]
        return (
          // What comes later matters less, so it gives way first when the line is short.
          <View
            key={total.key}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0, flexShrink: index ? 1 : 0 }}
          >
            {index ? (
              <T size={font.caption} tone="text2">
                ·
              </T>
            ) : null}
            <Icon size={12} color={c[paletteTone(total.tone)]} />
            <T size={font.caption} numberOfLines={1} style={{ flexShrink: 1, fontVariant: ['tabular-nums'] }}>
              {words[index]}
            </T>
          </View>
        )
      })}
    </View>
  )
}

/** The quiet line under a pull request's title in a sheet: the thread it came from, when that says something, and its state. */
export function PullRequestFoot({ state }: { state: PullRequestBadge }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
      <StateBadge state={state} />
    </View>
  )
}

/**
 * A thread's several pull requests in its details, as on the desktop: how they all stand on one line, the few that
 * matter now with one line each, and the way to the rest.
 */
export function PullRequestGlanceGroup({ pr, onAll }: { pr: TaskPullRequest; onAll?: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const { rows, totals, moreOpen } = pullRequestGlance(pr)
  return (
    <SheetGroup title={say('Pull requests')}>
      <View key="totals" style={{ paddingHorizontal: space.m, paddingVertical: space.s }}>
        <PullRequestTotals totals={totals} />
      </View>
      {rows.map(({ pr: row, badge }) => {
        const Icon = STATE_ICON[badge.icon]
        return (
          <Pressable
            key={row.url}
            accessibilityRole="link"
            accessibilityLabel={`#${row.number} ${row.title}, ${say(badge.label, badge.values)}`}
            onPress={() => void Linking.openURL(row.url)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.s,
              minHeight: 44,
              paddingHorizontal: space.m,
            }}
          >
            <Icon size={14} color={c[paletteTone(badge.tone)]} />
            <T size={font.control} numberOfLines={1} style={{ flex: 1 }}>
              {`#${row.number} ${row.title}`}
            </T>
          </Pressable>
        )
      })}
      {onAll ? (
        <SheetOption
          key="all"
          title={moreOpen ? say('{0} more open', { 0: moreOpen }) : say('View all')}
          onPress={onAll}
        />
      ) : moreOpen ? (
        <View key="more" style={{ paddingHorizontal: space.m, paddingVertical: space.s }}>
          <T size={font.caption} tone="text2">
            {say('{0} more open', { 0: moreOpen })}
          </T>
        </View>
      ) : null}
    </SheetGroup>
  )
}
