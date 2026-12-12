import { useState } from 'react'
import { View } from 'react-native'
import { followUpChecklists } from '@ramu/shared/chat/followUps'
import { Circle, CircleCheck, Hourglass, X } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { ActivityPill } from './ActivityPill'
import { Card, Divider, IconButton, Sheet, T, tap } from './ui'
import { ActivityItem, ACTIVITY_ITEM_DIVIDER } from './ActivitySheets'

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
  const chat = chats.find((candidate) => candidate.taskId === taskId)
  const followUps = chat?.followUps ?? []
  const lists = followUpChecklists(followUps, chat?.followUpsDone ?? [])
  if (!lists.length) return null
  const titleOf = (id: string) => chats.find((candidate) => candidate.taskId === id)?.title || say('a thread')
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
          {lists.map((list) => (
            <View key={list.key} style={{ gap: space.xs, marginBottom: space.m }}>
              <T size={font.caption} tone="text2" numberOfLines={2}>
                {list.waitingFor.length
                  ? `${say('Waiting for {0}', { 0: list.waitingFor.map(titleOf).join(', ') })}${
                      list.waitingFor.length < list.threadIds.length
                        ? ` · ${say('{0} of {1} reported', {
                            0: list.threadIds.length - list.waitingFor.length,
                            1: list.threadIds.length,
                          })}`
                        : ''
                    }`
                  : say('Every thread reported')}
              </T>
              <Card>
                {list.steps.map((step, index) => (
                  <View key={step.id}>
                    {index ? <Divider {...ACTIVITY_ITEM_DIVIDER} /> : null}
                    <ActivityItem
                      lead={step.done ? <CircleCheck size={16} color={c.ok} /> : <Circle size={16} color={c.text2} />}
                      title={step.label}
                      titleLines={2}
                      detail={step.done ? say('Done') : null}
                      actions={
                        step.done ? null : (
                          <IconButton
                            icon={X}
                            label={say('Cancel follow-up')}
                            size={32}
                            disabled={cancelling !== null || !store.isOnline(computerId)}
                            onPress={() => cancel(step.id)}
                          />
                        )
                      }
                    />
                  </View>
                ))}
              </Card>
            </View>
          ))}
        </View>
      </Sheet>
    </>
  )
}
