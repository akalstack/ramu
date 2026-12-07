import { routineWriteProblem } from './routineModel'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import type { LearningSnapshot, Routine, RoutineInput, RoutineRun } from '@ramu/shared/types'
import type { HostResources } from '@ramu/shared/resources'
import { readFailuresSeen, readLastVisit, saveFailuresSeen, saveLastVisit } from '../storage'
import { useStore } from './store'
import { buildNeedsYou, type NeedsYouModel } from './needsYou'
import { connectionPending } from './hostConnection'
import { quietInput, type NotUrgentRule, type QuietSnapshot } from '@ramu/shared/goneQuiet'
import type { LaterRequest } from '@ramu/shared/needsYouLater'
import type { LaterCheck } from './needsYouItems'

// What the computers keep beyond threads: what Ramu learned (learning reviews), and routines. Every online computer is read
// at once (Needs you shows what needs you on all of them) and refreshed when the computer says its background work changed.

const FAILURES_KEPT = 300
const RESOURCES_MS = 60_000

export interface BackgroundWork {
  /** Learning reviews and skills; null where the host refuses them, as it does a view-only device. */
  learning: LearningSnapshot | null
  routines: Routine[]
  runs: RoutineRun[]
  resources: HostResources | null
  /** What has gone quiet, the learned rules and the Later list; null where the host refuses or predates them. */
  quiet: QuietSnapshot | null
  loaded: boolean
  error: string | null
}
const empty: BackgroundWork = {
  learning: null,
  routines: [],
  runs: [],
  resources: null,
  quiet: null,
  loaded: false,
  error: null,
}

interface BackgroundWorkStore {
  of(computerId: string): BackgroundWork
  needsYou: NeedsYouModel
  /** Whether an item is in Later on its host, for what the model does not hold (held threads, notices). */
  later: LaterCheck
  /** The moment threads count as finished "since your last visit" from. */
  visit: number
  failureSeen: (chat: { id: string; lastActiveAt: number }) => boolean
  /** Opening a failed thread is seeing it: it stops asking in the Brief and the badge. */
  seeFailure: (chat: { id: string; lastActiveAt: number }) => void
  reload(computerId: string): Promise<void>
  /** Apply, dismiss or undo a learning review; resolves with how many items Undo left because they changed since. */
  actLearning(computerId: string, action: 'apply' | 'dismiss' | 'undo', jobId: string): Promise<number>
  /** **Later** on a Needs you item; resolves with the rule it taught, when putting the same kind away again did. */
  putLater(computerId: string, request: LaterRequest): Promise<NotUrgentRule | null>
  /** **Bring back** in Later. */
  bringBack(computerId: string, entryId: string): Promise<void>
  /** **Undo** on a learned rule. */
  forgetRule(computerId: string, ruleId: string): Promise<void>
  saveRoutine(computerId: string, input: RoutineInput, id?: string): Promise<Routine>
  pauseRoutine(computerId: string, id: string, paused: boolean): Promise<void>
  deleteRoutine(computerId: string, id: string): Promise<void>
  runRoutineNow(computerId: string, id: string): Promise<RoutineRun>
  previewRule(computerId: string, rule: RoutineInput['rule'], timezone: string): Promise<number[]>
}
const Context = createContext<BackgroundWorkStore | null>(null)

const AWAY_MS = 5 * 60_000
/** Gone quiet changes over hours; a minute keeps a thread that started waiting from lagging behind the Brief. */
const QUIET_MS = 60_000

type Part = 'learning' | 'routines' | 'quiet'

/** Each host's gone quiet snapshot, for the Needs you model. */
export const quietHosts = (computers: { id: string }[], state: (id: string) => BackgroundWork | undefined) =>
  computers.flatMap((c) => {
    const snapshot = state(c.id)?.quiet
    return snapshot ? [{ computerId: c.id, snapshot }] : []
  })

export function BackgroundWorkProvider({ children }: { children: ReactNode }) {
  const store = useStore()
  const [state, setState] = useState<Record<string, BackgroundWork>>({})
  const patch = useCallback(
    (id: string, next: Partial<BackgroundWork>) => setState((s) => ({ ...s, [id]: { ...(s[id] ?? empty), ...next } })),
    [],
  )
  const storeRef = useRef(store)
  storeRef.current = store

  // "Since your last visit" means since you last left the app, not since this screen last mounted: the marker moves
  // forward only after the app was in the background for a while, so the count doesn't vanish on the next tap.
  const [visit, setVisit] = useState(() => readLastVisit())
  const [failures, setFailures] = useState(() => readFailuresSeen())
  useEffect(() => {
    let leftAt = 0
    saveLastVisit(Date.now())
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        if (leftAt && Date.now() - leftAt > AWAY_MS) setVisit(leftAt)
        leftAt = 0
      } else if (!leftAt) {
        leftAt = Date.now()
        saveLastVisit(leftAt)
      }
    })
    return () => sub.remove()
  }, [])

  const requireRoutineWrite = (id: string) => {
    const current = storeRef.current
    const problem = routineWriteProblem(
      current.computers.find((computer) => computer.id === id),
      current.language,
    )
    if (problem) throw new Error(problem)
  }

  const load = useCallback(
    async (id: string, what: Part[] = ['learning', 'routines', 'quiet']) => {
      const call = storeRef.current.invoke
      try {
        const [learning, routines, runs, quiet] = await Promise.all([
          what.includes('learning') ? call(id, 'learning.get').catch(() => null) : undefined,
          what.includes('routines') ? call(id, 'routines.list') : undefined,
          what.includes('routines') ? call(id, 'routines.runs') : undefined,
          what.includes('quiet') ? call(id, 'threads.quiet').catch(() => null) : undefined,
        ])
        patch(id, {
          ...(learning !== undefined ? { learning } : {}),
          ...(quiet !== undefined ? { quiet } : {}),
          ...(routines ? { routines } : {}),
          ...(runs ? { runs } : {}),
          loaded: true,
          error: null,
        })
      } catch (error) {
        patch(id, { loaded: true, error: error instanceof Error ? error.message : String(error) })
      }
    },
    [patch],
  )

  const online = store.computers
    .filter((c) => c.status === 'online')
    .map((c) => c.id)
    .join(',')
  useEffect(() => {
    const ids = online ? online.split(',') : []
    const offs = ids.map((id) => {
      void load(id)
      const readResources = () =>
        void storeRef.current
          .invoke(id, 'resources.host')
          .then((resources) => patch(id, { resources }))
          // A view-only pairing is refused this, and has no low-memory row to show.
          .catch(() => patch(id, { resources: null }))
      readResources()
      const resourceTimer = setInterval(readResources, RESOURCES_MS)
      const quietTimer = setInterval(() => void load(id, ['quiet']), QUIET_MS)
      let timer: ReturnType<typeof setTimeout> | undefined
      // Bursts of changes (a run starting, then its updates) are read once.
      const soon = (what: Parameters<typeof load>[1]) => {
        clearTimeout(timer)
        timer = setTimeout(() => void load(id, what), 250)
      }
      const off = storeRef.current.subscribe(id, (...[channel]) => {
        if (channel === 'background:changed') soon(['routines'])
        // A learned rule ends when its memory note is forgotten.
        else if (channel === 'memory:changed') soon(['learning', 'quiet'])
      })
      return () => {
        clearTimeout(timer)
        clearInterval(resourceTimer)
        clearInterval(quietTimer)
        off()
      }
    })
    return () => offs.forEach((off) => off())
  }, [online, load, patch])

  const value = useMemo<BackgroundWorkStore>(() => {
    const failureSeen = (chat: { id: string; lastActiveAt: number }) => failures[chat.id] === chat.lastActiveAt
    // Learned rules and the Later list of every host, applied to its rows here and to the rest by the screen.
    const quiet = quietInput(
      quietHosts(store.computers, (id) => state[id]),
      Date.now(),
    )
    const call = <T,>(id: string, run: (invoke: typeof store.invoke) => Promise<T>) => run(storeRef.current.invoke)
    const api: BackgroundWorkStore = {
      of: (id) => state[id] ?? empty,
      visit,
      failureSeen,
      seeFailure: (chat) =>
        setFailures((current) => {
          if (current[chat.id] === chat.lastActiveAt) return current
          const kept = Object.entries(current)
            .sort((a, b) => b[1] - a[1])
            .slice(0, FAILURES_KEPT - 1)
          const next = { ...Object.fromEntries(kept), [chat.id]: chat.lastActiveAt }
          saveFailuresSeen(next)
          return next
        }),
      later: quiet.later,
      needsYou: buildNeedsYou({
        chats: store.chats,
        online: (id) => connectionPending(store.computers.find((c) => c.id === id)?.status),
        reviews: store.computers.flatMap((c) =>
          (state[c.id]?.learning?.jobs ?? []).map((job) => ({ computerId: c.id, job })),
        ),
        failureSeen,
        lowMemory: store.computers.flatMap((c) => {
          const low = state[c.id]?.resources?.low
          return low ? [{ computerId: c.id, low }] : []
        }),
        lowDisk: store.computers.flatMap((c) => {
          const low = state[c.id]?.resources?.lowDisk
          return low ? [{ computerId: c.id, low }] : []
        }),
        ...quiet,
      }),
      reload: (id) => load(id),
      actLearning: async (id, action, jobId) => {
        try {
          if (action === 'undo') return (await call(id, (invoke) => invoke(id, 'learning.undo', jobId))).kept
          await call(id, (invoke) =>
            action === 'apply' ? invoke(id, 'learning.apply', jobId) : invoke(id, 'learning.dismiss', jobId),
          )
          return 0
        } finally {
          void load(id, ['learning'])
        }
      },
      putLater: async (id, request) => {
        try {
          return (await call(id, (invoke) => invoke(id, 'threads.later', request))).rule
        } finally {
          void load(id, ['quiet'])
        }
      },
      bringBack: async (id, entryId) => {
        try {
          await call(id, (invoke) => invoke(id, 'threads.bringBack', entryId))
        } finally {
          void load(id, ['quiet'])
        }
      },
      forgetRule: async (id, ruleId) => {
        try {
          await call(id, (invoke) => invoke(id, 'threads.forgetRule', ruleId))
        } finally {
          void load(id, ['quiet'])
        }
      },
      saveRoutine: async (id, input, routineId) => {
        requireRoutineWrite(id)
        const saved = await call(id, (invoke) => invoke(id, 'routines.save', input, routineId))
        await load(id, ['routines'])
        return saved
      },
      pauseRoutine: async (id, routineId, paused) => {
        requireRoutineWrite(id)
        await call(id, (invoke) => invoke(id, 'routines.pause', routineId, paused))
        await load(id, ['routines'])
      },
      deleteRoutine: async (id, routineId) => {
        requireRoutineWrite(id)
        await call(id, (invoke) => invoke(id, 'routines.delete', routineId))
        await load(id, ['routines'])
      },
      runRoutineNow: async (id, routineId) => {
        requireRoutineWrite(id)
        const run = await call(id, (invoke) => invoke(id, 'routines.runNow', routineId))
        await Promise.all([load(id, ['routines']), storeRef.current.refresh(id).catch(() => {})])
        return run
      },
      previewRule: async (id, rule, timezone) => {
        requireRoutineWrite(id)
        return call(id, (invoke) => invoke(id, 'routines.preview', rule, timezone))
      },
    }
    return api
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, store.chats, store.computers, visit, failures, load, patch])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/**
 * Background work as it was when `hold` turned on, for what is under a covering screen: the counts are rebuilt with every
 * change to any thread, and what nobody can see should not be drawn again for each one.
 */
export function HoldBackgroundWork({ hold, children }: { hold: boolean; children: ReactNode }) {
  const value = useBackgroundWork()
  const held = useRef(value)
  if (!hold) held.current = value
  return <Context.Provider value={held.current}>{children}</Context.Provider>
}

export function useBackgroundWork() {
  const value = useContext(Context)
  if (!value) throw new Error('BackgroundWorkProvider missing')
  return value
}
