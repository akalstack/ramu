import { useState } from 'react'
import { View } from 'react-native'
import { Hourglass, X } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { space, useTheme } from '../theme'
import { ActivityPill } from './ActivityPill'
import { Card, Divider, IconButton, Sheet, tap } from './ui'
import { ActivityItem } from './ActivitySheets'

/**
 * What a thread that started threads waits on: notes it gets back once the threads
 * it named have all sent their final report, as the desktop shows them in its tray. One quiet pill in the thread's
 * activity row opens them in a sheet, where the person reads each note and the threads it waits for, and can cancel it.
 */
export function RamuFollowUps({ computerId, taskId }: { computerId: string; taskId: string | undefined }) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const chats = store.chats.filter((chat) => chat.computerId === computerId)
  const followUps = chats.find((chat) => chat.taskId === taskId)?.followUps ?? []
  if (!followUps.length) return null
  const cancel = (id: string) => {
    tap()
    setCancelling(id)
    void store
      .invoke(computerId, 'threads.cancelFollowUp', id)
      .then(() => store.refresh(computerId))
      .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setCancelling(null))
  }
  return (
    <>
      <ActivityPill icon={Hourglass} label={say('Follow-ups')} count={followUps.length} onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Follow-ups')}>
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.l }}>
          <Card>
            {followUps.map((followUp, index) => {
              const waiting = followUp.threadIds
                .filter((id) => !followUp.reported.includes(id))
                .map((id) => chats.find((chat) => chat.taskId === id)?.title || say('a thread'))
              const detail = `${say('Waiting for {0}', { 0: waiting.join(', ') })}${
                followUp.reported.length > 0
                  ? ` · ${say('{0} of {1} reported', { 0: followUp.reported.length, 1: followUp.threadIds.length })}`
                  : ''
              }`
              return (
                <View key={followUp.id}>
                  {index ? <Divider inset={space.l + 18 + space.m} /> : null}
                  <ActivityItem
                    lead={<Hourglass size={16} color={c.text2} />}
                    title={followUp.note}
                    titleLines={2}
                    detail={detail}
                    actions={
                      <IconButton
                        icon={X}
                        label={say('Cancel follow-up')}
                        size={32}
                        disabled={cancelling !== null || !store.isOnline(computerId)}
                        onPress={() => cancel(followUp.id)}
                      />
                    }
                  />
                </View>
              )
            })}
          </Card>
        </View>
      </Sheet>
    </>
  )
}
