import { useEffect, useState } from 'react'
import { Alert } from 'react-native'
import type { OpenAnswer } from '@ramu/shared/chat/openAnswer'
import { MessageCircle } from '../icons'
import { useSay } from '../i18n'
import { showError } from '../runtime/toast'
import { useStoreFields } from '../runtime/store'
import { useHostChanges } from '../runtime/useHostChanges'
import { Chip } from './ui'

/** Who in a chat app still waits for this thread's answer; null while nobody does. */
export function useOpenAnswer(hostId: string, sessionId: string | undefined): OpenAnswer | null {
  const { invoke, isOnline } = useStoreFields((store) => ({ invoke: store.invoke, isOnline: store.isOnline }))
  const online = isOnline(hostId)
  const [answer, setAnswer] = useState<{ of: string; open: OpenAnswer | null } | null>(null)
  const [changes, setChanges] = useState(0)
  useHostChanges(hostId, ['channels:changed'], () => setChanges((value) => value + 1))
  useEffect(() => {
    if (!sessionId || !online) return
    let current = true
    invoke(hostId, 'channels.openAnswer', sessionId).then(
      (open) => current && setAnswer({ of: sessionId, open }),
      // The line is only there to tell; without it the message goes out all the same.
      () => {},
    )
    return () => {
      current = false
    }
  }, [hostId, sessionId, online, invoke, changes])
  return answer && answer.of === sessionId ? answer.open : null
}

/** As on the desktop: before the owner sends, whom the thread's next answer goes to, and a way not to send it there. */
export function OpenAnswerChip({ open, hostId, sessionId }: { open: OpenAnswer; hostId: string; sessionId: string }) {
  const say = useSay()
  const { invoke } = useStoreFields((store) => ({ invoke: store.invoke }))
  const label = say('The answer goes to {name} on {app}', { name: open.name, app: open.app })
  return (
    <Chip
      small
      icon={MessageCircle}
      label={label}
      accessibilityHint={say('Lets you keep the answer in Ramu')}
      onPress={() =>
        Alert.alert(label, undefined, [
          { text: say('Cancel'), style: 'cancel' },
          {
            text: say('Don’t send it to them'),
            onPress: () =>
              void invoke(hostId, 'channels.leaveUnanswered', sessionId).catch((error: unknown) =>
                showError(error instanceof Error ? error.message : String(error)),
              ),
          },
        ])
      }
    />
  )
}
