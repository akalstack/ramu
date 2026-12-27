import { useEffect, useMemo, useState } from 'react'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import type { PlacedThread } from '@ramu/shared/chat/threadBoard'
import {
  FILES_THREADS,
  workArtifacts,
  workPullRequests,
  workRoutines,
  type ThreadFiles,
  type WorkPullRequest,
} from '@ramu/shared/chat/workContents'
import type { Routine, Task } from '@ramu/shared/types'
import { usePageIndex } from '../pages/pageIndex'
import { useHost } from './HostProvider'
import { onRoutineChanges } from './hostChanges'
import { useHostRuntime, useWorkspace } from './workspace'

/** What came of a thread, or of a chat and the threads it started, for the panel beside it. */
export interface WorkContents {
  pullRequests: WorkPullRequest<PlacedThread<Task>>[]
  artifacts: ArtifactInfo[]
  routines: Routine[]
}

const NO_SESSIONS: ThreadFiles['sessions'] = {}

/**
 * Pull requests come from every host the threads are on; artifacts and routines from this one, read only while `open`.
 */
export function useWorkContents(
  taskId: string,
  threads: readonly PlacedThread<Task>[],
  sessionId: string | undefined,
  open: boolean,
): WorkContents {
  const { id: host, invoke } = useHost()
  const { on } = useHostRuntime()
  const own = useWorkspace().task(taskId)
  const placed = useMemo(() => (own ? [{ host, task: own }, ...threads] : []), [host, own, threads])
  const here = placed.filter((thread) => thread.host === host).map(({ task }) => task)
  const ids = here
    .slice(0, FILES_THREADS)
    .map((task) => task.id)
    .join(',')
  // A new conversation starts with a turn, so the threads' states say when to look again.
  const states = here.map((task) => task.status).join(',')
  const [read, setRead] = useState({ ids: '', sessions: NO_SESSIONS })
  useEffect(() => {
    if (!open || !ids) return
    let current = true
    void invoke('agent.files', ids.split(',')).then(
      ({ sessions }) => current && setRead({ ids, sessions }),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [invoke, ids, states, open])
  const [all, setAll] = useState<Routine[]>([])
  useEffect(() => {
    if (!open || !ids) return
    let current = true
    const read = () =>
      void invoke('routines.list').then(
        (value) => current && setAll(value),
        () => undefined,
      )
    read()
    const off = onRoutineChanges(on, read)
    return () => {
      current = false
      off()
    }
  }, [invoke, on, ids, open])
  const { pages } = usePageIndex()
  // The last read still stands while a new thread's is on its way.
  const sessions = read.ids.split(',')[0] === taskId ? read.sessions : NO_SESSIONS
  const pullRequests = useMemo(() => workPullRequests(placed, ({ task }) => task), [placed])
  const artifacts = useMemo(
    () => workArtifacts(pages.values(), sessionId ? { ...sessions, [sessionId]: taskId } : sessions),
    [pages, sessions, sessionId, taskId],
  )
  const routines = useMemo(() => workRoutines(all, new Set(ids.split(','))), [all, ids])
  return { pullRequests, artifacts, routines }
}
