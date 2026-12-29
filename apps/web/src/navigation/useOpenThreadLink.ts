import { useContext } from 'react'
import { deletedThread, findThreadHost } from '@ramu/shared/threadHosts'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { deletedThreadText, findThread } from './findThread'
import { OtherHostThreads } from './otherHostThreads'

/**
 * Opens the thread a link in a message names. It is read from this host, then from the other paired hosts, since an
 * agent may name a thread it started on a linked one. `here` opens a thread of this host; one of another host opens
 * there as a whole.
 */
export function useOpenThreadLink(): (taskId: string, here: () => void) => void {
  const ws = useWorkspace()
  const { invoke, id } = useHost()
  const elsewhere = useContext(OtherHostThreads)
  return (taskId, here) => {
    const others = elsewhere?.(id)
    let failure: unknown
    void findThreadHost(
      [{ id, reachable: true }, ...(others?.hosts ?? [])],
      async (host) => {
        if (host !== id) return others!.has(host, taskId)
        return findThread(ws, invoke, taskId).catch((error: unknown) => {
          failure = error
          throw error
        })
      },
      async () => !!(await deletedThread(invoke, taskId)),
    ).then((found) => {
      if (typeof found === 'object') {
        if (found.host === id) here()
        else others!.open(found.host, taskId)
      } else if (found === 'deleted') notifyError(deletedThreadText(), t('Open thread'))
      else
        notifyError(failure ? errorText(failure) : t('No host that can be reached has this thread.'), t('Open thread'))
    })
  }
}
