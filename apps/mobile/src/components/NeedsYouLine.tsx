import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { retryThread } from '@ramu/shared/chat/threadActions'
import type { NeedsYouChat } from '@ramu/shared/needsYou'
import { REASON_STEP_LABELS, reasonLine, reasonStep } from '@ramu/shared/needsYouReasons'
import { routineReminder } from '@ramu/shared/reminders'
import { X } from '../icons'
import { useSay } from '../i18n'
import { lineReasons } from '../runtime/lineReasons'
import { useHeldThreads, useTriageItems } from '../runtime/needsYouWaiting'
import { pullRequestRoute } from '../runtime/splitLayout'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space } from '../theme'
import { ReminderActions } from './Reminders'
import { StatusGlyph } from './StatusGlyph'
import { Button, IconButton, Sheet, T } from './ui'

/**
 * Above the message box, why the thread needs the person: its most urgent reason in the words of its Needs you row, with
 * that reason's one step. A question or an approval has its own chip right below, so it is not said twice.
 */
export function NeedsYouLine({
  chat,
  asked,
  opened,
  onCloseFailure,
  onContinue,
}: {
  chat: Chat
  /** The thread's open requests have their chip, or are still being read. */
  asked: boolean
  /** The failure this thread was opened with, until the person moves on from it. */
  opened: NeedsYouChat | null
  onCloseFailure: () => void
  /** The thread is about to go on, so the conversation follows its end again. */
  onContinue: () => void
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const { reload } = useHeldThreads()
  const items = useTriageItems(null)
  const [busy, setBusy] = useState(false)
  const [snoozing, setSnoozing] = useState(false)
  const host = chat.computerId
  const reasons = lineReasons({ items, host, taskId: chat.taskId, asked, opened })
  const first = reasons[0]
  if (!first) return null
  const { reason } = first
  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  const step = reasonStep(reason)
  const take = () => {
    switch (reason.kind) {
      case 'turn-limit':
        onContinue()
        return run(async () => store.toggleGoal(chat.id))
      case 'failure':
        onContinue()
        return run(() =>
          retryThread(store.invoke as unknown as Parameters<typeof retryThread>[0], {
            hostId: host,
            taskId: chat.taskId,
          }).then(onCloseFailure),
        )
      case 'pull-request':
        return router.push(pullRequestRoute(chat.id, reason.pullRequest))
      case 'held':
        return run(() =>
          store.invoke(host, step === 'push' ? 'threads.pushHeld' : 'threads.keep', chat.taskId).then(reload),
        )
      case 'reminder': {
        const { notice } = reason
        if (routineReminder(notice))
          run(async () => {
            await store.invoke(host, 'routines.markDone', notice.routineId)
            await store.dismissNotice(host, notice.id)
          })
      }
    }
  }
  const text = reasonLine(reason, say)
  const more = reasons.length - 1
  const viewer = store.computers.find((computer) => computer.id === host)?.access === 'viewer'
  // A request is answered from its own chip or sheet; here it only says that it waits.
  const actionable = !viewer && !!step && reason.kind !== 'request'
  const reminder = reason.kind === 'reminder' && routineReminder(reason.notice) ? reason.notice : null
  const off = busy || !store.isOnline(host)
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        paddingHorizontal: space.l,
        paddingBottom: space.s,
      }}
    >
      <StatusGlyph status={reason.kind === 'failure' ? 'failed' : 'needs-you'} size={14} label={null} />
      <T size={font.control} numberOfLines={2} style={{ flex: 1 }}>
        {more > 0 ? `${text} · ${say('+{0} more', { 0: more })}` : text}
      </T>
      {actionable ? <Button size="sm" title={say(REASON_STEP_LABELS[step])} disabled={off} onPress={take} /> : null}
      {actionable && reminder ? (
        <Button size="sm" kind="ghost" title={say('Snooze')} disabled={off} onPress={() => setSnoozing(true)} />
      ) : null}
      {reason.kind === 'failure' ? <IconButton icon={X} label={say('Close')} onPress={onCloseFailure} /> : null}
      {reminder ? (
        <Sheet open={snoozing} onClose={() => setSnoozing(false)} title={say('Snooze')}>
          <View style={{ padding: space.l }}>
            <ReminderActions host={host} notice={reminder} inThread acted={() => setSnoozing(false)} />
          </View>
        </Sheet>
      ) : null}
    </View>
  )
}
