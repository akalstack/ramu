import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { createViewedList } from '@ramu/shared/review/viewed'
import { hostStorageFor } from '../hostStorage'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'

/** A review's Viewed ticks, kept by its host so the desktop and the phone show the same ones. */
export function useViewedFiles(id: string) {
  const { id: hostId, invoke } = useHost()
  const { on } = useHostRuntime()
  const list = useMemo(() => {
    const storage = hostStorageFor(hostId)
    const key = `ramu.review-viewed:${id}`
    return createViewedList(
      {
        read: () => invoke('reviews.viewed', id),
        write: (marks, viewed) => invoke('reviews.setViewed', id, marks, viewed),
      },
      {
        get: () => {
          try {
            const value = JSON.parse(storage.getItem(key) ?? '[]')
            return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
          } catch {
            return []
          }
        },
        set: (marks) => {
          try {
            if (marks.length) storage.setItem(key, JSON.stringify(marks))
            else storage.removeItem(key)
          } catch {}
        },
      },
    )
  }, [hostId, invoke, id])
  useEffect(() => {
    if (!id) return
    void list.load()
    return on('reviews:viewed', (change) => {
      if (change.id === id) void list.load()
    })
  }, [list, id, on])
  const viewedMarks = useSyncExternalStore(list.subscribe, list.marks, list.marks)
  return { viewedMarks, markViewed: (key: string, viewed: boolean) => void list.mark(key, viewed) }
}
