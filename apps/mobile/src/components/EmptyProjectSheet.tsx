import { useState } from 'react'
import { Alert } from 'react-native'
import { PROJECT_NAME } from '@ramu/shared/stacks'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { ProjectParentRow, useProjectParent } from './ProjectParentRow'
import { Button, Sheet, SheetScrollView, T, TextField } from './ui'

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Makes a folder with its own Git repository on the host and adds it as a project; nothing starts in it. */
export function EmptyProjectSheet({
  open,
  onClose,
  computerId,
}: {
  open: boolean
  onClose: () => void
  computerId: string
}) {
  const say = useSay()
  const store = useStore()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const location = useProjectParent(computerId, open)
  const folder = name.trim()
  const create = async () => {
    const project = { name: folder, ...(location.chosen ? { parent: location.chosen } : {}) }
    setBusy(true)
    try {
      await store.invoke(computerId, 'projects.create', project)
      await store.refresh(computerId).catch(() => {})
      setName('')
      onClose()
    } catch (failure) {
      Alert.alert(say('That didn’t work'), errorText(failure))
    }
    setBusy(false)
  }
  return (
    <Sheet
      open={open && !location.picking}
      onClose={() => !busy && !location.picking && onClose()}
      title={say('Empty repository')}
    >
      <SheetScrollView contentContainerStyle={{ padding: space.l, gap: space.m }}>
        <T size={font.caption} tone="text2">
          {say('Repository name')}
        </T>
        <TextField value={name} onChangeText={setName} maxLength={100} autoCapitalize="none" autoCorrect={false} />
        <ProjectParentRow location={location} disabled={busy} />
        <T size={font.caption} tone="text2">
          {say('A new folder with its own Git repository. Start a thread in it when you want something built.')}
        </T>
        <Button
          title={say('Create repository')}
          disabled={busy || !PROJECT_NAME.test(folder)}
          onPress={() => void create()}
        />
      </SheetScrollView>
    </Sheet>
  )
}
