import { useState } from 'react'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { ContextMenu } from '../Menu'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useViewOnly } from '../composer/useViewOnly'
import { notifyError } from '../chat/Notifications'
import { PageSettings } from './PageSettings'
import { DeleteArtifactDialog, RenameArtifactDialog } from './ArtifactDialogs'
import { artifactError, artifactHostActions, artifactMenuEntries } from './artifactMenuEntries'
import { openPage } from './openPage'

/** A list row's menu and the dialogs it opens, below the row's own host. */
export function ArtifactRowMenu({
  page,
  point,
  returnFocus,
  onDeleted,
}: {
  page: ArtifactInfo
  point: { x: number; y: number }
  returnFocus(): void
  onDeleted(): void
}) {
  useLanguage()
  const { invoke, id: host } = useHost()
  const viewOnly = useViewOnly()
  const [open, setOpen] = useState(true)
  const [dialog, setDialog] = useState<'settings' | 'rename' | 'delete' | null>(null)
  const items = artifactMenuEntries(
    { platform: 'desktop', surface: 'list', viewOnly, pinned: !!page.pinned },
    {
      ...artifactHostActions(invoke, host, page),
      open: () => openPage(page.id, host),
      settings: () => setDialog('settings'),
      rename: () => setDialog('rename'),
      duplicate: () =>
        void invoke('artifacts.duplicate', page.id)
          .then((copy) => openPage(copy.id, host))
          .catch((e) => notifyError(artifactError(e), page.title)),
      delete: () => setDialog('delete'),
    },
  )
  const close = () => setDialog(null)
  return (
    <>
      {open && (
        <ContextMenu
          label={t('Artifact actions')}
          items={items}
          point={point}
          onClose={() => setOpen(false)}
          returnFocus={returnFocus}
        />
      )}
      {dialog === 'settings' && <PageSettings page={page} onClose={close} />}
      {dialog === 'rename' && <RenameArtifactDialog page={page} onClose={close} />}
      {dialog === 'delete' && (
        <DeleteArtifactDialog
          page={page}
          onClose={close}
          onDeleted={() => {
            close()
            onDeleted()
          }}
        />
      )}
    </>
  )
}
