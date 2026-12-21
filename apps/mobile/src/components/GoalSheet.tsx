import { View } from 'react-native'
import { Pause, Play, Trash2 } from '../icons'
import type { ChatGoal } from '@ramu/shared/types'
import { goalContinues, goalReason, isUserPaused } from '@ramu/shared/chat/goalHold'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { Button, ClampedText, T } from './ui'
import { goalLoop } from '@ramu/shared/chat/goalHistory'
import { providerNames } from '../runtime/types'

/** What the provider's goal loop counted, and its last reason. */
function GoalLoopLine({ goal }: { goal: ChatGoal }) {
  const say = useSay()
  const loop = goalLoop(goal)
  const parts = [
    ...(loop.provider ? [say('Driven by {0}’s own /goal', { 0: providerNames[loop.provider] })] : []),
    ...(loop.tokens ? [say('{0} tokens', { 0: loop.tokens })] : []),
    ...(loop.time ? [loop.time] : []),
  ]
  if (!parts.length && !loop.reason) return null
  return (
    <View style={{ gap: space.xs }}>
      {parts.length ? (
        <T size={font.caption} tone="text2">
          {parts.join(' · ')}
        </T>
      ) : null}
      {loop.reason ? (
        <ClampedText text={say('Last reason: {0}', { 0: loop.reason })} size={font.caption} tone="text2" />
      ) : null}
    </View>
  )
}

/**
 * A thread's goal in its own sheet: the whole objective to read, where it stands, and named actions. The row above the
 * message box keeps the one-line form; a sheet has the room to say all of it.
 */
export function GoalSheet({
  goal,
  onToggle,
  onClear,
}: {
  goal: ChatGoal
  onToggle?: () => void
  onClear?: () => void
}) {
  const say = useSay()
  // Only a goal the person paused reads as paused; one held by a usage limit continues by itself.
  const paused = isUserPaused(goal)
  // Blocked or paused (or stopped at the turn limit an earlier release set): Resume starts it again.
  const resumable = !goalContinues(goal)
  const stopped = goal.status === 'turn-limit' || goal.status === 'blocked'
  const word = goal.status === 'completed' ? 'Done' : stopped ? 'Needs you' : paused ? 'Paused' : null
  const reason = goalReason(goal.reason)
  return (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.l }}>
      <View style={{ gap: space.s }}>
        {/* Its state in a word, as the chip says it. */}
        {word ? (
          <T size={font.caption} tone={stopped ? 'need' : 'text2'} weight="600">
            {say(word)}
          </T>
        ) : null}
        {/* An objective runs to thousands of characters: six lines keep the actions below within reach. */}
        <ClampedText text={goal.objective} style={{ lineHeight: 22 }} />
        {reason ? <ClampedText text={reason} size={font.control} tone="text2" /> : null}
        {goal.resumedBy && goal.status !== 'completed' ? (
          <T size={font.caption} tone="text2">
            {say('Resumed by “{0}”', { 0: goal.resumedBy.title })}
          </T>
        ) : null}
        {goal.status !== 'completed' ? <GoalLoopLine goal={goal} /> : null}
      </View>
      <View style={{ gap: space.s }}>
        {onToggle && goal.status !== 'completed' ? (
          <Button
            kind="secondary"
            icon={resumable ? Play : Pause}
            title={resumable ? say('Resume goal') : say('Pause goal')}
            onPress={onToggle}
          />
        ) : null}
        {onClear ? <Button kind="destructive" icon={Trash2} title={say('Clear goal')} onPress={onClear} /> : null}
      </View>
    </View>
  )
}
