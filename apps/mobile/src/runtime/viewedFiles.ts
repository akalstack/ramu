import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { createViewedList } from '@ramu/shared/review/viewed'
import { useStore } from './store'

/** A review's Viewed ticks, kept by its host so the phone and the desktop show the same ones. */
export function useViewedFiles(computerId: string | undefined, listId: string) {
  const store = useStore()
  const latest = useRef(store)
  latest.current = store
  const list = useMemo(() => {
    const key = `review-viewed:${computerId}:${listId}`
    return createViewedList(
      {
        read: async () => latest.current.invoke(computerId!, 'reviews.viewed', listId),
        write: async (marks, viewed) => latest.current.invoke(computerId!, 'reviews.setViewed', listId, marks, viewed),
      },
      {
        get: () => {
          try {
            const value = JSON.parse(latest.current.drafts[key] ?? '[]')
            return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
          } catch {
            return []
          }
        },
        set: (marks) => latest.current.setDraft(key, marks.length ? JSON.stringify(marks) : ''),
      },
    )
  }, [computerId, listId])
  useEffect(() => {
    if (!computerId || !listId) return
    void list.load()
    return latest.current.subscribe(computerId, (channel, payload) => {
      if (
        channel === 'background:connection' ||
        (channel === 'reviews:viewed' && (payload as { id: string }).id === listId)
      )
        void list.load()
    })
  }, [list, computerId, listId])
  const viewedMarks = useSyncExternalStore(list.subscribe, list.marks, list.marks)
  return { viewedMarks, markViewed: (key: string, viewed: boolean) => void list.mark(key, viewed) }
}
