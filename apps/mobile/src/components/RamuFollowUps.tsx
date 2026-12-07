import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Hourglass, X } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { ActivityPill } from './ActivityPill'
import { Sheet, T, tap } from './ui'

/**
 * What a thread (Ramu's chat, a topic or any thread that started threads) waits on: notes it gets back once the threads
 * it named have all sent their final report, as the desktop shows them in its tray. One quiet pill in the thread's
 * activity row opens them in a sheet, where the person reads each note and the threads it waits for, and can cancel it.
 */
export function RamuFollowUps({ computerId, taskId }: { computerId: string; taskId: string | undefined }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [open, setOpen] = useState(false)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const chats = store.chats.filter((chat) => chat.computerId === computerId)
  const followUps = chats.find((chat) => chat.taskId === taskId)?.followUps ?? []
  if (!followUps.length) return null
  const label = followUps.length === 1 ? say('1 follow-up') : say('{0} follow-ups', { 0: followUps.length })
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
      <ActivityPill icon={Hourglass} label={label} onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Follow-ups')}>
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
          {followUps.map((followUp) => {
            const waiting = followUp.threadIds
              .filter((id) => !followUp.reported.includes(id))
              .map((id) => chats.find((chat) => chat.taskId === id)?.title || say('a thread'))
            return (
              <View key={followUp.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T size={font.body}>{followUp.note}</T>
                  <T size={font.caption} tone="text2">
                    {say('Waiting for {0}', { 0: waiting.join(', ') })}
                    {followUp.reported.length > 0
                      ? ` · ${say('{0} of {1} reported', { 0: followUp.reported.length, 1: followUp.threadIds.length })}`
                      : ''}
                  </T>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={say('Cancel follow-up')}
                  disabled={cancelling !== null || !store.isOnline(computerId)}
                  hitSlop={8}
                  onPress={() => cancel(followUp.id)}
                  style={{ minHeight: 32, minWidth: 32, alignItems: 'center', justifyContent: 'center' }}
                >
                  <X size={16} color={c.text2} />
                </Pressable>
              </View>
            )
          })}
        </View>
      </Sheet>
    </>
  )
}
