import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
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
import type { Routine, RoutineRun } from '@ramu/shared/types'
import { chatBoard } from './chatBoards'
import { useLatestStore, useStoreFields } from './store'
import type { Chat } from './types'

const NO_THREADS: readonly Chat[] = []
const NONE: never[] = []
const NO_ROUTINES: { routines: Routine[]; runs: RoutineRun[] } = { routines: [], runs: [] }

/** The hosts a chat's threads run on: its own, and every other in reach once one of its threads was started away. */
export function useWorkHosts(chat: Chat | undefined, threads: readonly Chat[]) {
  const { computers } = useStoreFields((store) => ({ computers: store.computers }))
  return useMemo(() => {
    if (!chat) return []
    const host = chat.computerId
    const roots = startedAway([{ tasks: [chat], work: { [chat.id]: [...threads] } }])
    const seen = new Set(threads.map((thread) => thread.computerId))
    const others = computers.filter(({ id, status }) => id !== host && (seen.has(id) || status === 'online'))
    return [host, ...(roots.length ? others.map(({ id }) => id) : [])].map((id) => ({
      id,
      online: computers.find((computer) => computer.id === id)?.status === 'online',
      scope: id === host ? { chat: chat.taskId } : { roots },
    }))
  }, [chat, threads, computers])
}

/**
 * What came of a thread, or of a chat and the threads it started, as the desktop's `useWorkContents` reads it: every
 * thread of the chat counts on its host, also the finished ones this phone does not hold.
 */
export function useWorkContents(chat: Chat | undefined) {
  const latest = useLatestStore()
  const id = chat?.id ?? ''
  const { board } = useStoreFields((store) => ({ board: chatBoard(store.chats, id) }))
  const threads = chat ? board.threads : NO_THREADS
  const places = useWorkHosts(chat, threads)
  const placed = useMemo(() => (chat ? [chat, ...threads] : []), [chat, threads])
  const current = useRef(placed)
  useEffect(() => {
    current.current = placed
  })
  // What the rows are made of and what says a host may know more by now; agents change a thread many times a second.
  const revision = JSON.stringify(
    placed.map(({ id, title, status, doneAt, pullRequest }) => [id, title, status, doneAt, pullRequest]),
  )
  const states = JSON.stringify(placed.map(({ id, status }) => [id, status]))
  const reach = JSON.stringify(places)
  const hosts = useMemo(() => {
    const at = (host: string) =>
      placed.filter((thread) => thread.computerId === host).map((thread) => ({ ...thread, id: thread.taskId }))
    return {
      pulls: places.map((place): WorkHost<HeldPull> => ({ ...place, held: heldPulls(at(place.id)) })),
      artifacts: places.map((place): WorkHost => ({ ...place, held: NONE })),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the two strings hold what is read of `placed` and `places`
  }, [revision, reach])
  const { pulls, artifacts } = useMemo(() => {
    const call: WorkCall = (host, method, ...args) => latest().invoke(host, method, ...args)
    return {
      pulls: workPullList(call),
      artifacts: workArtifactList(call, (host) => {
        const here = current.current.filter((thread) => thread.computerId === host)
        return {
          threads: here.map((thread) => thread.taskId),
          sessions: Object.fromEntries(
            here.flatMap(({ sessionId, taskId }) => (sessionId ? [[sessionId, taskId]] : [])),
          ),
        }
      }),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- new lists for each chat
  }, [latest, id])
  useSyncExternalStore(pulls.subscribe, pulls.state, pulls.state)
  useSyncExternalStore(artifacts.subscribe, artifacts.state, artifacts.state)
  const pullTotal = pulls.count(hosts.pulls)
  const artifactTotal = artifacts.count(hosts.artifacts)
  useEffect(() => void pulls.read(), [pulls, revision, reach])
  useEffect(() => void artifacts.read(), [artifacts, states, reach])
  const [read, setRead] = useState({ id, value: NO_ROUTINES })
  const host = chat?.computerId ?? ''
  const taskId = chat?.taskId ?? ''
  const online = !!places[0]?.online
  const readRoutines = useCallback(async () => {
    if (!online) return
    const { invoke } = latest()
    const [routines, runs] = await Promise.all([
      invoke(host, 'work.routines', { chat: taskId }).catch(async (error: unknown) => {
        if (!isUnknownMethodError(error)) throw error
        const here = current.current.filter((thread) => thread.computerId === host)
        return workRoutines(await invoke(host, 'routines.list'), new Set(here.map((thread) => thread.taskId)))
      }),
      invoke(host, 'routines.runs').catch(() => NONE),
    ])
    setRead({ id, value: { routines, runs } })
  }, [latest, online, host, taskId, id])
  useEffect(() => void readRoutines().catch(() => undefined), [readRoutines, states])
  const ids = places.map((place) => place.id).join('\n')
  useEffect(() => {
    const offs = (ids ? ids.split('\n') : []).map((from) =>
      latest().subscribe(from, (...[channel, payload]) => {
        if (channel === 'artifacts:changed' && !(payload as { run?: unknown }).run) void artifacts.read()
        if (channel === 'background:changed' && from === host) void readRoutines().catch(() => undefined)
      }),
    )
    return () => offs.forEach((off) => off())
  }, [latest, ids, host, artifacts, readRoutines])
  return {
    pullRequests: { list: pulls, hosts: hosts.pulls, total: pullTotal },
    artifacts: { list: artifacts, hosts: hosts.artifacts, total: artifactTotal },
    routines: read.id === id ? read.value : NO_ROUTINES,
  }
}

export type WorkContents = ReturnType<typeof useWorkContents>

/** A search is typed a letter at a time; the hosts are asked once it rests. */
const TYPING_MS = 250

/** What a page shows of its list under a search and filters, and how to read on. */
export function useWorkList<T extends object, F extends { query?: string }, V, H>(
  { list, hosts }: { list: WorkList<T, F, V, H>; hosts: readonly WorkHost<H>[] },
  wanted: F,
) {
  const [query, setQuery] = useState(wanted.query)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(wanted.query), wanted.query ? TYPING_MS : 0)
    return () => clearTimeout(timer)
  }, [wanted.query])
  useSyncExternalStore(list.subscribe, list.state, list.state)
  const filter = { ...wanted, query }
  if (!query) delete filter.query
  const view = list.view(hosts, filter)
  const key = JSON.stringify(filter)
  const { waiting, more } = view
  useEffect(() => {
    if (waiting) void list.read()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asks once for each search, not whenever a host comes back
  }, [list, key])
  const next = useCallback(() => void (more ? list.more() : list.read()), [list, more])
  return { ...view, next }
}
