import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { MergeWait } from '@ramu/shared/types'
import { mergeWaitLead, onHold } from '@ramu/shared/mergeWait'
import { Button } from '@/components/desktop-button'
import { t } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { errorText } from '../workspace/TaskPane'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { queryInvokerFor } from './hostQuery'
import { MergeHoldActions, MergeHoldLine } from './MergeHold'
import { MergeWithoutReview, useMergeWithoutReview } from './MergeWithoutReview'

/** The merge the host holds for a pull request until its checks pass. A host from before this has none to hold. */
export function useMergeWait(taskId: string, repoId: string, url: string) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const { on } = useHostRuntime()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.mergeWait', taskId, repoId, url),
    queryFn: () => call('forge.mergeWait', taskId, repoId, url),
    retry: false,
  })
  const { refetch } = query
  useEffect(() => on('workspace:changed', () => void refetch()), [on, refetch])
  const wait = query.data ?? null
  return {
    holds: query.isSuccess,
    wait,
    refresh: () => void refetch(),
    cancel: async () => {
      await host.invoke('forge.cancelMergeWait', taskId, repoId, url)
      await refetch()
    },
    retry: async () => {
      if (!wait) return
      const { method, deleteBranch } = wait
      await host.invoke('forge.pullRequestAction', taskId, repoId, url, { kind: 'auto-merge', method, deleteBranch })
      await refetch()
    },
  }
}

/** Failed checks the host re-runs once their run ends, or why it stopped. A host from before this keeps none. */
export function useChecksRerun(taskId: string, repoId: string, url: string) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const { on } = useHostRuntime()
  const { data, refetch } = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.checksRerun', taskId, repoId, url),
    queryFn: () => call('forge.checksRerun', taskId, repoId, url),
    retry: false,
  })
  useEffect(() => on('workspace:changed', () => void refetch()), [on, refetch])
  return {
    rerun: data ?? null,
    cancel: async () => {
      await host.invoke('forge.cancelChecksRerun', taskId, repoId, url)
      await refetch()
    },
  }
}

export function MergeWaitNotice({
  wait,
  taskId,
  repoId,
  onChanged,
  onCancel,
  onRetry,
}: {
  wait: MergeWait
  taskId: string
  repoId: string
  /** A step was taken about what holds it. */
  onChanged: () => void
  onCancel: () => Promise<void>
  onRetry: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const waiting = wait.state === 'waiting'
  const hold = onHold(wait)
  const missing = waiting ? wait.missingReview : undefined
  const mergeNow = useMergeWithoutReview(taskId, repoId, wait.url)
  if (hold)
    return (
      <div className="flex flex-col gap-2 rounded-(--radius-m) bg-fill p-[15px]" role="status">
        <p className="m-0 font-semibold text-need">{t('Merge on hold')}</p>
        <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">
          <MergeHoldLine hold={hold} />
        </p>
        {error && <p className="m-0 text-caption text-bad [overflow-wrap:anywhere]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <MergeHoldActions
            wait={wait}
            hold={hold}
            taskId={taskId}
            repoId={repoId}
            disabled={busy}
            onCancel={() => void run(onCancel)}
            onChanged={onChanged}
            onError={setError}
          />
        </div>
      </div>
    )
  return (
    <div className="flex flex-col gap-2 rounded-(--radius-m) bg-fill p-[15px]" role="status">
      <p className="m-0 font-semibold">{waiting ? t(mergeWaitLead(wait)) : t('Not merged')}</p>
      <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">
        {t(wait.note.text, wait.note.values)}
        {waiting && !wait.by ? ` ${t('Keep this computer on until then.')}` : ''}
      </p>
      {missing?.refused && (
        <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">{t(missing.refused)}</p>
      )}
      {error && <p className="m-0 text-caption text-bad [overflow-wrap:anywhere]">{t(error)}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => void run(onCancel)}>
          {waiting ? t('Cancel merge') : t('Dismiss')}
        </Button>
        {missing && (
          <MergeWithoutReview
            missing={missing}
            disabled={busy}
            onMerge={() =>
              void run(async () => {
                // Refused, such as for new commits: what the card shows is read again too.
                await mergeNow(missing, wait.method, wait.deleteBranch).finally(onChanged)
              })
            }
          />
        )}
        {!waiting && wait.retry !== false && (
          <Button variant="default" disabled={busy} onClick={() => void run(onRetry)}>
            {t('Try again')}
          </Button>
        )}
      </div>
    </div>
  )
}
