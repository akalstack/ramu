import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { useQueries } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { HostOverview } from '@ramu/shared/hostOverview'
import type { Project, Task } from '@ramu/shared/types'
import { ramu } from '../ipc'
import { useComputers } from './computers'
import { storeForHost } from '../hostStorage'
import { sameValue, shareList, shareRead } from '../lib/shareValues'
import { LAST_OVERVIEW_KEY, readLastOverview } from './lastOverview'
import { onWorkspaceVisibility, workspaceVisible } from './workspaceLifetime'

/**
 * Host reads Needs you shows beside the overview that change with the host's threads: a thread archived, marked done,
 * deleted or pushed takes its held-from-cleanup row, its brief line and its gone quiet row with it on every host at
 * once, not at the next poll.
 */
const THREAD_READS = ['threads.held', 'threads.brief', 'threads.checkpoints']

// The main process coalesces host events, so token streaming never refetches an overview.
ramu.on('computers:activity', ({ ids }) => {
  for (const id of ids) {
    void queryClient.invalidateQueries({ queryKey: ['host-overview', id] }, { cancelRefetch: false })
    for (const method of THREAD_READS)
      void queryClient.invalidateQueries({ queryKey: ipcQueryKeyOn(id, method) }, { cancelRefetch: false })
  }
})

const overviewKey = (id: string) => ['host-overview', id] as const

/** Saves stay well inside the browser's storage quota; older threads past this many are left out. */
const MAX_SAVED_TASKS = 400

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>()
/** Coalesces a host's saves: overviews refresh every few seconds while it works, and only the latest matters. */
function saveLastOverview(id: string, overview: HostOverview) {
  clearTimeout(saveTimers.get(id))
  saveTimers.set(
    id,
    setTimeout(() => {
      saveTimers.delete(id)
      const tasks = [...overview.tasks].sort((a, b) => b.lastActiveAt - a.lastActiveAt).slice(0, MAX_SAVED_TASKS)
      const { resources: _resources, errors: _errors, ...kept } = overview
      try {
        storeForHost(id)?.setItem(LAST_OVERVIEW_KEY, JSON.stringify({ ...kept, tasks }))
      } catch {
        // Storage full or unavailable: the host still shows its last rows for the rest of this session.
      }
    }, 2000),
  )
}

queryClient.getQueryCache().subscribe((event) => {
  const [kind, id] = event.query.queryKey as [string, string]
  if (kind !== 'host-overview' || event.type !== 'updated' || typeof id !== 'string') return
  const data = event.query.state.data as HostOverview | undefined
  // A read that failed or was refused leaves the last good overview in place.
  if (data && !data.errors.length) saveLastOverview(id, data)
})

/** Whether two reads of a thread say the same, whenever each was made. Nothing is copied: it runs for every thread. */
function sameTask(held: Task, incoming: Task): boolean {
  const keys = Object.keys(incoming) as (keyof Task)[]
  return (
    Object.keys(held).length === keys.length &&
    keys.every((key) => key === 'snapshotAt' || (key in held && sameValue(held[key], incoming[key])))
  )
}

/** The new overview with every part that reads as before kept as it was, and the held one itself when all of it does. */
export function shareOverview(held: HostOverview | undefined, incoming: HostOverview): HostOverview {
  if (!held) return incoming
  const known = new Map(held.tasks.map((task) => [task.id, task]))
  const tasks = incoming.tasks.map((task) => {
    const last = known.get(task.id)
    return last && sameTask(last, task) ? last : task
  })
  const next = {
    ...incoming,
    tasks: tasks.length === held.tasks.length && tasks.every((task, i) => task === held.tasks[i]) ? held.tasks : tasks,
    projects: shareList(held.projects, incoming.projects),
    agents: shareList(held.agents, incoming.agents),
  }
  return sameValue(held, next) ? held : next
}

const isOverview = (value: unknown): value is HostOverview => !!value && typeof value === 'object' && 'tasks' in value

/** Shares the read itself, and what a caller selects from it. */
const shareReads = (held: unknown, incoming: unknown) =>
  isOverview(held) && isOverview(incoming) ? shareOverview(held, incoming) : shareRead(held, incoming)

/**
 * An overview without the figures that differ on every read (memory, processor and load), which only the warnings made
 * from them matter for here; {@link useHostResources} has them.
 */
export function withoutFigures(overview: HostOverview): HostOverview {
  if (!overview.resources) return overview
  const { low, lowDisk, accountEndedAt, accountEndedByCopy, signIns, pairAsks, overloaded, cpuCause } =
    overview.resources
  return {
    ...overview,
    resources: {
      memory: null,
      low,
      lowDisk,
      accountEndedAt,
      accountEndedByCopy,
      signIns,
      pairAsks,
      overloaded,
      cpuCause,
    },
  }
}

function useOverviews<T>(ids: string[], live: (id: string) => boolean, select: (overview: HostOverview) => T) {
  const state = useComputers()
  const visible = useSyncExternalStore(onWorkspaceVisibility, workspaceVisible)
  const queries = useQueries({
    queries: ids.map((id) => ({
      queryKey: overviewKey(id),
      queryFn: () => ramu.invoke('computers.overview', id),
      // What this device last saw, so an offline host lists its threads; fetched again as soon as it connects.
      initialData: () => readLastOverview(id),
      initialDataUpdatedAt: 0,
      enabled: visible && !live(id) && !!state?.computers.some((c) => c.id === id && c.status === 'connected'),
      staleTime: 5000,
      refetchInterval: 15000,
      select,
      structuralSharing: shareReads,
      notifyOnChangeProps: ['data' as const, 'error' as const, 'isPending' as const, 'isLoading' as const],
    })),
  })
  return ids.map((id, i) => {
    const { data, error, isPending, isLoading, refetch } = queries[i]!
    return { id, data, error, isPending, isLoading, refetch }
  })
}

const nowhere = () => false

/**
 * Share reads between the sidebar and Needs you. Hidden workspaces do not poll remote computers, and neither does a caller
 * for a host whose store it already shows (`live`): that store follows the host's events instead. A caller is drawn
 * again only when what it gets here changes, not each time a read starts, ends the same or grows old.
 */
export const useHostOverviews = (ids: string[], live: (id: string) => boolean = nowhere) =>
  useOverviews(ids, live, withoutFigures)

const resourcesOf = (overview: HostOverview) => overview.resources ?? null

/** What each host has free, from the same reads; drawn again on every one, as its figures move. */
export const useHostResources = (ids: string[]) => useOverviews(ids, nowhere, resourcesOf).map(({ data }) => data)

/**
 * Keeps a host's last known threads and projects in its cached overview while its store is shown, so Work still lists
 * them once the host disconnects and its store goes away.
 */
export function rememberHostRows(id: string, rows: { tasks: Task[]; projects: Project[] }) {
  queryClient.setQueryData<HostOverview>(overviewKey(id), (previous) => ({
    agents: [],
    errors: [],
    ...previous,
    tasks: rows.tasks,
    projects: rows.projects,
  }))
}
