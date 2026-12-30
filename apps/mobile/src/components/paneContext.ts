import { createContext, use, useCallback } from 'react'
import { useRouter } from 'expo-router'
import { threadRoute, type ThreadOrigin as Origin } from '../runtime/splitLayout'
import type { ThreadViewer } from '../runtime/actionPlace'
import { useLatestStore } from '../runtime/store'

/** Rows in the list beside an open thread open threads in place, and the open one is marked. */
export const ThreadPicker = createContext<{ openId: string; open(id: string): void } | null>(null)
/** A screen drawn in the pane beside the list draws its own header, since the native bar would span both panes. */
export const DetailPane = createContext(false)
/**
 * The list a thread is opened from. On a wide window the thread shows beside that same list, so a thread opened from
 * Needs you keeps the Needs you beside it rather than switching to the thread list.
 */
export const ThreadOrigin = createContext<Origin>('threads')

export const useThreadPicker = () => use(ThreadPicker)
export const useInDetailPane = () => use(DetailPane)

/**
 * Opens a thread in place beside the list it was picked from, or as its own screen remembering that list. A viewer to
 * bring up with it (a question's sign-in tab) needs the thread's own screen, since the pane beside the list takes no
 * link parameters.
 */
export function useOpenThread() {
  const router = useRouter()
  const picker = use(ThreadPicker)
  const origin = use(ThreadOrigin)
  const store = useLatestStore()
  return useCallback(
    (id: string, view?: { viewer: ThreadViewer; tabId?: string }) => {
      store().openingThread(id)
      if (!view && picker) return picker.open(id)
      const route = threadRoute(id, origin)
      if (!view) return router.push(route)
      router.push({
        ...route,
        params: { ...route.params, view: view.viewer, ...(view.tabId ? { tab: view.tabId } : {}) },
      })
    },
    [picker, origin, router, store],
  )
}
