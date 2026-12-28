import { useState } from 'react'
import { GROUP_NAME_MAX } from '@ramu/shared/chat/projectGroups'
import { Input } from '@/components/desktop-input'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'

/** Asks for a group's name: a new group's, or a new one for the group called `name`. */
export function GroupNameDialog({
  name,
  onSave,
  onClose,
}: {
  name?: string
  onSave: (name: string) => void
  onClose: () => void
}) {
  useLanguage()
  const [text, setText] = useState(name ?? '')
  const save = () => {
    if (!text.trim()) return
    onClose()
    onSave(text)
  }
  return (
    <Dialog
      title={name === undefined ? t('New group') : t('Rename group')}
      confirmLabel={name === undefined ? t('Create') : t('Save')}
      confirmDisabled={!text.trim()}
      onConfirm={save}
      onCancel={onClose}
    >
      <Input
        autoFocus
        aria-label={t('Group name')}
        placeholder={t('Group name')}
        value={text}
        maxLength={GROUP_NAME_MAX}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            save()
          }
        }}
      />
    </Dialog>
  )
}
