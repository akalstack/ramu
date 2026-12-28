import type { RamuMethods } from '@ramu/shared/api'
import type { IssueList } from '@ramu/shared/issues'
import { keptReadKey, keptReads } from '@ramu/shared/keptReads'
import { queryClient } from '../dataQueries'
import { storeForHost } from '../hostStorage'

/**
 * The pull request reads a page opens on: lists, a branch's pull request, one pull request's description, threads,
 * comments and timeline. Issue lists are kept the same way, so Work's Issues tab and list are there from the start.
 */
const KEPT = [
  'forge.allPullRequests',
  'forge.pullRequest',
  'forge.pullRequests',
  'forge.pullRequestByUrl',
  'forge.drafts',
  'forge.pullRequestDescription',
  'forge.reviewThreads',
  'forge.pullRequestConversation',
  'forge.pullRequestTimeline',
  'issues.list',
  'issues.read',
] as const
type KeptMethod = (typeof KEPT)[number]
const kept = new Set<string>(KEPT)

const stores = new Map<string, ReturnType<typeof keptReads>>()
const keptOn = (host: string) => {
  let store = stores.get(host)
  if (!store) stores.set(host, (store = keptReads(storeForHost(host), 'kept-pull-requests')))
  return store
}

/** A list some of whose repositories or trackers are still being read. */
const arriving = (data: unknown) =>
  Array.isArray(data) ? data.some((entry: { reading?: unknown }) => !!entry?.reading) : !!(data as IssueList)?.reading

// Each read the host answers is kept, per host, so the page opens on it next time, after a restart too.
queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== 'updated' || event.action.type !== 'success') return
  const [kind, host, method, ...args] = event.query.queryKey as unknown[]
  if (kind !== 'ipc' || typeof host !== 'string' || typeof method !== 'string' || !kept.has(method)) return
  if (arriving(event.query.state.data)) return
  keptOn(host).write(keptReadKey(method, ...args), event.query.state.data)
})

/** When this device last had the answer to a kept read; null when it never did, or kept it before times were. */
export const keptReadAt = (host: string, method: KeptMethod, ...keyArgs: unknown[]) =>
  keptOn(host).savedAt(keptReadKey(method, ...keyArgs)) ?? null

/**
 * Query options that open a pull request read on what this device last saw for it, marked stale so the host is read
 * again at once. `keyArgs` are the arguments in the read's query key.
 */
export function keptPullRequestRead<M extends KeptMethod>(host: string, method: M, ...keyArgs: unknown[]) {
  return {
    initialData: () => keptOn(host).read<Awaited<ReturnType<RamuMethods[M]>>>(keptReadKey(method, ...keyArgs)),
    initialDataUpdatedAt: 0,
  }
}
