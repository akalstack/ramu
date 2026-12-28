import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { PlacedThread } from '@ramu/shared/chat/threadBoard'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import { workRoutines } from '@ramu/shared/chat/workContents'
import {
  heldPulls,
  workArtifactList,
  workPullList,
  type HeldPull,
  type WorkCall,
  type WorkHost,
  type WorkList,
} from '@ramu/shared/chat/workList'
import { startedAway } from '@ramu/shared/donePages'
import type { Computer, Routine, RoutineRun, Task } from '@ramu/shared/types'
import { ownHostId } from '../hosts'
import { invokerFor } from '../ipc'
import { ramuHosts } from '../navigation/hostGroups'
import { useComputers } from './computers'
import { useHost } from './HostProvider'
import { eventsOf, onHostChanges, onRoutineChanges } from './hostChanges'
import { useWorkspace } from './workspace'

/** A list of the panel and the hosts it is read from. */
interface WorkContent<L, H> {
  list: L
  hosts: readonly WorkHost<H>[]
  /** How many there are, whatever is searched. */
  total: number
}

/** What came of a thread, or of a chat and the threads it started, for the panel beside it. */
export interface WorkContents {
  pullRequests: WorkContent<ReturnType<typeof workPullList>, HeldPull>
  artifacts: WorkContent<ReturnType<typeof workArtifactList>, never>
  routines: { routines: Routine[]; runs: RoutineRun[] }
}

const NONE: never[] = []
const NO_ROUTINES: WorkContents['routines'] = { routines: [], runs: [] }

/** The hosts a chat's threads run on: its own, and every other in reach once one of its threads was started away. */
export function useWorkHosts(taskId: string, threads: readonly PlacedThread<Task>[]) {
  const { id: host } = useHost()
  const own = useWorkspace().task(taskId)
  const computers = useComputers()?.computers
  return useMemo(() => workHosts(host, taskId, own, threads, computers), [host, taskId, own, threads, computers])
}

/** The same for a chat a list holds, whose host need not be the one on screen. */
export function workHosts(
  host: string,
  taskId: string,
  own: Task | undefined,
  threads: readonly PlacedThread<Task>[],
  computers: readonly Computer[] | undefined,
) {
  const roots = own ? startedAway([{ tasks: [own], work: { [own.id]: threads.map((thread) => thread.task) } }]) : []
  const seen = new Set(threads.map((thread) => thread.host))
  const others = ramuHosts(computers ?? [], ownHostId()).filter(
    ({ id, status }) => id !== host && (seen.has(id) || status !== 'offline'),
  )
  return [host, ...(roots.length ? others.map(({ id }) => id) : [])].map((id) => ({
    id,
    online: (computers?.find((computer) => computer.id === id)?.status ?? 'connected') === 'connected',
    scope: id === host ? { chat: taskId } : { roots },
  }))
}

/**
 * Read from the hosts only while `open`: every thread of the chat counts there, also the finished ones this window does
 * not hold. The tabs narrow and page the lists (`useWorkList`).
 */
export function useWorkContents(
  taskId: string,
  threads: readonly PlacedThread<Task>[],
  /** The conversation on screen. */
  sessionId: string | undefined,
  open: boolean,
): WorkContents {
  const { id: host } = useHost()
  const own = useWorkspace().task(taskId)
  const places = useWorkHosts(taskId, threads)
  const placed = useMemo(() => (own ? [{ host, task: own }, ...threads] : []), [host, own, threads])
  const latest = useRef({ placed, sessionId })
  useEffect(() => {
    latest.current = { placed, sessionId }
  })
  // What the rows are made of and what says a host may know more by now; agents change a thread many times a second.
  const revision = JSON.stringify(
    placed.map(({ host, task: { id, title, status, doneAt, pullRequest } }) => [
      host,
      id,
      title,
      status,
      doneAt,
      pullRequest,
    ]),
  )
  const reach = JSON.stringify(places)
  const hosts = useMemo(() => {
    const at = (id: string) => placed.filter((thread) => thread.host === id).map(({ task }) => task)
    return {
      pulls: places.map((place) => ({ ...place, held: heldPulls(at(place.id)) })),
      artifacts: places.map((place) => ({ ...place, held: NONE })),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the two strings hold what is read of `placed` and `places`
  }, [revision, reach])
  const lists = useMemo(() => {
    const call: WorkCall = (id, method, ...args) => invokerFor(id)(method, ...args)
    return {
      key: `${host}:${taskId}`,
      pulls: workPullList(call),
      artifacts: workArtifactList(call, (id) => ({
        threads: latest.current.placed.filter((thread) => thread.host === id).map(({ task }) => task.id),
        sessions: id === host && latest.current.sessionId ? { [latest.current.sessionId]: taskId } : {},
      })),
    }
  }, [host, taskId])
  const { pulls, artifacts } = lists
  useSyncExternalStore(pulls.subscribe, pulls.state)
  useSyncExternalStore(artifacts.subscribe, artifacts.state)
  const pullTotal = pulls.count(hosts.pulls)
  const artifactTotal = artifacts.count(hosts.artifacts)
  useEffect(() => {
    if (open) void pulls.read()
  }, [open, pulls, revision, reach])
  // A new conversation starts with a turn, so the threads' states say when to look again.
  const states = JSON.stringify(placed.map(({ host, task }) => [host, task.id, task.status]))
  useEffect(() => {
    if (open) void artifacts.read()
  }, [open, artifacts, states, reach])
  const ids = places.map(({ id }) => id).join('\n')
  useEffect(() => {
    if (!open) return
    const offs = ids.split('\n').flatMap((id) => {
      const on = eventsOf(id)
      return [
        on('artifacts:changed', (payload) => {
          if (!payload.run) void artifacts.read()
        }),
        onHostChanges(on, [], () => {
          void artifacts.read()
          void pulls.read()
        }),
      ]
    })
    return () => offs.forEach((off) => off())
  }, [open, artifacts, pulls, ids])
  const routines = useRoutinesOf(taskId, latest, states, open)
  return {
    pullRequests: { list: pulls, hosts: hosts.pulls, total: pullTotal },
    artifacts: { list: artifacts, hosts: hosts.artifacts, total: artifactTotal },
    routines,
  }
}

/** The routines made in, or running in, the threads on this host, with their runs. */
function useRoutinesOf(
  taskId: string,
  latest: { current: { placed: readonly PlacedThread<Task>[] } },
  states: string,
  open: boolean,
): WorkContents['routines'] {
  const { id: host, invoke } = useHost()
  const [read, setRead] = useState({ taskId, value: NO_ROUTINES })
  useEffect(() => {
    if (!open) return
    let current = true
    const reload = async () => {
      const [routines, runs] = await Promise.all([
        invoke('work.routines', { chat: taskId }).catch(async (error: unknown) => {
          if (!isUnknownMethodError(error)) throw error
          const here = latest.current.placed.filter((thread) => thread.host === host)
          return workRoutines(await invoke('routines.list'), new Set(here.map(({ task }) => task.id)))
        }),
        invoke('routines.runs'),
      ])
      if (current) setRead({ taskId, value: { routines, runs } })
    }
    const load = () => void reload().catch(() => undefined)
    load()
    const off = onRoutineChanges(eventsOf(host), load)
    return () => {
      current = false
      off()
    }
  }, [host, invoke, taskId, latest, states, open])
  return read.taskId === taskId ? read.value : NO_ROUTINES
}

/** A search is typed a letter at a time; the hosts are asked once it rests. */
const TYPING_MS = 250

/** What a tab shows of its list under a search and filters, and how to read on. */
export function useWorkList<T extends object, F extends { query?: string }, V, H>(
  { list, hosts }: { list: WorkList<T, F, V, H>; hosts: readonly WorkHost<H>[] },
  wanted: F,
) {
  const [query, setQuery] = useState(wanted.query)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(wanted.query), wanted.query ? TYPING_MS : 0)
    return () => clearTimeout(timer)
  }, [wanted.query])
  useSyncExternalStore(list.subscribe, list.state)
  const filter = { ...wanted, query }
  if (!query) delete filter.query
  const view = list.view(hosts, filter)
  const key = JSON.stringify(filter)
  const { waiting } = view
  useEffect(() => {
    if (waiting) void list.read()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asks once for each search, not whenever a host comes back
  }, [list, key])
  const { more } = view
  const next = useCallback(() => void (more ? list.more() : list.read()), [list, more])
  return { ...view, next }
}
