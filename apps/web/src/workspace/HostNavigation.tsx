import { useEffect } from 'react'
import { invokerFor, ramu } from '../ipc'
import { openAlert } from '../chat/openAlert'
import { useHostSelection } from './HostSelection'

/**
 * Main-process destinations use the same host selection path as a sidebar click. A system notification's click is an
 * alert, opened the one way a toast or an inbox row opens it.
 */
export function HostNavigation() {
  const { select } = useHostSelection()
  useEffect(() => {
    const off = ramu.on('computers:navigate', ({ hostId, destination }) => {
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
