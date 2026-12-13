import { useState } from 'react'
import { Alert, View } from 'react-native'
import { useRouter } from 'expo-router'
import { followUpSheet, followUpThreadState } from '@ramu/shared/chat/followUps'
import { Check, ChevronDown, ChevronRight, CircleCheck, Clock, Hourglass, X } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { ActivityPill } from './ActivityPill'
import { Spinner } from './Spinner'
import { Card, Chip, Divider, IconButton, Row, Sheet, T, tap } from './ui'
import { ActivityItem, ACTIVITY_ITEM_DIVIDER } from './ActivitySheets'

/**
 * What a thread that started threads waits on: notes it gets back once the threads it named have all sent their final
 * report, as the desktop shows them in its tray. One quiet pill in the thread's activity row opens them in a sheet:
 * one compact row per follow-up, in the order it will fire, by its short label with a chip per thread it waits on (a
 * spinner at work, a clock waiting its turn, a check reported) and a quiet cancel that asks first, then the ones that
 * fired lately in a collapsed Done group. About six fit on a phone screen.
 */
export function RamuFollowUps({ computerId, taskId }: { computerId: string; taskId: string | undefined }) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const chats = store.chats.filter((chat) => chat.computerId === computerId)
  const chat = chats.find((candidate) => candidate.taskId === taskId)
  const followUps = chat?.followUps ?? []
  const threadOf = (id: string) => chats.find((candidate) => candidate.taskId === id)
  const sheet = followUpSheet(followUps, chat?.followUpsDone ?? [], (id) => threadOf(id)?.title)
  if (!sheet.open.length && !sheet.done.length) return null
  const titleOf = (id: string) => threadOf(id)?.title || say('a thread')
  const confirmCancel = (id: string, label: string) =>
    Alert.alert(
      say('Cancel “{0}”?', { 0: label }),
      say('The thread won’t be woken when these threads report. Their reports still arrive.'),
      [
        { text: say('Keep'), style: 'cancel' },
        { text: say('Cancel follow-up'), style: 'destructive', onPress: () => cancel(id) },
      ],
    )
  const cancel = (id: string) => {
    tap()
    setCancelling(id)
    void store
      .invoke(computerId, 'threads.cancelFollowUp', id)
      .then(() => store.refresh(computerId))
      .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setCancelling(null))
  }
  const openThread = (id: string) => {
    setOpen(false)
    router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, id) } })
  }
  return (
    <>
      <ActivityPill icon={Hourglass} label={say('Follow-ups')} count={followUps.length} onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Follow-ups')}>
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
          {sheet.open.length ? (
            <Card>
              {sheet.open.map((followUp, index) => (
                <View key={followUp.id}>
                  {index ? <Divider inset={space.m} /> : null}
                  <View style={{ paddingVertical: space.s, paddingLeft: space.m, gap: space.xs }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                      <T size={font.body} weight="500" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
                        {followUp.label}
                      </T>
                      <IconButton
                        icon={X}
                        label={say('Cancel follow-up')}
                        size={28}
                        tone="text2"
                        disabled={cancelling !== null || !store.isOnline(computerId)}
                        onPress={() => confirmCancel(followUp.id, followUp.label)}
                      />
                    </View>
                    <View
                      accessibilityLabel={say('Waits on')}
                      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingRight: space.m }}
                    >
                      {followUp.threads.map((thread) => {
                        const name = titleOf(thread.id)
                        const state = followUpThreadState(thread, threadOf(thread.id))
                        const words = say(
                          state === 'reported' ? 'Reported' : state === 'working' ? 'Working' : 'Waiting',
                        )
                        return (
                          <Chip
                            key={thread.id}
                            small
                            label={name}
                            maxLabelWidth={160}
                            accessibilityLabel={`${name}, ${words}`}
                            lead={
                              state === 'reported' ? (
                                <Check size={12} color={c.ok} strokeWidth={2.2} />
                              ) : state === 'working' ? (
                                <Spinner size={12} color={c.text2} />
                              ) : (
                                <Clock size={12} color={c.text2} />
                              )
                            }
                            onPress={() => openThread(thread.id)}
                          />
                        )
                      })}
                    </View>
                  </View>
                </View>
              ))}
            </Card>
          ) : null}
          {sheet.done.length ? (
            <View style={{ gap: space.xs }}>
              <Row
                accessibilityRole="button"
                accessibilityState={{ expanded: showDone }}
                onPress={() => {
                  tap()
                  setShowDone((shown) => !shown)
                }}
                style={{ gap: space.xs, paddingHorizontal: space.xs, minHeight: 44 }}
              >
                <T size={font.caption} tone="text2" weight="500">
                  {say('Done ({0})', { 0: sheet.done.length })}
                </T>
                {showDone ? <ChevronDown size={14} color={c.text2} /> : <ChevronRight size={14} color={c.text2} />}
              </Row>
              {showDone ? (
                <Card>
                  {sheet.done.map((followUp, index) => (
                    <View key={followUp.id}>
                      {index ? <Divider {...ACTIVITY_ITEM_DIVIDER} /> : null}
                      <ActivityItem
                        lead={<CircleCheck size={16} color={c.ok} />}
                        title={followUp.label}
                        titleLines={2}
                      />
                    </View>
                  ))}
                </Card>
              ) : null}
            </View>
          ) : null}
        </View>
      </Sheet>
    </>
  )
}
