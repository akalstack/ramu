import { useQuery } from '@tanstack/react-query'
import { batchFileLinkChecks, type FileLinkCheck } from '@ramu/shared/workspace/fileLinkChecks'
import { ipcQueryKeyOn } from '../dataQueries'
import { invokeUncachedOn } from '../ipc'
import { useHost } from './HostProvider'

const batches = new Map<string, ReturnType<typeof batchFileLinkChecks>>()

/** Every path drawn in one pass on one thread goes to its host in one call. */
function checkerFor(host: string, taskId: string) {
  const key = `${host}\0${taskId}`
  let check = batches.get(key)
  if (!check) {
    check = batchFileLinkChecks((hrefs) =>
      invokeUncachedOn(host, 'files.resolveLinks', taskId, hrefs, { folders: true }),
    )
    batches.set(key, check)
  }
  return check
}

/**
 * Whether a path in a reply opens anything in its thread, kept for the session under the host's `files` reads, so a
 * file change on the host marks it stale and it is checked again when next drawn. The reply draws at once; the answer
 * only turns plain code into a link.
 */
export function useFileLinkCheck(taskId: string | undefined, href: string | undefined): FileLinkCheck {
  const { id: host } = useHost()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host, 'files.resolveLinks', taskId, href),
    queryFn: () => checkerFor(host, taskId!)(href!),
    enabled: !!taskId && !!href,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
  })
  return query.data ?? 'pending'
}
