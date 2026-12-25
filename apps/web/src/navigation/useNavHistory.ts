// Back and Forward through what this window showed: the mouse's side buttons, ⌘[ and ⌘], and a three-finger swipe.
import { useEffect, useRef, useState } from 'react'
import type { HostDestination } from '@ramu/shared/hostOverview'
import { sectionOf } from '@ramu/shared/sections'
import { ramu } from '../ipc'
import { publishedStore, type WorkspaceApi } from '../workspace/workspace'
import { composesOnHome, isProjectCtx } from '../workspace/workspaceModel'
import { createNavHistory, type NavLocation } from './history'

/** One window, one history: every host's places in the order they were shown. */
const history = createNavHistory()

/** Where another host's store opens a location; the section is set on it as well once it is there. */
function destinationOf(location: NavLocation): HostDestination {
  if (location.taskId && isProjectCtx(location.taskId))
    return { kind: 'project', projectId: location.taskId.slice('project:'.length) }
  if (location.taskId) return { kind: 'task', taskId: location.taskId, full: true }
  if (location.composing) return { kind: 'new', projectId: location.composing }
  return location.sidebar === 'needs-you' ? { kind: 'needs-you' } : { kind: 'host' }
}

/** The thread to put in the center: a page such as Pull requests leaves the one Threads returns to as it is. */
const threadOf = (location: NavLocation) => (sectionOf(location.sidebar) === 'threads' ? location.taskId : undefined)

/** Records `location` whenever it changes, and returns Back and Forward. */
export function useNavHistory({
  ws,
  location,
  select,
}: {
  ws: WorkspaceApi
  location: NavLocation
  select: (host: string, destination: HostDestination) => void
}): { back(): void; forward(): void; backOr(fallback: () => void): void; canBack: boolean; canForward: boolean } {
  const { host, sidebar, taskId, composing = null } = location
  const [can, setCan] = useState({ back: false, forward: false })

  const latest = useRef({ ws, host, select })
  latest.current = { ws, host, select }
  const travel = useRef({
    // A thread deleted since is skipped (an archived one still opens, read-only); another host's is checked once that host is on screen.
    usable: (entry: NavLocation) => {
      const { ws: store, host: shown } = latest.current
      if (entry.host !== shown || !entry.taskId) return true
      return store.ui.openTaskIds.includes(entry.taskId) || store.tasks.some((task) => task.id === entry.taskId)
    },
    go: (entry: NavLocation | null) => {
      if (!entry) return
      setCan({
        back: history.can(-1, travel.current.usable),
        forward: history.can(1, travel.current.usable),
      })
      const { ws: store, host: shown, select: open } = latest.current
      if (entry.host === shown) {
        const { composing } = entry
        // New thread comes back in the project it was starting in, while that project exists.
        if (composing && (composesOnHome(composing) || store.projects.some((project) => project.id === composing)))
          return store.newTask(composing)
        return store.showSection(entry.sidebar, threadOf(entry))
      }
      open(entry.host, destinationOf(entry))
      // The section alone: a workspace tool set here would open in the thread that host showed last.
      publishedStore(entry.host)?.showSection(
        entry.sidebar,
        entry.taskId || entry.composing ? undefined : threadOf(entry),
      )
    },
    back: () => travel.current.go(history.back(travel.current.usable)),
    forward: () => travel.current.go(history.forward(travel.current.usable)),
  })

  useEffect(() => {
    history.record({ host, sidebar, taskId, composing })
    setCan({ back: history.can(-1, travel.current.usable), forward: history.can(1, travel.current.usable) })
  }, [host, sidebar, taskId, composing])

  useEffect(() => {
    const { back, forward } = travel.current
    // Buttons 3 and 4 are a mouse's side buttons: Back and Forward, as in a browser.
    const onMouse = (event: MouseEvent) => {
      if (event.button === 3) back()
      else if (event.button === 4) forward()
    }
    window.addEventListener('mouseup', onMouse)
    const off = ramu.on('navigate:history', ({ direction }) => (direction === 'back' ? back() : forward()))
    return () => {
      window.removeEventListener('mouseup', onMouse)
      off()
    }
  }, [])
  return {
    canBack: can.back,
    canForward: can.forward,
    back: () => travel.current.back(),
    forward: () => travel.current.forward(),
    // Back, or `fallback` when this window has nothing to go back to.
    backOr: (fallback) => {
      const entry = history.back(travel.current.usable)
      if (entry) travel.current.go(entry)
      else fallback()
    },
  }
}
