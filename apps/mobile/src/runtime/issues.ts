import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import {
  ISSUE_SEARCH_DEBOUNCE,
  issueSearchTerm,
  type IssueList,
  type IssuePageFilter,
  type IssueRow,
} from '@ramu/shared/issues'
import { issueLinkOf } from '@ramu/shared/browserLinks'
import { ISSUE_LIST_LIMIT, issuePagesKey, issuePagesOf, type IssuePages } from '@ramu/shared/issuePages'
import { followIssueList } from '@ramu/shared/listParts'
import { contentStorage } from '../storage'
import { issueLists, type IssueListState } from './issueLists'
import { issueInLists, searchIssue, type FoundIssue } from './issuePlace'
import { useLatestStore, useStore, type Store } from './store'

/** The hosts keep their own short cache; this only decides how often the phone asks them again. */
const EVERY = 120_000

const issues = issueLists(contentStorage)

/** Issues opened or found past the lists (a search, Load more, a link), for their page while the app runs. */
const opened = new Map<string, FoundIssue>()
const OPENED_KEPT = 50
const openedListeners = new Set<() => void>()
let openedVersion = 0

/** Keeps an issue's row for its page, which then draws at once. */
export function rememberIssue(row: IssueRow): void {
  opened.delete(row.issue.url)
  opened.set(row.issue.url, { row, at: Date.now() })
  if (opened.size > OPENED_KEPT) opened.delete(opened.keys().next().value!)
  openedVersion++
  for (const listener of openedListeners) listener()
}

/** The last answer below: an open page asks on every draw, and the lists can hold thousands of issues. */
let lastKept: { key: string; row: IssueRow | null } | null = null

/** The issue at `url` as this phone last read it, from a list or on its own. */
export function keptIssue(hosts: readonly string[], url: string): IssueRow | null {
  const asked = [issues.version(), openedVersion, url, ...hosts].join('\n')
  if (lastKept?.key !== asked) lastKept = { key: asked, row: readKept(hosts, url) }
  return lastKept.row
}

function readKept(hosts: readonly string[], url: string): IssueRow | null {
  const lists = hosts.flatMap((host) =>
    (['all', 'open', 'closed'] as const).flatMap((state) => {
      const list = issues.get(host, state)
      return list ? [{ host, list, at: issues.savedAt(host, state) ?? 0 }] : []
    }),
  )
  const listed = issueInLists(lists, url)
  const key = issueLinkOf(url)?.key
  const own =
    opened.get(url) ?? [...opened.values()].find(({ row }) => key && issueLinkOf(row.issue.url)?.key === key) ?? null
  // A host removed since has no page to read from.
  const kept = own && hosts.includes(own.row.host) ? own : null
  return (listed && kept ? (kept.at > listed.at ? kept : listed) : (listed ?? kept))?.row ?? null
}

/** Whether a host may have the issue: not one whose list says it has no such tracker. */
export function mayHaveIssue(host: string, url: string): boolean {
  const list = issues.get(host, 'open')
  const trackers = issueLinkOf(url)?.trackers ?? []
  return !list || list.trackers.some((tracker) => trackers.includes(tracker.kind))
}

/** Asks these hosts for the issue at `url`, and keeps what they say. */
export async function findIssue(
  store: Pick<Store, 'invoke'>,
  hosts: readonly string[],
  url: string,
): Promise<IssueRow | null> {
  const row = await searchIssue(hosts, (host, term) => store.invoke(host, 'issues.search', term, 'all', true), url)
  if (row) rememberIssue(row)
  return row
}

/**
 * One issue for its page: what this phone has of it at once, else asked of the online hosts. `look` asks them again,
 * such as after a pull to refresh.
 */
export function useIssueRow(url: string) {
  const store = useStore()
  const latest = useLatestStore()
  useSyncExternalStore(issues.subscribe, issues.version)
  useSyncExternalStore(
    (listener) => {
      openedListeners.add(listener)
      return () => void openedListeners.delete(listener)
    },
    () => openedVersion,
  )
  const online = store.computers
    .filter((pc) => pc.status === 'online')
    .map((pc) => pc.id)
    .join('\n')
  const row = keptIssue(
    store.computers.map((pc) => pc.id),
    url,
  )
  const [answer, setAnswer] = useState<{ url: string; error: string | null } | null>(null)
  const look = useCallback(async () => {
    const hosts = online.split('\n').filter((host) => host && mayHaveIssue(host, url))
    setAnswer(null)
    try {
      await findIssue(latest(), hosts, url)
      setAnswer({ url, error: null })
    } catch (error) {
      setAnswer({ url, error: error instanceof Error ? error.message : String(error) })
    }
  }, [online, url, latest])
  const wanted = !row && !!online
  useEffect(() => {
    if (wanted) void look()
  }, [wanted, look])
  const answered = answer?.url === url ? answer : null
  return {
    row,
    state: row
      ? ('shown' as const)
      : !online
        ? store.computers.some((pc) => pc.status === 'connecting' && !pc.again)
          ? ('loading' as const)
          : ('offline' as const)
        : !answered
          ? ('loading' as const)
          : answered.error
            ? ('failed' as const)
            : ('missing' as const),
    error: answered?.error ?? null,
    look,
  }
}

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
