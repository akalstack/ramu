import { useState } from 'react'
import type { RamuBridge } from '@ramu/shared/api'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import type { Repository } from '@ramu/shared/types'
import { repositoryRemovalReview, type RepositoryUse } from '@ramu/shared/workspace/repositoryRemoval'
import { RowButton } from '@/components/row-button'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog } from '../Menu'
import { useHost } from './HostProvider'
import { animateThreadListChange } from './threadListMotion'
import { useWorkspace } from './workspace'

/** What still has a copy of the repository; a host too old to say refuses the removal itself when something does. */
export const readRepositoryUses = (invoke: RamuBridge['invoke'], repoId: string): Promise<RepositoryUse[]> =>
  invoke('repos.removalReview', repoId).catch((error: unknown) => {
    if (isUnknownMethodError(error)) return []
    throw error
  })

/**
 * Names the threads that have their own copy of a repository before it is disconnected, and removes exactly the copies
 * shown. While one is working or holds unsaved work, its row says what to do and opens it, and the action looks again.
 */
export function DisconnectRepositoryDialog({
  repo,
  uses: initial,
  openThread,
  onClose,
}: {
  repo: Repository
  uses: RepositoryUse[]
  openThread: (taskId: string) => void
  onClose: () => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const [uses, setUses] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const review = repositoryRemovalReview(uses, t)
  const readAgain = async () => setUses(await readRepositoryUses(host.invoke, repo.id))
  const disconnect = () =>
    animateThreadListChange(async () => {
      await host.invoke('repos.remove', repo.id, { detach: uses.map((use) => use.id) })
      await ws.refresh()
      onClose()
    })
  return (
    <Dialog
      title={t('Disconnect “{0}” from this repository?', { 0: repo.name })}
      confirmLabel={review.held ? t('Check again') : t('Disconnect')}
      confirmDisabled={viewOnly || host.status !== 'connected'}
      danger={!review.held}
      busy={busy}
      error={error}
      onCancel={onClose}
      onConfirm={() =>
        void (async () => {
          if (!canWrite()) return
          setBusy(true)
          setError(null)
          try {
            await (review.held ? readAgain() : disconnect())
          } catch (e) {
            setError(t(errorText(e)))
            // What changed shows in the rows; disconnecting always needs another click.
            await readAgain().catch(() => {})
          } finally {
            setBusy(false)
          }
        })()
      }
    >
      {review.rows.length > 0 && <p>{review.intro}</p>}
      <ul className="m-[0_0_8px] max-h-60 list-none overflow-y-auto p-0">
        {review.rows.map((row) => {
          const { threadId } = row
          const text = (
            <>
              <span className="w-full truncate text-foreground">{row.title}</span>
              <span className={row.use.hold ? 'text-caption text-need' : 'text-caption'}>{row.reason}</span>
            </>
          )
          return (
            <li key={row.key}>
              {threadId ? (
                <RowButton stacked disabled={busy} title={t('Open thread')} onClick={() => openThread(threadId)}>
                  {text}
                </RowButton>
              ) : (
                <div className="flex flex-col gap-0.5 p-2">{text}</div>
              )}
            </li>
          )
        })}
      </ul>
      <p>{review.outcome}</p>
      {busy && <p role="status">{review.held ? t('Checking…') : t('Removing…')}</p>}
    </Dialog>
  )
}
