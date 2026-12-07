import { useState } from 'react'
import { View } from 'react-native'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { space } from '../theme'
import { useOpenThread } from './paneContext'
import { Button } from './ui'

/**
 * A live app that stopped answering, as on the desktop: **Open** for the thread Ramu started about it, and **Fix it**,
 * which asks that thread to fix the app. The item goes once the address answers again.
 */
export function IncidentActions({ host, notice, acted }: { host: string; notice: NeedsYouNotice; acted: () => void }) {
  const say = useSay()
  const store = useStore()
  const openThread = useOpenThread()
  const [busy, setBusy] = useState(false)
  const pc = store.computers.find((computer) => computer.id === host)
  const projectId = notice.projectId
  const writable = !!projectId && pc?.access !== 'viewer' && store.isOnline(host)
  const fix = () => {
    if (!projectId) return
    setBusy(true)
    acted()
    void store
      .invoke(host, 'deploy.fixIncident', projectId)
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
      {projectId ? <Button title={say('Fix it')} disabled={!writable || busy} onPress={fix} /> : null}
      <Button
        kind="secondary"
        title={say('Open')}
        onPress={() => {
          acted()
          openThread(store.resolveChat(host, notice.taskId))
        }}
      />
    </View>
  )
}
