import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  ChevronRight,
  CircleCheck,
  CircleDot,
  CircleX,
  GitMerge,
  MessageSquare,
  Users,
  WifiOff,
  type LucideIcon,
} from '../icons'
import type { ForgeService, PullRequestStage, PullRequestSummary } from '@ramu/shared/types'
import { pullRequestRef, pullRequestWaitingDetail } from '@ramu/shared/pullRequests'
import {
  READINESS_WAITING,
  readinessRows,
  type ReadinessRow,
  type ReadinessTone,
} from '@ramu/shared/pullRequestReadiness'
import type { PullRequestNextStep } from '@ramu/shared/pullRequests'
import { ordinal } from '@ramu/shared/i18n'
import { DELIVERY_STEP_LABELS } from '@ramu/shared/chat/threadLifecycle'
import type { StatusKind } from '@ramu/shared/tokens'
import { badgeText } from '@ramu/shared/countBadges'
import { copyText } from '../runtime/feedback'
import { useStoreValue } from '../runtime/store'
import { diffCount } from '../runtime/pullRequestList'
import { font, radius, space, useTheme } from '../theme'
import { ago, useSay } from '../i18n'
import { Card, Divider, T, paletteTone, iconRowDivider } from './ui'
import { ChecksLine, StageText } from './PullRequestParts'
import { StatusGlyph } from './StatusGlyph'
import { Glass } from './Glass'
import { GlassButton } from './Screen'
import { ReadableColumn } from './ReadableColumn'

/** A branch name that copies itself on tap, as the services let you grab it. */
function BranchName({ name }: { name: string }) {
  const say = useSay()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say('Copy branch {0}', { 0: name })}
      // A caption line, reaching the touch target.
      hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
      onPress={() => {
        void copyText(name)
      }}
      style={({ pressed }) => ({ flexShrink: 1, opacity: pressed ? 0.6 : 1 })}
    >
      {/* Branches of one person often share a long start and differ at the end, so the middle is what gives way. */}
      <T size={font.caption} mono tone="text2" numberOfLines={1} ellipsizeMode="middle">
        {name}
      </T>
    </Pressable>
  )
}

/** The `·` between details, which a screen reader skips. */
function Dot() {
  return (
    <T size={font.caption} tone="text3" accessibilityElementsHidden importantForAccessibility="no">
      ·
    </T>
  )
}

/** Where the linked thread's Deliver stands, in the words its thread row and Thread info use. */
function DeliverFact({ computerId, taskId }: { computerId: string; taskId?: string }) {
  const say = useSay()
  const chat = useStoreValue((store) =>
    taskId ? store.chats.find((entry) => entry.computerId === computerId && entry.taskId === taskId) : undefined,
  )
  const fact: [StatusKind, string] | null = chat?.delivery
    ? chat.delivery.state === 'landing'
      ? ['running', say(chat.delivery.step ? DELIVERY_STEP_LABELS[chat.delivery.step] : 'Delivering')]
      : ['idle', say('In line to deliver · {2}', { 2: ordinal(chat.delivery.position) })]
    : chat?.deliveryReturn
      ? [
          'failed',
          chat.deliveryReturn.reason === 'checks'
            ? say('A check failed while delivering')
            : chat.deliveryReturn.owner
              ? say('Delivering conflicts with "{0}"', { 0: chat.deliveryReturn.owner.title })
              : say('Delivering conflicts with main'),
        ]
      : null
  if (!fact) return null
  const [status, words] = fact
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
      <StatusGlyph status={status} size={12} label={null} />
      <T
        size={font.caption}
        tone={status === 'failed' ? 'bad' : status === 'running' ? 'run' : 'text2'}
        numberOfLines={1}
        style={{ flexShrink: 1 }}
      >
        {words}
      </T>
    </View>
  )
}

/**
 * A pull request's headline, in the order Ramu works on it: where it stands first (its stage, its checks and the
 * linked thread's Deliver), so the screen answers "what does it need" before anything else; then the title; then a
 * quiet line of who, which branches (each copies on tap), how big and when, for when the person needs them.
 */
export function PullRequestHeadline({
  pr,
  service,
  stage,
  computerId,
  threadTaskId,
}: {
  pr: PullRequestSummary
  service: ForgeService
  stage: PullRequestStage
  computerId: string
  /** The thread working on it, whose Deliver state shows beside the stage. */
  threadTaskId?: string
}) {
  const say = useSay()
  const { c } = useTheme()
  // A stage about the checks already says how they stand.
  const checks = pr.state === 'open' && stage !== 'checks-failing' && stage !== 'checks-pending' ? pr.checks : null
  const waiting = pullRequestWaitingDetail(stage, pr.waiting, say)
  const sized = pr.additions !== undefined && pr.deletions !== undefined
  return (
    <View style={{ gap: space.s }}>
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.m, rowGap: space.xs }}
      >
        <StageText stage={stage} pr={pr} />
        <ChecksLine checks={checks} />
        <DeliverFact computerId={computerId} taskId={threadTaskId} />
      </View>
      {waiting ? (
        <T size={font.caption} tone="text2">
          {waiting}
        </T>
      ) : null}
      <T size={font.heading} weight="600" selectable style={{ lineHeight: 24 }}>
        {pr.title}{' '}
        <T size={font.heading} weight="400" tone="text3">
          {pullRequestRef(service, pr.number)}
        </T>
      </T>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: 6,
          rowGap: space.xs,
          paddingTop: space.s,
          borderTopWidth: 1,
          borderTopColor: c.line,
        }}
      >
        {pr.author ? (
          <>
            <T size={font.caption} tone="text2">
              {pr.author}
            </T>
            <Dot />
          </>
        ) : null}
        <BranchName name={pr.headBranch} />
        <T size={font.caption} tone="text3" accessibilityLabel={say('into')}>
          →
        </T>
        <BranchName name={pr.baseBranch} />
        {sized ? (
          <>
            <Dot />
            <T
              size={font.caption}
              accessibilityLabel={say('{0} lines added, {1} removed', { 0: pr.additions ?? 0, 1: pr.deletions ?? 0 })}
              style={{ fontVariant: ['tabular-nums'] }}
            >
              <T size={font.caption} tone="ok">{`+${diffCount(pr.additions ?? 0)}`}</T>
              <T size={font.caption} tone="bad">{` −${diffCount(pr.deletions ?? 0)}`}</T>
            </T>
          </>
        ) : null}
        <Dot />
        <T size={font.caption} tone="text3">
          {say('Updated {0}', { 0: ago(pr.updatedAt) })}
        </T>
        {pr.fork ? (
          <>
            <Dot />
            <T size={font.caption} tone="text3">
              {say('From a fork')}
            </T>
          </>
        ) : null}
        {/* The app's chip look (a quiet fill, no edge), each kept to the line so a long label cannot run off it. */}
        {pr.labels?.map((label) => (
          <View
            key={label}
            style={{
              maxWidth: '100%',
              flexShrink: 1,
              paddingHorizontal: 6,
              paddingVertical: 1,
              borderRadius: radius.chip,
              backgroundColor: c.fill,
            }}
          >
            <T size={font.micro} weight="500" tone="text2" numberOfLines={1}>
              {label}
            </T>
          </View>
        ))}
      </View>
    </View>
  )
}

const ROW_ICON: Record<ReadinessRow['key'], LucideIcon> = {
  checks: CircleDot,
  review: Users,
  merge: GitMerge,
  conversations: MessageSquare,
}

function readinessIcon(row: ReadinessRow): LucideIcon {
  if (row.key !== 'checks') return ROW_ICON[row.key]
  return row.tone === 'ok' ? CircleCheck : row.tone === 'bad' ? CircleX : CircleDot
}

/**
 * Where an open pull request stands, as the desktop's Overview leads with it: checks, reviews, merging and what is
 * unresolved, each a row that can open what it is about, then why it waits when there is nothing to do. The one action
 * sits in the bar at the bottom of the screen.
 */
export function PullRequestReadinessCard({
  pr,
  openThreads,
  step,
  onRow,
  rowAction,
}: {
  pr: PullRequestSummary
  openThreads: number
  step: PullRequestNextStep
  /** Opens what a row is about (the conversations, the files); rows without one are plain. */
  onRow?: (key: ReadinessRow['key']) => (() => void) | undefined
  /** A small action on a row, such as Re-run failed checks. */
  rowAction?: (key: ReadinessRow['key']) => ReactNode
}) {
  const say = useSay()
  const { c } = useTheme()
  if (pr.state !== 'open') return null
  const color = (tone: ReadinessTone) => c[paletteTone(tone)]
  const waiting = READINESS_WAITING[step]
  return (
    <Card>
      {readinessRows(pr, openThreads).map((row, index) => {
        const Icon = readinessIcon(row)
        const press = onRow?.(row.key)
        const extra = rowAction?.(row.key)
        return (
          <View key={row.key}>
            {index ? <Divider {...iconRowDivider(16)} /> : null}
            <Pressable
              accessibilityRole={press ? 'button' : undefined}
              disabled={!press}
              onPress={press}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.m,
                minHeight: 44,
                paddingHorizontal: space.l,
                paddingVertical: space.s,
                backgroundColor: pressed && press ? c.pressed : 'transparent',
              })}
            >
              <Icon size={16} color={color(row.tone)} />
              <T size={font.control} tone="text2" style={{ flex: 1 }}>
                {say(row.text, row.values)}
              </T>
              {extra}
              {press ? <ChevronRight size={15} color={c.text2} /> : null}
            </Pressable>
          </View>
        )
      })}
      {waiting ? (
        <>
          <Divider />
          <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingVertical: space.m }}>
            {say(waiting)}
          </T>
        </>
      ) : null}
    </Card>
  )
}

/** Past `PullRequestWorkRow`'s 17pt icon. */
export const PULL_REQUEST_WORK_DIVIDER = iconRowDivider(17)

/** One way to work on the pull request (open its thread, have an agent review it, clone it), as a list row. */
export function PullRequestWorkRow({
  icon: Icon,
  title,
  help,
  disabled,
  onPress,
}: {
  icon: LucideIcon
  title: string
  help?: string
  disabled?: boolean
  onPress: () => void
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        onPress()
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        minHeight: 48,
        paddingHorizontal: space.l,
        paddingVertical: space.s,
        opacity: disabled ? 0.5 : 1,
        backgroundColor: pressed ? c.pressed : 'transparent',
      })}
    >
      <Icon size={17} color={c.text2} />
      <View style={{ flex: 1, gap: 2 }}>
        <T weight="500">{title}</T>
        {help ? (
          <T size={font.caption} tone="text2" numberOfLines={2}>
            {help}
          </T>
        ) : null}
      </View>
      <ChevronRight size={15} color={c.text2} />
    </Pressable>
  )
}

/** A quiet note in a tinted box: offline, outside every project, a fork. */
export function PullRequestNote({ icon: Icon = WifiOff, children }: { icon?: LucideIcon; children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: space.s,
        padding: space.m,
        borderRadius: radius.m,
        backgroundColor: c.raised2,
      }}
    >
      <Icon size={15} color={c.text2} style={{ marginTop: 2 }} />
      <T size={font.caption} tone="text2" style={{ flex: 1, lineHeight: 18 }}>
        {children}
      </T>
    </View>
  )
}

/** How tall the floating action bar is above the safe area, for the page to scroll its last content clear of it. */
export const ACTION_BAR_SPACE = 48 + space.s * 2

/** The bar's one prominent action. */
export interface PullRequestBarAction {
  key: string
  title: string
  icon?: LucideIcon
  onPress: () => void
  disabled?: boolean
}

/** A round glass shortcut beside the action bar's primary button, with an optional count badge. */
export interface PullRequestBarShortcut {
  icon: LucideIcon
  label: string
  count?: number
  disabled?: boolean
  onPress: () => void
}

function ShortcutCircle({ shortcut, disabled }: { shortcut: PullRequestBarShortcut; disabled?: boolean }) {
  const { c } = useTheme()
  const Icon = shortcut.icon
  const off = !!disabled || !!shortcut.disabled
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shortcut.label}
      accessibilityState={{ disabled: off }}
      disabled={off}
      hitSlop={4}
      onPress={() => {
        shortcut.onPress()
      }}
      style={{ opacity: off ? 0.5 : 1 }}
    >
      <Glass
        radius={radius.full}
        interactive
        style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon size={20} color={c.text} strokeWidth={2} />
        {shortcut.count ? (
          <View
            style={{
              position: 'absolute',
              top: 4,
              right: 4,
              minWidth: 16,
              height: 16,
              paddingHorizontal: 4,
              borderRadius: radius.full,
              backgroundColor: c.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <T size={font.micro} weight="700" style={{ color: c.primaryInk, fontVariant: ['tabular-nums'] }}>
              {badgeText(shortcut.count)}
            </T>
          </View>
        ) : null}
      </Glass>
    </Pressable>
  )
}

/**
 * The pull request's next step, floating in glass over the page as the composer does, so the content scrolls beneath
 * it. Round shortcuts beside it open the thread working on it and finish the review in one tap from any tab; every
 * other action is in the header's menu. With nothing to do here (offline, view only) it says why instead of showing a
 * button that cannot work.
 */
export function PullRequestActionBar({
  primary,
  shortcut,
  trailingShortcut,
  note,
  busy,
}: {
  primary: PullRequestBarAction | null
  shortcut?: PullRequestBarShortcut | null
  /** One-tap trailing shortcut beside the primary button (such as Finish review while Overview shows another next step). */
  trailingShortcut?: PullRequestBarShortcut | null
  note?: { text: string; icon?: LucideIcon } | null
  busy?: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  if (!primary && !shortcut && !trailingShortcut && !note) return null
  const NoteIcon = note?.icon ?? WifiOff
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingTop: space.s,
        paddingBottom: Math.max(insets.bottom, space.s),
      }}
    >
      <ReadableColumn
        style={{
          pointerEvents: 'box-none',
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingHorizontal: space.l,
        }}
      >
        {shortcut ? <ShortcutCircle shortcut={shortcut} /> : null}
        {primary ? (
          <GlassButton
            primary
            icon={busy ? undefined : primary.icon}
            title={busy ? say('Working…') : primary.title}
            disabled={busy || primary.disabled}
            onPress={primary.onPress}
            style={{ flex: 1 }}
          />
        ) : note ? (
          <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
            <Glass
              radius={radius.full}
              style={{
                minHeight: 48,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: space.s,
                paddingHorizontal: space.l,
              }}
            >
              <NoteIcon size={15} color={c.text2} />
              <T size={font.control} tone="text2" numberOfLines={2} style={{ flexShrink: 1, textAlign: 'center' }}>
                {note.text}
              </T>
            </Glass>
          </View>
        ) : (
          <View style={{ flex: 1 }} pointerEvents="none" />
        )}
        {trailingShortcut ? <ShortcutCircle shortcut={trailingShortcut} disabled={busy} /> : null}
      </ReadableColumn>
    </View>
  )
}
