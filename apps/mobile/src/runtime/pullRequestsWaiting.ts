import { createContext, createElement, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import type { RepositoryPullRequests } from '@ramu/shared/types'
import { mergedPullRequestRows, type MergedPullRequestRow } from '@ramu/shared/pullRequests'
import { listsWithReads, useReadRows } from './readRows'
import { useStore } from './store'

/** The hosts keep their own short cache; this only decides how often the counts ask them. */
const EVERY = 120_000

const Rows = createContext<MergedPullRequestRow[]>([])

/**
 * Reads every online host's open pull requests once for the whole tab bar, so the Work tab's badge and its Pull
 * requests chip count from one read instead of each polling on its own.
 */
export function PullRequestFeed({ children }: { children: ReactNode }) {
  const store = useStore()
  const online = store.computers
    .filter((pc) => pc.status === 'online')
    .map((pc) => pc.id)
    .join(',')
  const [lists, setLists] = useState<Record<string, { at: number; repositories: RepositoryPullRequests[] }>>({})
  const read = useReadRows()
  useEffect(() => {
    const ids = online.split(',').filter(Boolean)
    let cancelled = false
    const read = () => {
      if (AppState.currentState !== 'active') return
      const at = Date.now()
      for (const id of ids)
        void store.invoke(id, 'forge.allPullRequests', false, false).then(
          (repositories) => {
            if (cancelled) return
            setLists((all) => ({ ...all, [id]: { at, repositories } }))
          },
          () => {
            // An older or unreachable host shows no count rather than a wrong one.
          },
        )
    }
    read()
    const timer = setInterval(read, EVERY)
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') read()
    })
    return () => {
      cancelled = true
      clearInterval(timer)
      sub.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the online hosts; the store's invoke is stable
  }, [online])
  // A pull request whose repository several hosts have counts once.
  const rows = useMemo(
    () =>
      mergedPullRequestRows(
        online
          .split(',')
          .filter(Boolean)
          .map((host) => {
            const list = lists[host]
            return { host, repositories: list ? listsWithReads(list.repositories, read, host, list.at) : [] }
          }),
      ),
    [online, lists, read],
  )
  return createElement(Rows.Provider, { value: rows }, children)
}

/** The open pull requests the tab bar last read, across every online host. */
export const useOpenPullRequestRows = () => useContext(Rows)
