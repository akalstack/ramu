import { useEffect } from 'react'
import { invokerFor, ramu } from '../ipc'
import { openAlert } from '../chat/openAlert'
import { useHostSelection } from './HostSelection'
import { publishedStore } from './workspace'
import { sectionOf } from '@ramu/shared/sections'

/**
 * Main-process destinations use the same host selection path as a sidebar click. A system notification's click is an
 * alert, opened the one way a toast or an inbox row opens it.
 */
export function HostNavigation() {
  const { select } = useHostSelection()
  useEffect(() => {
    const off = ramu.on('computers:navigate', ({ hostId, destination }) => {
      // A link names no place to open it in, so a thread opens in its home, Threads, rather than beside another list.
      if (destination.kind === 'task' && !destination.section) {
        const store = publishedStore(hostId)
        if (store?.tasks.some((task) => task.id === destination.taskId) && sectionOf(store.ui.sidebar) !== 'threads')
          store.setSidebar('projects')
      }
      if (destination.kind !== 'alert') return select(hostId, destination)
      const { kind: _kind, ...about } = destination
      openAlert(
        { host: hostId, ...about },
        { select, dismiss: (host, id) => void invokerFor(host)('notices.dismiss', id).catch(() => {}) },
      )
    })
    void ramu.invoke('computers.navigation.ready').catch(() => {})
    return off
  }, [select])
  return null
}
