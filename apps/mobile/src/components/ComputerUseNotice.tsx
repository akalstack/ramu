import { useSay } from '../i18n'
import { useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { Monitor, Smartphone, Square } from '../icons'
import type { ComputerSessionSummary } from '@ramu/shared/api'
import { isTestDevice, screenWords } from '@ramu/shared/computerStatus'
import { useComputerUse } from '../runtime/computerUse'
import { useLatestStore, useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, radius, slopFor, space, useTheme } from '../theme'
import { T } from './ui'
import type { RowChip } from './ActivityPill'

/**
 * A chip for each screen the thread is using (its computer, its test device), with its own Stop inside, separate from
 * the agent's Stop.
 */
export function useScreenChips(chat: Chat, onOpen: (screen: 'computer' | 'device') => void): RowChip[] {
  const say = useSay()
  const { screens, refresh } = useComputerUse(chat.computerId, chat.taskId)
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  return screens.map((session) => {
    // Unreachable, the host cannot say its agent still works there, so only the screen is named.
    const active = online && session.controller.kind === 'agent' && !session.paused
    const words = screenWords(session.runtime.id)
    const kind = isTestDevice(session.runtime.id) ? 'device' : 'computer'
    return {
      key: kind,
      place: 'screen',
      icon: kind === 'device' ? Smartphone : Monitor,
      // Named as the desktop's chip names it; the screen's own name is in its spoken label and the screen it opens.
      label: say(words.name),
      accessibilityLabel: `${say(words.open)}, ${session.target.name}`,
      detail: session.target.name,
      state: active ? 'live' : undefined,
      tone: !online ? 'off' : 'quiet',
      emphasis: active,
      onPress: () => onOpen(kind),
      trailing: <ScreenStop chat={chat} session={session} online={online} refresh={refresh} />,
    }
  })
}

function ScreenStop({
  chat,
  session,
  online,
  refresh,
}: {
  chat: Chat
  session: ComputerSessionSummary
  online: boolean
  refresh(): Promise<void> | undefined
}) {
  const say = useSay()
  const { c } = useTheme()
  const [busy, setBusy] = useState(false)
  const latest = useLatestStore()
  const words = screenWords(session.runtime.id)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say(words.stop)}
      accessibilityState={{ disabled: busy || !online }}
      disabled={busy || !online}
      onPress={(event) => {
        event.stopPropagation()
        setBusy(true)
        void latest()
          .invoke(chat.computerId, 'computer.revoke', session.screen)
          .then(() => refresh())
          .catch((error) => Alert.alert(say(words.stopFailed), error instanceof Error ? error.message : String(error)))
          .finally(() => setBusy(false))
      }}
      hitSlop={slopFor(26)}
      style={{
        width: 26,
        height: 26,
        marginLeft: space.xs,
        marginRight: 3,
        borderRadius: radius.full,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: busy || !online ? 0.4 : 1,
      }}
    >
      <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bad, opacity: 0.18 }]} />
      {busy ? <T size={font.caption}>…</T> : <Square size={10} color={c.bad} fill={c.bad} />}
    </Pressable>
  )
}
