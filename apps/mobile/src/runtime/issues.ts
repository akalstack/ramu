import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import type { IssueList, IssueState } from '@ramu/shared/issues'
import { useStore } from './store'

/** The hosts keep their own short cache; this only decides how often the phone asks them again. */
const EVERY = 120_000
/** Issues each host sends; the list is one page, filtered on the phone. */
const LIMIT = 200

/**
 * Every online host's issues for one state, read again every couple of minutes while the app is open. `reload` skips the
 * hosts' cache. A host too old to list issues, or unreachable, gives none.
 */
export function useHostIssues(state: IssueState | 'all') {
  const store = useStore()
  const online = store.computers
    .filter((pc) => pc.status === 'online')
    .map((pc) => pc.id)
    .join(',')
  const [lists, setLists] = useState<Record<string, IssueList>>({})
  const [loaded, setLoaded] = useState(false)
  const read = useCallback(
    async (force: boolean) => {
      const ids = online.split(',').filter(Boolean)
      await Promise.all(
        ids.map((id) =>
          store.invoke(id, 'issues.list', { state, limit: LIMIT }, force).then(
            (list) => setLists((all) => ({ ...all, [id]: list })),
            () => {},
          ),
        ),
      )
      setLoaded(true)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the online hosts and state; invoke is stable
    [online, state],
  )
  useEffect(() => {
    setLists({})
    setLoaded(false)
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
  const hosts = online.split(',').filter(Boolean)
  return {
    lists: hosts.flatMap((host) => (lists[host] ? [{ host, list: lists[host] }] : [])),
    loaded,
    reload: () => read(true),
  }
}

/** Whether any online host has a tracker connected, so Work shows its Issues segment. */
export function useIssuesAvailable(): boolean {
  return useHostIssues('open').lists.some(({ list }) => list.available)
}
