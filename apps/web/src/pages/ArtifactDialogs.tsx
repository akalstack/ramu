import { useState } from 'react'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { deleteArtifactFacts } from '@ramu/shared/artifactMenu'
import { EmojiPicker } from '@/components/emoji-picker'
import { Input } from '../components/desktop-input'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { notifyError } from '../chat/Notifications'
import { artifactError } from './artifactMenuEntries'

/** Asks before deleting, naming what goes with the artifact. `onDeleted` runs only once the host said it is gone. */
export function DeleteArtifactDialog({
  page,
  onClose,
  onDeleted,
}: {
  page: ArtifactInfo
  onClose(): void
  onDeleted(): void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Dialog
      title={t('Delete {title}?', { title: page.title })}
      confirmLabel={t('Delete artifact')}
      danger
      busy={busy}
      error={error}
      onCancel={onClose}
      onConfirm={() => {
        setBusy(true)
        setError(null)
        void invoke('artifacts.delete', page.id)
          .then(onDeleted)
          .catch((e) => setError(artifactError(e)))
          .finally(() => setBusy(false))
      }}
    >
      <p>
        {deleteArtifactFacts(page)
          .map((fact) => t(fact))
          .join(' ')}
      </p>
    </Dialog>
  )
}

export function RenameArtifactDialog({ page, onClose }: { page: ArtifactInfo; onClose(): void }) {
  useLanguage()
  const { invoke } = useHost()
  const [title, setTitle] = useState(page.title)
  const [icon, setIcon] = useState(page.icon)
  return (
    <Dialog
      title={t('Rename artifact')}
      confirmLabel={t('Save')}
      confirmDisabled={!title.trim()}
      onCancel={onClose}
      onConfirm={() =>
        void invoke('artifacts.update', page.id, { title, icon })
          .then(onClose)
          .catch((e) => notifyError(artifactError(e)))
      }
    >
      <div className="flex items-center gap-2">
        <EmojiPicker value={icon || null} fallback={null} label={t('Icon')} max={16} onChange={setIcon} />
        <Input
          aria-label={t('Title')}
          value={title}
          maxLength={160}
          autoFocus
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
    </Dialog>
  )
}
