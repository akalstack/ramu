import { useState } from 'react'
import { View } from 'react-native'
import { parseArtifactLink } from '@ramu/shared/artifacts'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { linkedComputer } from '../runtime/artifacts'
import { plainErrorText } from '../runtime/plainError'
import { font, space } from '../theme'
import { Button, Sheet, T, TextField } from './ui'

/**
 * Copies an artifact another paired host shared into `computerId`: its code and capabilities as a new artifact, with
 * none of its records or values, as the desktop's Import does.
 */
export function ArtifactImportSheet({
  computerId,
  onClose,
  onImported,
}: {
  computerId: string
  onClose: () => void
  onImported: (artifactId: string) => void
}) {
  const store = useStore()
  const say = useSay()
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const found = parseArtifactLink(link)
  const token = found?.share
  const run = async () => {
    if (!found || !token || busy) return
    const source = linkedComputer(store.computers, found.computerId)
    if (!source || !store.isOnline(source.id))
      return setError(say('Connect this device to the host that shared it, then try again.'))
    setBusy(true)
    setError('')
    try {
      const shared = await store.invoke(source.id, 'artifacts.openShare', token)
      const page = await store.invoke(computerId, 'artifacts.import', shared.document, {
        title: shared.artifact.title,
        icon: shared.artifact.icon,
      })
      onClose()
      onImported(page.id)
    } catch (failure) {
      setError(plainErrorText(failure instanceof Error ? failure.message : String(failure), say))
    }
    setBusy(false)
  }
  return (
    <Sheet open onClose={onClose} title={say('Import an artifact')}>
      <View style={{ padding: space.l, gap: space.m }}>
        <T size={font.control} tone="text2">
          {say(
            'Paste a share link from another host paired with this device. The artifact’s code comes over; its records and values stay there.',
          )}
        </T>
        <TextField
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={say('Share link')}
          placeholder="ramu://artifact/…"
          value={link}
          onChangeText={setLink}
          onSubmitEditing={() => void run()}
        />
        {error ? <T tone="bad">{error}</T> : null}
        <Button title={say('Import')} disabled={!token || busy} onPress={() => void run()} />
      </View>
    </Sheet>
  )
}
