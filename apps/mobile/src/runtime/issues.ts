import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import type { IssueList } from '@ramu/shared/issues'
import { contentStorage } from '../storage'
import { ISSUE_LIMIT, issueLists, type IssueListState } from './issueLists'
import { useStore } from './store'

/** The hosts keep their own short cache; this only decides how often the phone asks them again. */
const EVERY = 120_000

const issues = issueLists(contentStorage)

/**
 * Every paired host's issues for one state as this phone last read them, read again from the online hosts every couple
 * of minutes while the app is open. A host out of reach keeps its last list, marked stale. `reload` skips the hosts'
 * cache. A host too old to list issues, or unreachable, gives none until it answers.
 */
export function useHostIssues(state: IssueListState) {
  const store = useStore()
  useSyncExternalStore(issues.subscribe, issues.version)
  const online = store.computers
    .filter((pc) => pc.status === 'online')
    .map((pc) => pc.id)
    .join(',')
  const read = useCallback(
    (force: boolean) =>
      issues.read(
        online.split(',').filter(Boolean),
        state,
        (host, skipCache) => store.invoke(host, 'issues.list', { state, limit: ISSUE_LIMIT }, skipCache),
        force,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the online hosts and state; invoke is stable
    [online, state],
  )
  useEffect(() => {
    const look = () => {
      if (AppState.currentState === 'active') void read(false)
    }
    look()
    const timer = setInterval(look, EVERY)
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') look()
    })
    return () => {
      clearInterval(timer)
      sub.remove()
    }
  }, [read])
  const onlineHosts = online.split(',').filter(Boolean)
  const lists = store.computers.flatMap((pc): { host: string; list: IssueList; stale: boolean }[] => {
    const list = issues.get(pc.id, state)
    return list ? [{ host: pc.id, list, stale: !onlineHosts.includes(pc.id) }] : []
  })
  return {
    lists,
    // Only a page with nothing kept waits; kept lists show while the hosts read again.
    loaded: lists.length > 0 || onlineHosts.every((host) => issues.settled(host, state)),
    reload: () => read(true),
  }
}

/** Whether a paired host has a tracker connected, so Work shows its Issues segment; kept while the hosts read again. */
export function useIssuesAvailable(): boolean {
  const store = useStore()
  useHostIssues('open')
  return issues.available(store.computers.map((pc) => pc.id))
}
