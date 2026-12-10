import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bot, ChevronDown, FolderGit2, FolderOpen } from '@/icons'
import { OUTSIDE_REVIEW_NOTE } from '@ramu/shared/pullRequestReadiness'
import { cloneFolderName, cloneProgressText, folderName, freeFolderName } from '@ramu/shared/workspace/hostFolders'
import { Button } from '@/components/desktop-button'
import { LOCAL_HOST } from '../hosts'
import { invoke } from '../ipc'
import { Dialog, Menu } from '../Menu'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { cloneUrlOf } from '../workspace/AddProjectDialog'
import { pickHostFolder } from '../workspace/addProject'
import { useClone } from '../workspace/useClone'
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
  cloneUrl,
  onConnected,
  onReview,
}: {
  repository: string
  /** The Git host the pull request is on, such as `github.com`. */
  origin: string
  /** Where a new clone comes from when the host's search does not find the repository. */
  cloneUrl?: string
  onConnected: (place: { projectId: string; repoId: string }) => void
  /** Starts an agent's review there; absent where there is none to start, such as on the person's own. */
  onReview?: (place: { projectId: string; repoId: string }) => Promise<void>
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspaceActions()
  const [busy, setBusy] = useState(false)
  // Asked before anything is cloned or added: the folder a new clone goes in, or none for a clone already here.
  const [asking, setAsking] = useState<{ parent: string; name: string } | 'existing' | null>(null)
  const clone = useClone(host.id)
  // A host that cannot look answers with an error: choosing by hand would fail there too, so nothing shows.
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
  const askReview = async () => {
    if (first) return setAsking('existing')
    setBusy(true)
    try {
      const parent = await host.invoke('projects.defaultParent')
      // A folder not made yet has nothing in it to clash with.
      const taken = await host.invoke('folders.list', parent).then(
        (listing) => listing.folders.map((folder) => folder.name),
        () => [],
      )
      setAsking({ parent, name: freeFolderName(cloneFolderName(repository), taken) })
    } catch (error) {
      notifyError(errorText(error), t('Review with agent'))
    } finally {
      setBusy(false)
    }
  }
  const review = async () => {
    const target = asking
    setAsking(null)
    if (!target || !onReview) return
    setBusy(true)
    try {
      const path =
        target === 'existing'
          ? first!.path
          : await clone.run(target.parent, target.name, await cloneUrlOf(host.id, repository, cloneUrl))
      const connected = await host.invoke('folders.connectCheckout', path, repository, origin)
      const place = { projectId: connected.project.id, repoId: connected.repository.id }
      await ws.refresh()
      // Connected either way, so a review that did not start can be tried again from its project.
      await onReview(place).finally(() => onConnected(place))
    } catch (error) {
      notifyError(errorText(error), t('Review with agent'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {onReview && (
        <Button size="sm" disabled={busy} onClick={() => void askReview()}>
          <Bot size={13} />
          {clone.running
            ? cloneProgressText(clone.progress, (text) => t(text))
            : busy
              ? t('Starting…')
              : t('Review with agent')}
        </Button>
      )}
      {clone.canCancel && (
        <Button size="sm" variant="ghost" onClick={clone.cancel}>
          {t('Cancel clone')}
        </Button>
      )}
      {asking && (
        <Dialog
          title={t('Review {0} with an agent?', { '0': repository })}
          confirmLabel={asking === 'existing' ? t('Add and review') : t('Clone and review')}
          onConfirm={() => void review()}
          onCancel={() => setAsking(null)}
        >
          <p className="m-0 [overflow-wrap:anywhere]">
            {asking === 'existing'
              ? first?.project
                ? t('Uses the clone in {0}, in project {1}.', { '0': first.path, '1': first.project })
                : t('Adds the clone in {0} as a project.', { '0': first?.path ?? '' })
              : t('Clones it into {0}, in a folder named {1}, and adds it as a project.', {
                  '0': asking.parent,
                  '1': asking.name,
                })}
          </p>
          <p className="text-muted-foreground">{t(OUTSIDE_REVIEW_NOTE)}</p>
        </Dialog>
      )}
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
        className="ghost h-7 gap-1 px-2 text-[length:var(--font-control)] text-muted-foreground"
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
