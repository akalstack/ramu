import { QueryClient, focusManager, hashKey, type QueryOptions } from '@tanstack/react-query'
import type { RamuMethods } from '@ramu/shared/api'
import { ownHostId } from './hosts'

/** The query whose own function is being called right now. */
let running: string | null = null
const noteRunning: NonNullable<QueryOptions['behavior']> = {
  onFetch(context, query) {
    const fetch = context.fetchFn
    context.fetchFn = () => {
      const outer = running
      running = query.queryHash
      try {
        return fetch()
      } finally {
        running = outer
      }
    }
  },
}
/**
 * Whether this read is asked for by the function of the query that holds it. Such a read has to make the call itself:
 * joining the query would wait for a result that only the call can give, without end.
 */
export const readsItself = (queryKey: readonly unknown[]) => running !== null && running === hashKey(queryKey)

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      behavior: noteRunning,
      structuralSharing: false,
      networkMode: 'always',
      refetchOnReconnect: false,
      staleTime: 0,
      gcTime: 5 * 60_000,
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
})
// A desktop window comes to the front without its page becoming visible again (it never stopped being visible), so the
// queries that refetch on focus also listen for the window itself.
focusManager.setEventListener((handleFocus) => {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  const visible = () => handleFocus()
  window.addEventListener('focus', visible)
  globalThis.document?.addEventListener('visibilitychange', visible)
  return () => {
    window.removeEventListener('focus', visible)
    globalThis.document?.removeEventListener('visibilitychange', visible)
  }
})
/**
 * Every cached read is keyed by the host it came from: `['ipc', hostId, method, ...args]`, so one cache can hold many
 * hosts. A call that names no host means this window's own host, whose id is known before the host list loads.
 */
export const ipcQueryKeyOn = (host: string, method: string, ...args: unknown[]) =>
  ['ipc', host, method, ...args] as const
export const ipcQueryKey = (method: string, ...args: unknown[]) => ipcQueryKeyOn(ownHostId(), method, ...args)
// Reads always refresh when requested; cached data remains available immediately
// to loader UIs. Commands, shell writes and dialogs never enter the query cache.
export { isDataQuery } from '@ramu/shared/readMethods'
export function cachedData<M extends keyof RamuMethods>(method: M, ...args: Parameters<RamuMethods[M]>) {
  return queryClient.getQueryData<Awaited<ReturnType<RamuMethods[M]>>>(ipcQueryKey(method, ...args))
}
export function cachedDataOn<M extends keyof RamuMethods>(
  host: string,
  method: M,
  ...args: Parameters<RamuMethods[M]>
) {
  return queryClient.getQueryData<Awaited<ReturnType<RamuMethods[M]>>>(ipcQueryKeyOn(host, method, ...args))
}
/** Marks one host's cached reads in these domains stale (all of that host's reads when none are given). */
export function invalidateDataOn(host: string, ...domains: string[]) {
  return queryClient.invalidateQueries({
    queryKey: ['ipc', host],
    predicate: (query) =>
      !domains.length || domains.some((domain) => String(query.queryKey[2]).startsWith(`${domain}.`)),
    refetchType: 'none',
  })
}
const LOCAL_ONLY_QUERIES = new Set(['hosts-footer'])

/**
 * Whether a cached query belongs to `host`. Every host-scoped query puts its host id at `queryKey[1]` (`['ipc', host, …]`,
 * `['rules', host]`, `['host-overview', host]`, …); an empty string there stands for this window's own host, and
 * local-only queries (`hosts-footer`) belong only to this window's own host. App-process reads (`['resources', 'app']`)
 * belong to no remote host.
 */
export function queryBelongsToHost(queryKey: readonly unknown[], host: string): boolean {
  const [kind, second] = queryKey
  if (kind === 'ipc') return second === host
  if (kind === 'resources' && second === 'app') return false
  if (typeof kind === 'string' && LOCAL_ONLY_QUERIES.has(kind)) return host === ownHostId()
  if (typeof second === 'string') return second === '' ? host === ownHostId() : second === host
  return host === ownHostId()
}
/**
 * A host is back after a gap in which its events were lost: everything read from that host is stale, and what is on
 * screen for it is read again now, leaving every other host's active queries alone.
 */
export function recoverDataOn(host: string) {
  return queryClient.invalidateQueries({
    // A pull request's diff under review changes only when the person loads the newer one.
    predicate: (query) =>
      queryBelongsToHost(query.queryKey, host) && !(query.queryKey[2] === 'forge.pullRequestFiles' && query.state.data),
    refetchType: 'active',
  })
}
/** Drops every cached read for a forgotten host without touching any remaining host. */
export function removeHostData(host: string) {
  queryClient.removeQueries({ predicate: (query) => queryBelongsToHost(query.queryKey, host) })
}
/** After a gap the host replayed: nothing is stale, but a read that failed during the gap is tried again. */
export function retryFailedOn(host: string) {
  return queryClient.refetchQueries({
    queryKey: ['ipc', host],
    type: 'active',
    predicate: (query) => query.state.status === 'error',
  })
}
/** Same, for this window's own host. */
export const invalidateData = (...domains: string[]) => invalidateDataOn(ownHostId(), ...domains)
