import { useState } from 'react'
import { CircleAlert } from '../icons'
import { DEFAULT_GOAL_PREFERENCES, goalLimitNotice } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { ComposerNotice } from './ComposerNotice'
import { Sheet } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'

/**
 * One line above the message box while a goal is stopped at its turn limit, as the desktop's: "Goal needs you · It
 * stopped at its turn limit before it was finished", with Resume. Tapping the line raises this goal's own limit.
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
        title={say('Goal needs you')}
        detail={say('It stopped at its turn limit before it was finished')}
        action={{ label: say('Resume'), primary: true, disabled, onPress: () => store.toggleGoal(chat.id) }}
        onOpen={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Raise limit')}>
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
