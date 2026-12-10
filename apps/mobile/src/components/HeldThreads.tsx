import { useState } from 'react'
import { Alert, View } from 'react-native'
import type { HeldThread } from '@ramu/shared/threadCleanup'
import { useSay } from '../i18n'
import { useHeldThreads } from '../runtime/needsYouWaiting'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { space } from '../theme'
import { Button } from './ui'

type Method = 'threads.keep' | 'threads.pushHeld' | 'threads.discardHeld'

/**
 * The steps for a thread cleanup left alone because its work is not committed and pushed, as on the desktop: **Keep**,
 * **Push** (when only the push is missing) and **Discard**, which asks first. `acted` runs once a step starts.
 */
export function HeldActions({ host, held, acted }: { host: string; held: HeldThread; acted: () => void }) {
  const say = useSay()
  const store = useStore()
  const { reload } = useHeldThreads()
  const [busy, setBusy] = useState(false)
  const pc = store.computers.find((computer) => computer.id === host)
  if (pc?.access === 'viewer') return null
  const disabled = busy || !store.isOnline(host)
  const act = (method: Method) => {
    setBusy(true)
    acted()
    void store
      .invoke(host, method, held.taskId)
      .then(reload)
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  const discard = () =>
    Alert.alert(
      say('Discard this thread and its changes?'),
      say('Deletes the thread, its worktree and the changes in it. This can’t be undone.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Discard'), style: 'destructive', onPress: () => act('threads.discardHeld') },
      ],
    )
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
      <Button
        title={say('Keep')}
        accessibilityLabel={`${say('Keep')}. ${say('Cleanup never touches this thread again')}`}
        disabled={disabled}
        onPress={() => act('threads.keep')}
      />
      {held.reason === 'unpushed' ? (
        <Button kind="secondary" title={say('Push')} disabled={disabled} onPress={() => act('threads.pushHeld')} />
      ) : null}
      <Button kind="destructive" title={say('Discard')} disabled={disabled} onPress={discard} />
    </View>
  )
}
