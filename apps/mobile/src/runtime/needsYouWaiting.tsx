import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { continuable, type CheckpointCopy } from '@ramu/shared/continuation'
import type { HeldThread } from '@ramu/shared/threadCleanup'
import { useBackgroundWork } from './backgroundWork'
import { needsYouItemCount, triageItems } from './needsYouItems'
import { useStore } from './store'

/**
 * Threads whose host is offline that an online host can continue from their last checkpoint, asked of every online
 * host each minute. `stuck` keeps only those that were working when their host went away.
 */
export function useContinuable(options: { taskId?: string; stuck?: boolean }) {
  const store = useStore()
  const online = store.computers.filter((pc) => pc.status === 'online').map((pc) => pc.id)
  const key = online.join(',')
  const [held, setHeld] = useState<{ host: string; copies: CheckpointCopy[] }[]>([])
  const [round, setRound] = useState(0)
  useEffect(() => {
    let live = true
    const hosts = key ? key.split(',') : []
    void Promise.all(
      hosts.map(async (host) => ({
        host,
        copies: await store.invoke(host, 'threads.checkpoints').catch((): CheckpointCopy[] => []),
      })),
    ).then((next) => live && setHeld(next))
    const timer = setTimeout(() => setRound((value) => value + 1), 60_000)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [store, key, round])
  // Only a host this phone can see is offline is called that.
  const offline = (hostId: string) => store.computers.some((pc) => pc.hostId === hostId && pc.status !== 'online')
  return {
    entries: continuable(held, offline, options),
    reload: () => setRound((value) => value + 1),
  }
}

/** Threads past their cleanup time that cleanup left alone, from every online host, asked each minute. */
function useHeld() {
  const store = useStore()
  const key = store.computers
    .filter((pc) => pc.status === 'online')
    .map((pc) => pc.id)
    .join(',')
  const [held, setHeld] = useState<{ host: string; held: HeldThread }[]>([])
  const [round, setRound] = useState(0)
  useEffect(() => {
    let live = true
    const hosts = key ? key.split(',') : []
    // A host that refuses (a view-only device) or predates the list holds nothing here.
    void Promise.all(
      hosts.map((host) =>
        store
          .invoke(host, 'threads.held')
          .then((list) => list.map((entry) => ({ host, held: entry })))
          .catch(() => []),
      ),
    ).then((lists) => live && setHeld(lists.flat()))
    const timer = setTimeout(() => setRound((value) => value + 1), 60_000)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [store, key, round])
  return { entries: held, reload: () => setRound((value) => value + 1) }
}

interface Waiting {
  stranded: ReturnType<typeof useContinuable>
  held: ReturnType<typeof useHeld>
}
const WaitingContext = createContext<Waiting>({
  stranded: { entries: [], reload: () => {} },
  held: { entries: [], reload: () => {} },
})

/**
 * Reads the threads stranded on an offline host and those held by cleanup once for the whole app, since Needs you's
 * badge, the app icon and the screen all count them and each asking every host each minute would triple the reads.
 */
export function NeedsYouWaitingProvider({ children }: { children: ReactNode }) {
  const stranded = useContinuable({ stuck: true })
  const held = useHeld()
  return <WaitingContext.Provider value={{ stranded, held }}>{children}</WaitingContext.Provider>
}

/** Threads that were working when their host went offline, each with the online hosts that can continue it. */
export const useStranded = () => useContext(WaitingContext).stranded

/** Threads cleanup held because their work is not committed and pushed, each with its host. */
export const useHeldThreads = () => useContext(WaitingContext).held

/**
 * Needs you's Waiting items, of `host` (every host when null) as the screen's host chip picked. What is in Later is
 * left out.
 */
export function useTriageItems(host: string | null = null) {
  return triageItems(useTriageInput(host))
}

/** Needs you's one count, as the tab's badge, the app icon and the screen's Waiting tab show it. */
export function useNeedsYouCount() {
  return needsYouItemCount(useTriageInput(null))
}

/** What Waiting lists and the badge counts, from one model, so the two cannot disagree. */
function useTriageInput(host: string | null) {
  const store = useStore()
  const auto = useBackgroundWork()
  const { stranded, held } = useContext(WaitingContext)
  return {
    model: auto.needsYouOf(host),
    notices: store.notices,
    host,
    held: held.entries,
    stranded: stranded.entries,
    later: auto.later,
  }
}
