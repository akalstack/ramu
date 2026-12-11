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
import { ActivityPill } from './ActivityPill'

/**
 * Persistent stop controls, one for each screen the thread is using (its computer, its test device), separate from
 * agent Stop and from horizontally scrolling tools.
 */
export function ComputerUseNotice({ chat, onOpen }: { chat: Chat; onOpen?(screen: 'computer' | 'device'): void }) {
  const { screens, refresh } = useComputerUse(chat.computerId, chat.taskId)
  return screens.map((session) => {
    const kind = isTestDevice(session.runtime.id) ? 'device' : 'computer'
    return (
      <ScreenNotice
        key={kind}
        chat={chat}
        session={session}
        refresh={refresh}
        onOpen={onOpen ? () => onOpen(kind) : undefined}
      />
    )
  })
}

function ScreenNotice({
  chat,
  session,
  refresh,
  onOpen,
}: {
  chat: Chat
  session: ComputerSessionSummary
  refresh(): Promise<void> | undefined
  onOpen?(): void
}) {
  const say = useSay()
  const { c } = useTheme()
  const [busy, setBusy] = useState(false)
  const latest = useLatestStore()
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  // Unreachable, the host cannot say its agent still works there, so only the screen is named.
  const active = online && session.controller.kind === 'agent' && !session.paused
  const words = screenWords(session.runtime.id)
  const device = isTestDevice(session.runtime.id)
  // Named as the desktop's chip names it; the screen's own name is in its spoken label and the screen it opens.
  const label = say(words.name)
  return (
    <ActivityPill
      icon={device ? Smartphone : Monitor}
      label={label}
      accessibilityLabel={`${say(words.open)}, ${session.target.name}`}
      state={active ? 'live' : undefined}
      tone={!online ? 'off' : 'quiet'}
      emphasis={active}
      onPress={onOpen}
      trailing={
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
              .catch((error) =>
                Alert.alert(say(words.stopFailed), error instanceof Error ? error.message : String(error)),
              )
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
      }
    />
  )
}
