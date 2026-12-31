import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { ACCESS_NOTICE } from '@ramu/shared/chatRepositories'
import { routineReminder, snoozeUntil, type SnoozeChoice } from '@ramu/shared/reminders'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { settingsHref } from '../runtime/settingsModel'
import { snoozeChoices } from '../runtime/reminders'
import { space } from '../theme'
import { useOpenThread } from './paneContext'
import { Button } from './ui'
import { afterDismissals } from '../runtime/presentation'

/**
 * A routine's reminder steps, as on the desktop: **Done** moves the routine on to its next time, **Snooze** brings the
 * reminder back later, and **Open** goes to its thread or routine. Either of the first two takes it off every device.
 */
export function ReminderActions({
  host,
  notice,
  inThread = false,
  acted,
}: {
  host: string
  notice: NeedsYouNotice
  /** Shown in the reminder's own thread, so there is nothing to open and Done is beside it. */
  inThread?: boolean
  acted: () => void
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const openThread = useOpenThread()
  const [busy, setBusy] = useState(false)
  const pc = store.computers.find((computer) => computer.id === host)
  const actionable = routineReminder(notice) && pc?.access !== 'viewer' && store.isOnline(host) && !busy
  const act = (work: (routineId: string) => Promise<unknown>) => {
    if (!routineReminder(notice)) return
    setBusy(true)
    acted()
    void work(notice.routineId)
      .then(() => store.dismissNotice(host, notice.id))
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  const snooze = (choice: SnoozeChoice) =>
    act((routineId) => store.invoke(host, 'routines.snooze', routineId, snoozeUntil(choice, Date.now())))
  const toAccess = notice.id === ACCESS_NOTICE
  const open = () => {
    acted()
    if (toAccess) store.dismissNotice(host, notice.id)
    afterDismissals(() => {
      if (toAccess) router.push(settingsHref('chat-apps'))
      else if (notice.taskId) openThread(store.resolveChat(host, notice.taskId))
      else if (notice.routineId)
        router.push({ pathname: '/routines/[id]', params: { id: notice.routineId, computer: host } })
    })
  }
  return (
    <View style={{ gap: space.s }}>
      {routineReminder(notice) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          {inThread ? null : (
            <Button
              title={say('Done')}
              disabled={!actionable}
              onPress={() => act((routineId) => store.invoke(host, 'routines.markDone', routineId))}
            />
          )}
          {snoozeChoices(say).map(({ choice, label }) => (
            <Button
              key={choice}
              kind="secondary"
              title={`${say('Snooze')} · ${label}`}
              disabled={!actionable}
              onPress={() => snooze(choice)}
            />
          ))}
        </View>
      ) : null}
      {!inThread && (notice.taskId || notice.routineId || toAccess) ? (
        <Button kind="ghost" title={say('Open')} onPress={open} />
      ) : null}
    </View>
  )
}
