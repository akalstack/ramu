import { ActionError } from './Screen'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { space } from '../theme'
import { useT } from '../i18n'
import { Button, Sheet, T, TextField } from './ui'

export function WorkspaceNameSheet({
  workspace,
  online,
  onSave,
  onClose,
}: {
  workspace: { id: string; name: string }
  online: boolean
  onSave: (name: string, before: string) => Promise<void>
  onClose: () => void
}) {
  const t = useT()
  const before = useRef(workspace.name).current
  const [name, setName] = useState(before)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const save = async () => {
    if (!online || !name.trim() || name.trim().length > 200 || pending.current) return
    if (name.trim() === before) return onClose()
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await onSave(name.trim(), before)
      if (live.current) onClose()
    } catch (reason) {
      if (live.current) {
        const message = reason instanceof Error ? reason.message : String(reason)
        setError(/Workspace name changed elsewhere/.test(message) ? t.workspaceRenameConflict : message)
      }
    } finally {
      pending.current = false
      if (live.current) setBusy(false)
    }
  }
  const close = () => {
    if (!pending.current) onClose()
  }
  return (
    <Sheet
      open
      onClose={close}
      title={t.renameWorkspace}
      footer={
        <>
          {error ? <ActionError>{error}</ActionError> : null}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.m }}>
            <Button title={t.cancel} kind="ghost" disabled={busy} onPress={close} />
            <Button
              title={t.save}
              disabled={!online || busy || !name.trim() || name.trim().length > 200}
              onPress={() => void save()}
            />
          </View>
        </>
      }
    >
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        <T tone="text2">{t.workspaceNameHint}</T>
        <TextField
          value={name}
          onChangeText={setName}
          maxLength={200}
          disabled={!online || busy}
          autoFocus
          selectTextOnFocus
          accessibilityLabel={t.workspaceName}
          placeholder={t.workspaceName}
          returnKeyType="done"
          onSubmitEditing={() => void save()}
        />
        {!online ? <T tone="text2">{t.workspaceRenameOffline}</T> : null}
      </View>
    </Sheet>
  )
}
