import { routineWriteProblem } from './routineModel'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import type { LearningSnapshot, Routine, RoutineInput, RoutineRun } from '@ramu/shared/types'
import type { HostResources } from '@ramu/shared/resources'
import { readFailuresSeen, readLastVisit, saveFailuresSeen, saveLastVisit } from '../storage'
import { changeRow, createPendingChanges } from '@ramu/shared/chat/pendingChanges'
import { useStore } from './store'
import type { NeedsYouModel } from './needsYou'
import { connectionPending } from './hostConnection'
import { needsYouModel } from './needsYouItems'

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
  loaded: boolean
  /** When the routines were last read; null while they have not been. */
  routinesAt: number | null
  error: string | null
}
const empty: BackgroundWork = {
  learning: null,
  routines: [],
  runs: [],
  resources: null,
  loaded: false,
  routinesAt: null,
  error: null,
}

interface BackgroundWorkStore {
  of(computerId: string): BackgroundWork
  /** Needs you of every host, as the badge counts it. */
  needsYou: NeedsYouModel
  /** Needs you of one host (every host when null), built as `needsYou` is so the screen lists what the badge counts. */
  needsYouOf(host: string | null): NeedsYouModel
  /** The moment threads count as finished "since your last visit" from. */
  visit: number
  failureSeen: (chat: { id: string; lastActiveAt: number }) => boolean
  /** Opening a failed thread is seeing it: it stops asking in the Brief and the badge. */
  seeFailure: (chat: { id: string; lastActiveAt: number }) => void
  reload(computerId: string): Promise<void>
  /** Apply, dismiss or undo a learning review; resolves with how many items Undo left because they changed since. */
  actLearning(computerId: string, action: 'apply' | 'dismiss' | 'undo', jobId: string): Promise<number>
  saveRoutine(computerId: string, input: RoutineInput, id?: string): Promise<Routine>
  pauseRoutine(computerId: string, id: string, paused: boolean): Promise<void>
  deleteRoutine(computerId: string, id: string): Promise<void>
  runRoutineNow(computerId: string, id: string): Promise<RoutineRun>
  previewRule(computerId: string, rule: RoutineInput['rule'], timezone: string): Promise<number[]>
}
const Context = createContext<BackgroundWorkStore | null>(null)

const AWAY_MS = 5 * 60_000

type Part = 'learning' | 'routines'

/** What a tap makes of a routine before its host answers: paused, active, or gone. */
type RoutineChange = 'paused' | 'active' | 'gone'

export function BackgroundWorkProvider({ children }: { children: ReactNode }) {
  const store = useStore()
  const [read, setState] = useState<Record<string, BackgroundWork>>({})
  const [pending] = useState(() => createPendingChanges<RoutineChange>())
  const [pendingVersion, setPendingVersion] = useState(0)
  useEffect(() => pending.subscribe(() => setPendingVersion((version) => version + 1)), [pending])
  const state = useMemo(() => {
    if (!pending.size) return read
    return Object.fromEntries(
      Object.entries(read).map(([host, work]) => [
        host,
        {
          ...work,
          routines: work.routines.flatMap((routine) => {
            const changed = pending.patches(`${host}:${routine.id}`)
            if (changed.includes('gone')) return []
            const now = changed.at(-1)
            return now && now !== 'gone' ? [{ ...routine, state: now, pausedReason: undefined }] : [routine]
          }),
        },
      ]),
    )
    // `pendingVersion` stands for the pending changes, which live outside React state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, pending, pendingVersion])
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
    async (id: string, what: Part[] = ['learning', 'routines']) => {
      const call = storeRef.current.invoke
      const started = what.includes('routines') ? pending.readStarted() : null
      try {
        const [learning, routines, runs] = await Promise.all([
          what.includes('learning') ? call(id, 'learning.get').catch(() => null) : undefined,
          what.includes('routines') ? call(id, 'routines.list') : undefined,
          what.includes('routines') ? call(id, 'routines.runs') : undefined,
        ])
        patch(id, {
          ...(learning !== undefined ? { learning } : {}),
          ...(routines ? { routines, routinesAt: Date.now() } : {}),
          ...(runs ? { runs } : {}),
          loaded: true,
          error: null,
        })
        // After the render that shows the read, so a confirmed change never flashes back for a frame.
        if (started !== null) setTimeout(() => pending.readLanded(started, (row) => row.startsWith(`${id}:`)))
      } catch (error) {
        patch(id, { loaded: true, error: error instanceof Error ? error.message : String(error) })
      }
    },
    [patch, pending],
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
      let timer: ReturnType<typeof setTimeout> | undefined
      // Bursts of changes (a run starting, then its updates) are read once, with every part any of them touched.
      const due = new Set<Part>()
      const soon = (...parts: Part[]) => {
        for (const part of parts) due.add(part)
        clearTimeout(timer)
        timer = setTimeout(() => {
          const what = [...due]
          due.clear()
          void load(id, what)
        }, 250)
      }
      const off = storeRef.current.subscribe(id, (...[channel, payload]) => {
        if (channel === 'account:changed') readResources()
        else if (channel === 'background:changed') {
          if (payload?.scope !== 'reviews') soon('routines')
        } else if (channel === 'memory:changed') soon('learning')
        else if (channel === 'background:connection') {
          soon('learning', 'routines')
          readResources()
        }
      })
      return () => {
        clearTimeout(timer)
        clearInterval(resourceTimer)
        off()
      }
    })
    return () => offs.forEach((off) => off())
  }, [online, load, patch])

  const value = useMemo<BackgroundWorkStore>(() => {
    const failureSeen = (chat: { id: string; lastActiveAt: number }) => failures[chat.id] === chat.lastActiveAt
    const now = Date.now()
    const modelOf = (host: string | null) =>
      needsYouModel({
        host,
        chats: store.chats,
        computers: store.computers,
        online: (id) => connectionPending(store.computers.find((c) => c.id === id)?.status),
        work: (id) => state[id],
        failureSeen,
        now,
      })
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
      needsYou: modelOf(null),
      needsYouOf: (host) => (host ? modelOf(host) : api.needsYou),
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
      saveRoutine: async (id, input, routineId) => {
        requireRoutineWrite(id)
        const saved = await call(id, (invoke) => invoke(id, 'routines.save', input, routineId))
        await load(id, ['routines'])
        return saved
      },
      pauseRoutine: async (id, routineId, paused) => {
        requireRoutineWrite(id)
        await changeRow(pending, `${id}:${routineId}`, paused ? 'paused' : 'active', () =>
          call(id, (invoke) => invoke(id, 'routines.pause', routineId, paused)),
        )
        await load(id, ['routines'])
      },
      deleteRoutine: async (id, routineId) => {
        requireRoutineWrite(id)
        await changeRow(pending, `${id}:${routineId}`, 'gone', () =>
          call(id, (invoke) => invoke(id, 'routines.delete', routineId)),
        )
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
