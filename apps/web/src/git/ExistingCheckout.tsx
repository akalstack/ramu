import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, FolderGit2, FolderOpen } from 'lucide-react'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { Button } from '@/components/desktop-button'
import { LOCAL_HOST } from '../hosts'
import { invoke } from '../ipc'
import { Menu } from '../Menu'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { pickHostFolder } from '../workspace/addProject'
import { useHost } from '../workspace/HostProvider'
import { useWorkspaceActions } from '../workspace/workspace'

/**
 * For a pull request in no project whose repository is already cloned on the host: connects that clone, so it is not
 * cloned again. Clones the host finds are one click; one kept elsewhere is chosen by hand, and the host checks that it
 * is this repository.
 */
export function ExistingCheckout({
  repository,
  origin,
  onConnected,
}: {
  repository: string
  /** The Git host the pull request is on, such as `github.com`. */
  origin: string
  onConnected: (place: { projectId: string; repoId: string }) => void
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspaceActions()
  const [busy, setBusy] = useState(false)
  // A host from before this feature answers with an error: choosing by hand would fail there too, so nothing shows.
  const found = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'folders.findCheckouts', repository, origin),
    queryFn: () => host.invoke('folders.findCheckouts', repository, origin),
    retry: false,
  })
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true)
    try {
      const path = await work()
      if (!path) return
      const connected = await host.invoke('folders.connectCheckout', path, repository, origin)
      await ws.refresh()
      onConnected({ projectId: connected.project.id, repoId: connected.repository.id })
    } catch (error) {
      notifyError(errorText(error), t('Use an existing clone'))
    } finally {
      setBusy(false)
    }
  }
  if (!found.data) return null
  const [first, ...others] = found.data
  return (
    <>
      {first && (
        <Button
          size="sm"
          disabled={busy}
          title={first.project ? t('{0} · in project {1}', { '0': first.path, '1': first.project }) : first.path}
          onClick={() => void run(async () => first.path)}
        >
          <FolderGit2 size={13} />
          {t('Use existing clone in {0}', { '0': folderName(first.path) })}
        </Button>
      )}
      <Menu
        label={t('Use an existing clone')}
        disabled={busy}
        className="ghost h-7 gap-1 px-2 text-control text-muted-foreground"
        icon={
          <>
            <span>{first ? t('Another clone') : t('Already cloned?')}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </>
        }
        items={[
          ...others.map((checkout) => ({
            key: checkout.path,
            label: checkout.path,
            onSelect: () => void run(async () => checkout.path),
          })),
          {
            key: 'choose',
            label: (
              <>
                <FolderOpen size={14} /> {t('Choose its folder…')}
              </>
            ),
            // A native dialog opens on this computer, so another host's folders are browsed in the app.
            onSelect: () =>
              void run(() => (host.id === LOCAL_HOST ? invoke('repos.pick', 'project') : pickHostFolder(host.id))),
          },
        ]}
      />
    </>
  )
}
