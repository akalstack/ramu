import { useState } from 'react'
import { View } from 'react-native'
import { Pause, Play, Trash2 } from '../icons'
import type { ChatGoal } from '@ramu/shared/types'
import { goalContinues, goalReasons, goalRowStatus } from '@ramu/shared/chat/goalHold'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { Button, ClampedText, T } from './ui'
import { goalLoop } from '@ramu/shared/chat/goalHistory'
import { providerNames } from '../runtime/types'

/** What the provider's goal loop counted. */
function GoalLoopLine({ goal }: { goal: ChatGoal }) {
  const say = useSay()
  const loop = goalLoop(goal)
  const parts = [
    ...(loop.provider ? [say('Driven by {0}’s own /goal', { 0: providerNames[loop.provider] })] : []),
    ...(loop.tokens ? [say('{0} tokens', { 0: loop.tokens })] : []),
    ...(loop.time ? [loop.time] : []),
  ]
  if (!parts.length) return null
  return (
    <T size={font.caption} tone="text2">
      {parts.join(' · ')}
    </T>
  )
}

const STATE_TONE = { run: 'accent', need: 'need', ok: 'ok', idle: 'text2' } as const

/** A goal's state in the words and colour every surface uses. */
export function GoalStateText({ goal }: { goal: ChatGoal }) {
  const say = useSay()
  const state = goalRowStatus(goal)
  return (
    <T size={font.caption} tone={STATE_TONE[state.tone]} weight="600">
      {say(state.label, state.values)}
    </T>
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
  // Blocked or paused (or stopped at the turn limit an earlier release set): Resume starts it again.
  const resumable = !goalContinues(goal)
  // The agent and the provider's loop often give the same reason: the newest shows, the other waits behind Show more.
  const [reason, earlier] = goalReasons(goal)
  const [more, setMore] = useState(false)
  return (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.l }}>
      <View style={{ gap: space.s }}>
        {/* Its state, in the words the chip and the lists use. */}
        <GoalStateText goal={goal} />
        {/* An objective runs to thousands of characters: six lines keep the actions below within reach. */}
        <ClampedText text={goal.objective} style={{ lineHeight: 22 }} />
        {reason ? <ClampedText text={reason} size={font.control} tone="text2" /> : null}
        {earlier && more ? <ClampedText text={earlier} size={font.control} tone="text2" /> : null}
        {earlier ? (
          <Button
            kind="ghost"
            title={more ? say('Show less') : say('Show more')}
            onPress={() => setMore((open) => !open)}
          />
        ) : null}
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
