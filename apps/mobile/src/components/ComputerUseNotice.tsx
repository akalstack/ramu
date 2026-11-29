import { useSay } from '../i18n'
import { useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { Monitor, Smartphone, Square } from 'lucide-react-native'
import type { ComputerSessionSummary } from '@ramu/shared/api'
import { isTestDevice, screenWords } from '@ramu/shared/computerStatus'
import { useComputerUse } from '../runtime/computerUse'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, radius, space, useTheme } from '../theme'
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
  const store = useStore()
  const { c } = useTheme()
  const [busy, setBusy] = useState(false)
  const online = store.isOnline(chat.computerId)
  // Unreachable, the host cannot say its agent still works there, so only the screen is named.
  const active = online && session.controller.kind === 'agent' && !session.paused
  const words = screenWords(session.runtime.id)
  const device = isTestDevice(session.runtime.id)
  // A test device is named by its model alone; its icon says the rest, and the name keeps its room.
  const label = device
    ? active
      ? say('Using {0}', { 0: session.target.name })
      : session.target.name
    : `${active ? say('Using computer') : say('Computer')} · ${session.target.name}`
  return (
    <ActivityPill
      icon={device ? Smartphone : Monitor}
      label={label}
      accessibilityLabel={`${say(words.open)}, ${session.target.name}`}
      tone={!online ? 'off' : active ? 'attention' : 'quiet'}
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
            void store
              .invoke(chat.computerId, 'computer.revoke', session.screen ?? chat.taskId)
              .then(() => refresh())
              .catch((error) =>
                Alert.alert(say(words.stopFailed), error instanceof Error ? error.message : String(error)),
              )
              .finally(() => setBusy(false))
          }}
          hitSlop={8}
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
