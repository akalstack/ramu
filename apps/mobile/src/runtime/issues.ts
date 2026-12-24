import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import {
  ISSUE_PAGE_MAX,
  ISSUE_SEARCH_DEBOUNCE,
  issueListLimit,
  issueSearchTerm,
  type IssueList,
} from '@ramu/shared/issues'
import { followIssueList } from '@ramu/shared/listParts'
import { contentStorage } from '../storage'
import { ISSUE_LIMIT, issueLists, type IssueListState } from './issueLists'
import { useStore } from './store'

/** The hosts keep their own short cache; this only decides how often the phone asks them again. */
const EVERY = 120_000

const issues = issueLists(contentStorage)
/** Pages Load more reached per state while the app runs; every read of that state asks for them all. */
const pages = new Map<IssueListState, number>()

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
  const [loadingMore, setLoadingMore] = useState(false)
  const read = useCallback(
    (force: boolean, due = false) =>
      issues.read(
        online.split(',').filter(Boolean),
        state,
        (host, skipCache, arriving) => {
          const filter = { state, limit: issueListLimit(ISSUE_LIMIT, pages.get(state) ?? 1) }
          return followIssueList({
            ...arriving,
            part: (after) => store.invoke(host, 'issues.listPart', filter, skipCache && after === null, after),
            whole: () => store.invoke(host, 'issues.list', filter, skipCache),
          })
        },
        force,
        due,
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
  const limit = issueListLimit(ISSUE_LIMIT, pages.get(state) ?? 1)
  return {
    lists,
    /** Whether a host has issues past what it sent: Load more asks every host for a larger page. */
    more: limit < ISSUE_PAGE_MAX && lists.some(({ list, stale }) => !stale && list.more),
    loadingMore,
    /** Trackers still being read, by name. */
    reading: [...new Set(lists.flatMap(({ list }) => list.reading?.map((tracker) => tracker.name) ?? []))],
    /** Trackers whose lists hold only their first issues. */
    capped: [...new Set(lists.flatMap(({ list }) => list.capped ?? []))],
    loadMore: async () => {
      pages.set(state, (pages.get(state) ?? 1) + 1)
      setLoadingMore(true)
      try {
        await read(false, true)
      } finally {
        setLoadingMore(false)
      }
    },
    // Only a page with nothing kept waits; kept lists show while the hosts read again.
    loaded: lists.length > 0 || onlineHosts.every((host) => issues.settled(host, state)),
    /** Whether a paired host has a tracker connected, as last read for any state; kept while the hosts read again. */
    available: issues.available(store.computers.map((pc) => pc.id)) || lists.some(({ list }) => list.available),
    reload: () => read(true),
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
