import { useState } from 'react'
import { View } from 'react-native'
import { CHANNEL_APP_NAMES, type Routine } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { space } from '../theme'
import { MessageSquare, X } from '../icons'
import { Button, IconButton, Notice } from './ui'

/** Asked once on a routine asked for in a chat app whose results never went back there: send them, or leave them here. */
export function RoutineChatOffer({ computer, routine }: { computer: string; routine: Routine }) {
  const say = useSay()
  const store = useStore()
  const auto = useBackgroundWork()
  const [busy, setBusy] = useState(false)
  const writable = store.isOnline(computer) && store.computers.find((x) => x.id === computer)?.access !== 'viewer'
  if (!routine.chatOffer || !writable) return null
  const app = CHANNEL_APP_NAMES[routine.chatOffer]
  const answer = (accept: boolean) => {
    setBusy(true)
    store
      .invoke(computer, 'routines.answerChatOffer', routine.id, accept)
      .then(() => auto.reload(computer))
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error), { again: true }))
      .finally(() => setBusy(false))
  }
  return (
    <View style={{ paddingHorizontal: space.l }}>
      <Notice
        tone="need"
        icon={MessageSquare}
        actions={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Button
              title={say('Send to {0}', { 0: app })}
              kind="secondary"
              disabled={busy}
              onPress={() => answer(true)}
            />
            <IconButton icon={X} label={say('Dismiss')} disabled={busy} onPress={() => answer(false)} />
          </View>
        }
      >
        {say('Its results stay in Ramu. Send them to {0}?', { 0: app })}
      </Notice>
    </View>
  )
}
