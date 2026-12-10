import { useState } from 'react'
import { View } from 'react-native'
import { Pause, Play, ShieldCheck, X } from '../icons'
import { GOAL_LIMIT_CHOICES, type ChatGoal } from '@ramu/shared/types'
import { goalContinues, goalReason, isUserPaused } from '@ramu/shared/chat/goalHold'
import { font, radius, space, useTheme } from '../theme'
import { ago, useSay, useT } from '../i18n'
import { GoalVerifySheet } from './GoalVerifySheet'
import { Button, ClampedText, T, Toggle } from './ui'
import { goalQuickLine } from '../runtime/goalQuick'
import { ChoiceRow } from './SettingRows'
import { goalLoop } from '@ramu/shared/chat/goalHistory'
import { providerNames } from '../runtime/types'

/** Which loop drives the goal (the provider's own /goal or Ramu's), what that loop counted, and its last reason. */
function GoalLoopLine({ goal }: { goal: ChatGoal }) {
  const say = useSay()
  const loop = goalLoop(goal)
  const parts = [
    loop.provider ? say('Driven by {0}’s own /goal', { 0: providerNames[loop.provider] }) : say('Driven by Ramu'),
    ...(loop.tokens ? [say('{0} tokens', { 0: loop.tokens })] : []),
    ...(loop.time ? [loop.time] : []),
  ]
  return (
    <View style={{ gap: space.xs }} accessibilityHint={say('Ramu checks completion whichever loop drives the goal.')}>
      <T size={font.caption} tone="text2">
        {parts.join(' · ')}
      </T>
      {loop.reason ? (
        <ClampedText text={say('Last reason: {0}', { 0: loop.reason })} size={font.caption} tone="text2" />
      ) : null}
    </View>
  )
}

/**
 * The quick check from the project's ramu.json, run after each turn that changed files: how its latest run ended and
 * the switch that turns it off for this goal. Absent when the project names none.
 */
function GoalQuickCheck({ goal, onToggle }: { goal: ChatGoal; onToggle?: (on: boolean) => void }) {
  const say = useSay()
  const { c } = useTheme()
  const line = goalQuickLine(goal)
  if (!line) return null
  const state = !line.on
    ? say('Quick check off')
    : line.latest
      ? say('Quick check: {0} · {1}', { 0: say(...line.latest.copy), 1: ago(line.latest.at) })
      : say('Quick check after each turn')
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
      <View style={{ flex: 1, gap: space.xs }}>
        <T size={font.caption} tone={line.failed ? 'need' : 'text2'} weight="600">
          {state}
        </T>
        <View
          style={{
            paddingHorizontal: space.s,
            paddingVertical: space.xs,
            borderRadius: radius.s,
            backgroundColor: c.fill,
          }}
        >
          <T mono size={font.caption} tone="text2" numberOfLines={2} copyable>
            {line.command}
          </T>
        </View>
      </View>
      {onToggle ? (
        <Toggle value={line.on} onValueChange={onToggle} accessibilityLabel={say('Quick check after each turn')} />
      ) : null}
    </View>
  )
}

/**
 * A thread's goal in its own sheet: the whole objective to read, where it stands, the command that checks it, and
 * named actions. The row above the message box keeps the one-line form; a sheet has the room to say all of it.
 */
export function GoalSheet({
  goal,
  onToggle,
  onClear,
  onVerify,
  defaultLimit,
  onLimit,
  onQuickCheck,
}: {
  goal: ChatGoal
  onToggle?: () => void
  onClear?: () => void
  /** Sets the goal's verification command, or removes it with null; rejects with the host's reason. */
  onVerify?: (command: string | null) => Promise<void>
  /** Settings' limit on automatic turns, which this goal follows until it has its own; null is none. */
  defaultLimit: number | null
  /** Sets how many automatic turns this goal may take: a number, null for none, or `default` for Settings'. */
  onLimit?: (limit: number | null | 'default') => void
  /** Turns the quick check after each turn on or off for this goal. */
  onQuickCheck?: (on: boolean) => void
}) {
  const say = useSay()
  const t = useT()
  const { c } = useTheme()
  const [verifying, setVerifying] = useState(false)
  // Only a goal the person paused reads as paused; one held by a usage limit continues by itself.
  const paused = isUserPaused(goal)
  // Stopped at its turn limit, blocked or paused: Resume starts it again, with a turn limit's count from zero.
  const resumable = !goalContinues(goal)
  // Stopped at its turn limit, it waits on the person: Resume and a higher limit sit together below.
  const atLimit = goal.status === 'turn-limit'
  const stopped = atLimit || goal.status === 'blocked'
  const word = goal.status === 'completed' ? 'Done' : stopped ? 'Needs you' : paused ? 'Paused' : null
  const reason = goalReason(goal.reason)
  return (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.l }}>
      <View style={{ gap: space.s }}>
        {/* Its state in a word, as the chip says it; how many turns it took is not progress toward the goal. */}
        {word ? (
          <T size={font.caption} tone={stopped ? 'need' : 'text2'} weight="600">
            {say(word)}
          </T>
        ) : null}
        {/* An objective runs to thousands of characters: six lines keep the limit and actions below within reach. */}
        <ClampedText text={goal.objective} style={{ lineHeight: 22 }} />
        {reason ? <ClampedText text={reason} size={font.control} tone="text2" /> : null}
        {goal.status !== 'completed' ? <GoalLoopLine goal={goal} /> : null}
      </View>
      {goal.verify ? (
        <View style={{ gap: space.xs }}>
          <T size={font.caption} tone="text2" weight="600">
            {t.verifyCommand}
          </T>
          <View style={{ padding: space.m, borderRadius: radius.m, backgroundColor: c.fill }}>
            <T mono size={font.control} tone="text2" copyable>
              {goal.verify}
            </T>
          </View>
        </View>
      ) : null}
      {goal.status !== 'completed' ? <GoalQuickCheck goal={goal} onToggle={onQuickCheck} /> : null}
      {onLimit ? (
        // This goal only: Settings keep the limit every other goal starts with. At the limit, raise it, then Resume.
        <ChoiceRow
          title={atLimit ? say('Raise the turn limit, then resume') : say('Turn limit for this goal')}
          value={goal.maxTurns === undefined ? 'default' : goal.maxTurns === null ? 'none' : String(goal.maxTurns)}
          options={[
            {
              value: 'default',
              label:
                defaultLimit === null
                  ? say('Settings default (no limit)')
                  : say('Settings default ({0})', { 0: defaultLimit }),
            },
            ...[...new Set([...GOAL_LIMIT_CHOICES, ...(goal.maxTurns ? [goal.maxTurns] : [])])]
              .sort((a, b) => a - b)
              .map((n) => ({ value: String(n), label: say('Limit {0}', { 0: n }) })),
            { value: 'none', label: say('No limit') },
          ]}
          onChange={(next) => onLimit(next === 'default' ? 'default' : next === 'none' ? null : Number(next))}
        />
      ) : null}
      <View style={{ gap: space.s }}>
        {onToggle && goal.status !== 'completed' ? (
          <Button
            kind="secondary"
            icon={resumable ? Play : Pause}
            title={resumable ? say('Resume goal') : say('Pause goal')}
            onPress={onToggle}
          />
        ) : null}
        {onVerify ? (
          <Button
            kind="secondary"
            icon={ShieldCheck}
            title={goal.verify ? t.verifyEdit : t.verifySet}
            onPress={() => setVerifying(true)}
          />
        ) : null}
        {onClear ? <Button kind="destructive" icon={X} title={say('Clear goal')} onPress={onClear} /> : null}
      </View>
      {onVerify ? (
        <GoalVerifySheet open={verifying} goal={goal} onClose={() => setVerifying(false)} onSave={onVerify} />
      ) : null}
    </View>
  )
}
