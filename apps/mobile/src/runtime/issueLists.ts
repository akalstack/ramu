import type { IssueList, IssueState } from '@ramu/shared/issues'
import { settledIssueList } from '@ramu/shared/listParts'
import { keptReadKey, keptReads, type KeptStore } from '@ramu/shared/keptReads'

export type IssueListState = IssueState | 'all'
/** Issues each host sends; the list is one page, filtered on the phone. */
export const ISSUE_LIMIT = 200
/** A read this recent is not asked again when another screen mounts; Refresh always asks. */
const FRESH = 30_000

/**
 * Each host's issue lists as this phone last read them, kept so the Issues tab opens on them (after a restart too) and
 * reads again in the background. One copy for the whole app, and a host going offline keeps its last list.
 */
export function issueLists(store: KeptStore | null, now: () => number = Date.now) {
  const kept = new Map<string, ReturnType<typeof keptReads>>()
  const shown = new Map<string, IssueList>()
  const settled = new Set<string>()
  const readAt = new Map<string, number>()
  const reading = new Map<string, Promise<void>>()
  const listeners = new Set<() => void>()
  let version = 0
  const keptOn = (host: string) => {
    let entry = kept.get(host)
    if (!entry) kept.set(host, (entry = keptReads(store, `issues:${host}`, { max: 6 })))
    return entry
  }
  const keyOf = (host: string, state: IssueListState) => `${host}\n${state}`
  const readKey = (state: IssueListState) => keptReadKey('issues.list', { state, limit: ISSUE_LIMIT })
  const changed = () => {
    version++
    for (const listener of listeners) listener()
  }
  const get = (host: string, state: IssueListState): IssueList | undefined => {
    const key = keyOf(host, state)
    let list = shown.get(key)
    if (!list) {
      list = keptOn(host).read<IssueList>(readKey(state))
      if (list) shown.set(key, list)
    }
    return list
  }
  return {
    get,
    /** When this phone last had this host's list; undefined for one it never had, or kept before times were. */
    savedAt: (host: string, state: IssueListState) => keptOn(host).savedAt(readKey(state)),
    /** Whether a read of this host's list has finished since the app started, answered or not. */
    settled: (host: string, state: IssueListState) => settled.has(keyOf(host, state)),
    /** Whether a tracker is connected on one of these hosts, as last read, so Issues lists them instead of saying how. */
    available: (hosts: readonly string[]) => hosts.some((host) => get(host, 'open')?.available === true),
    /**
     * Reads these hosts again, keeping each list until its answer replaces it; a failed read keeps it too. Reads
     * already under way are shared. `ask` may show the list as it arrives. `due` reads even a list read moments ago, as Load more does.
     */
    read(
      hosts: readonly string[],
      state: IssueListState,
      ask: (
        host: string,
        force: boolean,
        arriving: { kept: IssueList | undefined; show: (list: IssueList) => void },
      ) => Promise<IssueList>,
      force = false,
      due = false,
    ): Promise<void> {
      return Promise.all(
        hosts.map((host) => {
          const key = keyOf(host, state)
          const running = reading.get(key)
          if (running) return running
          if (!force && !due && now() - (readAt.get(key) ?? -Infinity) < FRESH) return undefined
          readAt.set(key, now())
          const show = (list: IssueList) => {
            shown.set(key, list)
            changed()
          }
          const done = ask(host, force, { kept: get(host, state), show })
            .then(
              (list) => {
                shown.set(key, list)
                keptOn(host).write(readKey(state), list)
              },
              () => {
                // What arrived before it stopped stays, no longer said to be on its way.
                const list = shown.get(key)
                if (list) shown.set(key, settledIssueList(list))
              },
            )
            .finally(() => {
              reading.delete(key)
              settled.add(key)
              changed()
            })
          reading.set(key, done)
          return done
        }),
      ).then(() => {})
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    version: () => version,
  }
}
