import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { ISSUE_SEARCH_DEBOUNCE, issueSearchTerm, type IssueList, type IssuePageFilter } from '@ramu/shared/issues'
import { ISSUE_LIST_LIMIT, issuePagesKey, issuePagesOf, type IssuePages } from '@ramu/shared/issuePages'
import { followIssueList } from '@ramu/shared/listParts'
import { contentStorage } from '../storage'
import { issueLists, type IssueListState } from './issueLists'
import { useLatestStore, useStore } from './store'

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
        (host, skipCache, arriving) => {
          const filter = { state, limit: ISSUE_LIST_LIMIT }
          return followIssueList({
            ...arriving,
            part: (after) => store.invoke(host, 'issues.listPart', filter, skipCache && after === null, after),
            whole: () => store.invoke(host, 'issues.list', filter, skipCache),
          })
        },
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
  const lists = store.computers.flatMap(
    (pc): { host: string; list: IssueList; stale: boolean; at: number | null }[] => {
      const list = issues.get(pc.id, state)
      return list
        ? [{ host: pc.id, list, stale: !onlineHosts.includes(pc.id), at: issues.savedAt(pc.id, state) ?? null }]
        : []
    },
  )
  return {
    lists,
    /** Trackers still being read, by name. */
    reading: [...new Set(lists.flatMap(({ list }) => list.reading?.map((tracker) => tracker.name) ?? []))],
    /** Trackers an older host holds only the first issues of; the others read on. */
    capped: [...new Set(lists.flatMap(({ list }) => (list.next === undefined ? (list.capped ?? []) : [])))],
    // Only a page with nothing kept waits; kept lists show while the hosts read again.
    loaded: lists.length > 0 || onlineHosts.every((host) => issues.settled(host, state)),
    /** Whether a paired host has a tracker connected, as last read for any state; kept while the hosts read again. */
    available: issues.available(store.computers.map((pc) => pc.id)) || lists.some(({ list }) => list.available),
    /** The hosts' lists as they are once read again. */
    reload: async () => {
      await read(true)
      return new Map(
        online.split(',').flatMap((host) => {
          const list = issues.get(host, state)
          return list ? [[host, list] as const] : []
        }),
      )
    },
  }
}

/**
 * What shows of the hosts' issues, and Load more, which reads the hosts' next ones below them. It starts from the
 * newest again when the state or a filter changes.
 */
export function useIssuePages(
  held: readonly { host: string; list: IssueList; stale: boolean }[],
  filterOf: (host: string, list: IssueList) => IssuePageFilter,
) {
  const runtime = useLatestStore()
  const key = issuePagesKey(held.map(({ host, list }) => [host, filterOf(host, list)] as const))
  const pages = useMemo(
    () => issuePagesOf((host, method, ...args) => runtime().invoke(host, method, ...args), key),
    [key, runtime],
  )
  useSyncExternalStore(pages.subscribe, pages.state)
  const entries = held.map(({ host, list, stale }) => ({ host, list, away: stale }))
  const { lists, more } = pages.view(entries)
  // A filter whose issues all lie further down reads on by itself, once.
  const looked = useRef<IssuePages | null>(null)
  const empty = more && !lists.some(({ list }) => list.issues.length || list.reading)
  useEffect(() => {
    if (!empty || looked.current === pages) return
    looked.current = pages
    void pages.more()
  }, [empty, pages])
  return {
    lists,
    more,
    loading: pages.loading,
    error: pages.error,
    loadMore: pages.more,
    /** Reads again what Load more had reached, once the lists were read again. */
    refresh: (fresh: ReadonlyMap<string, IssueList>) =>
      pages.refresh(entries.map((entry) => ({ ...entry, list: fresh.get(entry.host) ?? entry.list }))),
  }
}

interface SearchAnswer {
  list?: IssueList
  error?: unknown
}

/**
 * The online hosts' own search for what is typed, asked once typing pauses; each host's answer shows as it arrives.
 * `reload` asks them again past their cache.
 */
export function useIssueSearch(search: string, state: IssueListState) {
  const store = useStore()
  const term = issueSearchTerm(search)
  const online = store.computers
    .filter((pc) => pc.status === 'online')
    .map((pc) => pc.id)
    .join(',')
  const key = term ? `${state}\n${online}\n${term}` : ''
  const latest = useRef(key)
  latest.current = key
  const [answers, setAnswers] = useState<{ key: string; hosts: Record<string, SearchAnswer> }>({ key: '', hosts: {} })
  const ask = useCallback(
    async (force: boolean) => {
      if (!key) return
      await Promise.all(
        online
          .split(',')
          .filter(Boolean)
          .map(async (host) => {
            const answer: SearchAnswer = await store.invoke(host, 'issues.search', term, state, force).then(
              (list) => ({ list }),
              (error: unknown) => ({ error }),
            )
            // An answer for text since changed is not shown.
            if (latest.current !== key) return
            setAnswers((previous) => ({
              key,
              hosts: { ...(previous.key === key ? previous.hosts : {}), [host]: answer },
            }))
          }),
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds the term, state and hosts; invoke is stable
    [key],
  )
  useEffect(() => {
    const timer = setTimeout(() => void ask(false), ISSUE_SEARCH_DEBOUNCE)
    return () => clearTimeout(timer)
  }, [ask])
  const hosts = answers.key === key ? answers.hosts : {}
  return {
    answered: Object.entries(hosts).flatMap(([host, { list }]) => (list ? [{ host, list }] : [])),
    failed: Object.entries(hosts).flatMap(([host, { error }]) => (error === undefined ? [] : [{ host, error }])),
    searching: !!key && online.split(',').some((host) => host && !hosts[host]),
    reload: () => ask(true),
  }
}
