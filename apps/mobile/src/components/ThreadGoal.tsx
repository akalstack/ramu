import { View } from 'react-native'
import { goalRowStatus } from '@ramu/shared/chat/goalHold'
import { WORK_GOAL_LABELS } from '@ramu/shared/workCards'
import { DEFAULT_GOAL_PREFERENCES } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space } from '../theme'
import { GoalSheet } from './GoalSheet'
import { confirmClearGoal } from './confirmClearGoal'
import { ClampedText, Sheet, T } from './ui'

/**
 * The thread's goal as a sheet, which its chip opens: the goal in full with every control, as the desktop's goal strip
 * shows when opened. Offline it reads the objective and its state, without controls.
 */
export function ThreadGoal({ chat, open, onClose }: { chat: Chat; open: boolean; onClose: () => void }) {
  const say = useSay()
  const store = useStore()
  const online = store.isOnline(chat.computerId)
  const goal = chat.goal
  return (
    <Sheet open={open} onClose={onClose} title={say('Goal')}>
      <View style={{ paddingHorizontal: space.l, paddingBottom: space.l }}>
        {goal && online ? (
          <View style={{ marginHorizontal: -space.l, marginBottom: -space.l }}>
            <GoalSheet
              goal={goal}
              onToggle={() => store.toggleGoal(chat.id)}
              onClear={() => confirmClearGoal(say, () => store.clearGoal(chat.id))}
              onVerify={(command) => store.setGoalVerify(chat.id, command)}
              defaultLimit={store.appPreferences[chat.computerId]?.goals?.maxTurns ?? DEFAULT_GOAL_PREFERENCES.maxTurns}
              onLimit={(limit) => store.setGoalLimit(chat.id, limit)}
              onQuickCheck={(on) => store.setGoalQuick(chat.id, on)}
            />
          </View>
        ) : goal ? (
          <View style={{ gap: space.xs, paddingTop: space.m }}>
            <ClampedText text={goal.objective} size={font.control} />
            <T
              size={font.caption}
              tone={goalRowStatus(goal).tone === 'need' ? 'need' : goal.status === 'completed' ? 'ok' : 'text2'}
            >
              {say(WORK_GOAL_LABELS[goal.status])}
            </T>
            <T size={font.caption} tone="text2">
              {say('Reconnect to use these controls.')}
            </T>
          </View>
        ) : (
          <T size={font.caption} tone="text2" style={{ paddingTop: space.m }}>
            {say('No goal set')}
          </T>
        )}
      </View>
    </Sheet>
  )
}
