import { useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import type { HeldThread } from '@ramu/shared/threadCleanup'
import { Button } from '@/components/desktop-button'
import { GitBranch } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { invokeOn } from '../ipc'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { NeedsYouList, NeedsYouMark, NeedsYouRow } from './NeedsYouParts'
import { heldDetail } from '../ramu/briefText'

/**
 * Threads past their cleanup time that cleanup left alone because their work is not committed and pushed, from every
 * connected host, each once with **Keep**, **Push** and **Discard**. Absent while there are none.
 */
export function HeldThreads() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const hosts = computers.filter((computer) => computer.status === 'connected').map((computer) => computer.id)
  const queries = useQueryClient()
  const { select } = useHostSelection()
  const viewOnly = useViewOnly()
  const lists = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'threads.held'),
      queryFn: () => queryInvokerFor(host)('threads.held'),
      refetchInterval: 60_000,
    })),
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState<{ host: string; held: HeldThread } | null>(null)
  const held = hosts.flatMap((host, index) => (lists[index]?.data ?? []).map((entry) => ({ host, held: entry })))
  if (!held.length) return null
  const act = (
    host: string,
    entry: HeldThread,
    method: 'threads.keep' | 'threads.pushHeld' | 'threads.discardHeld',
  ) => {
    setBusy(`${host}:${entry.taskId}`)
    return invokeOn(host, method, entry.taskId)
      .then(() => queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'threads.held') }))
      .catch((error) => notifyError(errorText(error), t('Cleanup')))
      .finally(() => setBusy(null))
  }
  const hostName = (host: string) =>
    computers.length > 1 ? computers.find((computer) => computer.id === host)?.name : undefined
  return (
    <section className="flex flex-col gap-2" aria-label={t('Held from cleanup')}>
      <h2 className="m-0 text-caption font-medium text-muted-foreground">{t('Held from cleanup')}</h2>
      <NeedsYouList>
        {held.map(({ host, held: entry }) => {
          const disabled = busy !== null || viewOnly
          return (
            <NeedsYouRow
              key={`${host}:${entry.taskId}`}
              mark={
                <NeedsYouMark tone="warn">
                  <GitBranch />
                </NeedsYouMark>
              }
              title={entry.title}
              meta={[heldDetail(entry), hostName(host)].filter(Boolean).join(' · ')}
              at={entry.at}
              onOpen={() => select(host, { kind: 'task', taskId: entry.taskId, section: 'needs-you' })}
              actions={
                <>
                  <Button
                    size="xs"
                    disabled={disabled}
                    title={t('Cleanup never touches this thread again')}
                    onClick={() => void act(host, entry, 'threads.keep')}
                  >
                    {t('Keep')}
                  </Button>
                  {entry.reason === 'unpushed' && (
                    <Button
                      variant="secondary"
                      size="xs"
                      disabled={disabled}
                      onClick={() => void act(host, entry, 'threads.pushHeld')}
                    >
                      {t('Push')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={disabled}
                    onClick={() => setDiscarding({ host, held: entry })}
                  >
                    {t('Discard')}
                  </Button>
                </>
              }
            />
          )
        })}
      </NeedsYouList>
      {discarding && (
        <Dialog
          title={t('Discard this thread and its changes?')}
          confirmLabel={t('Discard')}
          danger
          busy={busy !== null}
          onCancel={() => setDiscarding(null)}
          onConfirm={() =>
            void act(discarding.host, discarding.held, 'threads.discardHeld').then(() => setDiscarding(null))
          }
        >
          <p>{t('Deletes the thread, its worktree and the changes in it. This can’t be undone.')}</p>
        </Dialog>
      )}
    </section>
  )
}
