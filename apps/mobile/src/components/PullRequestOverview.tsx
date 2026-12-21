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
import type { ForgeService, PullRequestSummary } from '@ramu/shared/types'
import { pullRequestRef } from '@ramu/shared/pullRequests'
import { pullRequestStatusOf, type PullRequestNextStep, type PullRequestStatusRow } from '@ramu/shared/pullRequestState'
import {
  READINESS_WAITING,
  pullRequestReadiness,
  type ReadinessRow,
  type ReadinessTone,
} from '@ramu/shared/pullRequestReadiness'
import { badgeText } from '@ramu/shared/countBadges'
import { copyText } from '../runtime/feedback'
import { diffCount } from '../runtime/pullRequestList'
import { font, radius, space, useTheme } from '../theme'
import { ago, useSay } from '../i18n'
import { Card, Divider, T, paletteTone, iconRowDivider } from './ui'
import { StateBadge } from './PullRequestParts'
import { PullRequestOwners } from './PullRequestOwners'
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

/**
 * A pull request's headline, in the order Ramu works on it: its one status first, so the screen answers "what does it need"
 * before anything else; then the title; then a quiet line of who, which branches (each copies on tap), how big and when, for when the person needs them.
 */
export function PullRequestHeadline({
  computerId,
  row,
  service,
}: {
  /** The host its people's pictures are fetched through. */
  computerId: string
  /** The pull request with what its status is read from. */
  row: PullRequestStatusRow
  service: ForgeService
}) {
  const say = useSay()
  const { c } = useTheme()
  const { pr } = row
  const sized = pr.additions !== undefined && pr.deletions !== undefined
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row' }}>
        <StateBadge state={pullRequestStatusOf(row).badge} />
      </View>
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
        {pr.author || pr.assignees?.length ? (
          <>
            <PullRequestOwners computerId={computerId} pr={pr} />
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
 * Where an open pull request stands, as the desktop's Overview leads with it: what still holds it, each a row that can
 * open what it is about, everything already in place on one line, then why it waits when there is nothing to do. The
 * one action sits in the bar at the bottom of the screen.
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
  const { open, settled } = pullRequestReadiness(pr, openThreads, say)
  return (
    <Card>
      {open.map((row, index) => {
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
                {row.text}
              </T>
              {extra}
              {press ? <ChevronRight size={15} color={c.text2} /> : null}
            </Pressable>
          </View>
        )
      })}
      {settled.length ? (
        <>
          {open.length ? <Divider {...iconRowDivider(16)} /> : null}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: space.m,
              paddingHorizontal: space.l,
              paddingVertical: space.m,
            }}
          >
            <CircleCheck size={16} color={color('ok')} style={{ marginTop: 1 }} />
            <T size={font.control} tone="text2" style={{ flex: 1 }}>
              {settled.join(' · ')}
            </T>
          </View>
        </>
      ) : null}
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
