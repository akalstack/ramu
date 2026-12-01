import { useState } from 'react'
import { CircleAlert } from 'lucide-react-native'
import { DEFAULT_GOAL_PREFERENCES, goalLimitNotice } from '@ramu/shared/types'
import { space } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { ComposerNotice } from './ComposerNotice'
import { Sheet, T } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'

/**
 * One line above the message box while a goal is stopped at its turn limit, as a usage limit is: the thread looks
 * finished otherwise. Continues it for another batch of turns; tapping it can raise this goal's own limit.
 */
export function GoalLimitTray({ chatId, readOnly }: { chatId: string; readOnly: boolean }) {
  const store = useStore()
  const say = useSay()
  const [open, setOpen] = useState(false)
  const chat = store.chats.find((entry) => entry.id === chatId)
  const notice =
    chat && !chat.doneAt
      ? goalLimitNotice(chat.goal, store.appPreferences[chat.computerId]?.goals ?? DEFAULT_GOAL_PREFERENCES)
      : null
  if (!chat || !notice) return null
  const disabled = readOnly || !store.isOnline(chat.computerId)
  const raise = (limit: number | null) => {
    setOpen(false)
    store.setGoalLimit(chat.id, limit)
  }
  return (
    <>
      <ComposerNotice
        icon={CircleAlert}
        title={say('Goal limit')}
        detail={say('stopped after {0} turns', { 0: notice.turns })}
        action={{ label: say('Continue'), primary: true, disabled, onPress: () => store.toggleGoal(chat.id) }}
        onOpen={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Goal turn limit reached')}>
        <T tone="muted" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {say('Stopped after {0} automatic turns, before the goal was finished', { 0: notice.turns })}
        </T>
        <SheetGroup>
          <SheetOption
            title={say('Continue for {0} more turns', { 0: notice.more })}
            disabled={disabled}
            onPress={() => {
              setOpen(false)
              store.toggleGoal(chat.id)
            }}
          />
        </SheetGroup>
        <SheetGroup title={say('Turn limit for this goal')}>
          {notice.raise.map((limit) => (
            <SheetOption
              key={limit}
              title={say('Limit {0}', { 0: limit })}
              disabled={disabled}
              onPress={() => raise(limit)}
            />
          ))}
          <SheetOption title={say('No limit')} disabled={disabled} onPress={() => raise(null)} />
        </SheetGroup>
      </Sheet>
    </>
  )
}
