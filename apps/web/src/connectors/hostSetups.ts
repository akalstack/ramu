import { useCallback, useEffect } from 'react'
import { useQueries, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { HostSetup } from '@ramu/shared/customizeList'
import { errorText } from '../lib/errors'
import { invokeUncachedOn } from '../ipc'
import { onHostChanges } from '../workspace/hostChanges'
import { onHostEvent } from '../workspace/workspace'

const LISTS = [
  'connectors.list',
  'mcpConnectors.status',
  'learning.get',
  'plugins.installed',
  'toolSync.status',
] as const

type Listed = (typeof LISTS)[number]
const key = (hostId: string, method: Listed) => ['ipc', hostId, method]
const connectorsOf = (hostId: string) => ({
  queryKey: key(hostId, 'connectors.list'),
  queryFn: () => invokeUncachedOn(hostId, 'connectors.list'),
})
const serversOf = (hostId: string) => ({
  queryKey: key(hostId, 'mcpConnectors.status'),
  queryFn: () => invokeUncachedOn(hostId, 'mcpConnectors.status'),
})
const skillsOf = (hostId: string) => ({
  queryKey: key(hostId, 'learning.get'),
  queryFn: () => invokeUncachedOn(hostId, 'learning.get'),
})
const pluginsOf = (hostId: string) => ({
  queryKey: key(hostId, 'plugins.installed'),
  queryFn: () => invokeUncachedOn(hostId, 'plugins.installed'),
})
const syncOf = (hostId: string) => ({
  queryKey: key(hostId, 'toolSync.status'),
  queryFn: () => invokeUncachedOn(hostId, 'toolSync.status'),
})

/**
 * What Customize lists on each of `hostIds`, read side by side, so a host that is slow or fails keeps nothing of the
 * others from showing. The reads are the ones a host's own pages make, under the same keys.
 */
export function useHostSetups(hostIds: readonly string[]) {
  const client = useQueryClient()
  const connectors = useQueries({ queries: hostIds.map(connectorsOf) })
  const servers = useQueries({ queries: hostIds.map(serversOf) })
  const skills = useQueries({ queries: hostIds.map(skillsOf) })
  const plugins = useQueries({ queries: hostIds.map(pluginsOf) })
  const sync = useQueries({ queries: hostIds.map(syncOf) })
  const listed = hostIds.join(',')
  const reload = useCallback(
    (hostId: string) => {
      for (const method of LISTS) void client.invalidateQueries({ queryKey: key(hostId, method) })
    },
    [client],
  )
  useEffect(() => {
    const stops = listed
      .split(',')
      .filter(Boolean)
      .map((hostId) =>
        onHostChanges(
          (channel, listener) => onHostEvent(hostId, channel, listener),
          ['connectors:changed', 'mcp:changed', 'memory:changed', 'toolSync:changed'],
          () => reload(hostId),
        ),
      )
    return () => stops.forEach((stop) => stop())
  }, [listed, reload])
  const setups = hostIds.map((hostId, index): HostSetup => ({
    hostId,
    connectors: connectors[index]?.data,
    mcp: servers[index]?.data,
    skills: skills[index]?.data?.skills,
    plugins: plugins[index]?.data,
    sync: sync[index]?.data,
  }))
  /** How one list stands over the hosts: still being read by some, and what each that failed said. */
  const standing = (reads: UseQueryResult[]) => ({
    loading: reads.some((entry) => entry.isPending),
    failed: hostIds.flatMap((hostId, index) =>
      reads[index]?.error && !reads[index].data ? [{ hostId, reason: errorText(reads[index].error) }] : [],
    ),
  })
  return {
    setups,
    reload,
    standing: {
      connector: standing(connectors),
      mcp: standing(servers),
      skill: standing(skills),
      plugin: standing(plugins),
    },
  }
}
