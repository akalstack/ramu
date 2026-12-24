import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { PullRequestCreation } from '@ramu/shared/types'
import { notify, type AppToastData } from '@/components/app-toaster'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { queryInvokerFor } from './hostQuery'

const NONE: PullRequestCreation[] = []

/** The shown host's pull requests being created, failed, or opened lately. None from a host too old to keep them. */
export function usePullRequestCreations(): PullRequestCreation[] {
  const host = useHost()
  const { on } = useHostRuntime()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequestCreations'),
    queryFn: () => queryInvokerFor(host.id)('forge.pullRequestCreations'),
    // A push that said it moved can be lost with a connection, so one under way is also read on its own.
    refetchInterval: (current) => (current.state.data?.some((entry) => entry.state === 'running') ? 5000 : false),
    retry: false,
  })
  const { refetch } = query
  useEffect(() => on('pullRequestCreations:changed', () => void refetch()), [on, refetch])
  return query.data ?? NONE
}

/** How long the window that asked listens for what came of it; the thread shows it for longer. */
const FOLLOW_MS = 10 * 60_000

/**
 * Tells the window that asked when it failed, wherever the person is by then. Success says nothing: the thread shows
 * the pull request. What the service refused once it was open is said, to be set again from its page.
 */
export function followCreation(
  id: string,
  hostId: string,
  on: ReturnType<typeof useHostRuntime>['on'],
  reopen: () => void,
): void {
  let shown = false
  const stop = () => {
    clearTimeout(timer)
    off()
  }
  const check = async () => {
    const found = (await queryInvokerFor(hostId)('forge.pullRequestCreations')).find((entry) => entry.id === id)
    if (!found || found.state === 'running') return
    if (found.state === 'failed') {
      stop()
      notify.add<AppToastData>({
        id: `pull-request:${id}`,
        title: errorText(found.error),
        description: t('Pull request not created'),
        type: 'error',
        timeout: 0,
        actionProps: { children: t('Try again'), onClick: reopen },
      })
      return
    }
    // Source Control reads the branch's pull request again.
    if (!shown) window.dispatchEvent(new Event('ramu:git-updated'))
    shown = true
    if (!found.setupError) return
    stop()
    notifyError(t('The pull request is open, but: {0}', { '0': found.setupError }))
  }
  const read = () => void check().catch(() => {})
  const off = on('pullRequestCreations:changed', read)
  const timer = setTimeout(stop, FOLLOW_MS)
  read()
}
