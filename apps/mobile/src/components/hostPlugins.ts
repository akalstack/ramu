import { useEffect, useRef, useState } from 'react'
import { useStore, type Store } from '../runtime/store'

/**
 * What every reachable host's plugins offer (themes, languages), read again when a host's plugins change. One list per
 * host that answered; null until one does, so a host that cannot answer never clears what another offers.
 */
export function useFromHostPlugins<T>(read: (invoke: Store['invoke'], host: string) => Promise<T[]>): T[][] | null {
  const store = useStore()
  const runtime = useRef({ store, read })
  runtime.current = { store, read }
  const online = store.computers
    .filter((pc) => store.isOnline(pc.id))
    .map((pc) => pc.id)
    .join(',')
  const [lists, setLists] = useState<T[][] | null>(null)
  useEffect(() => {
    const hosts = online.split(',').filter(Boolean)
    if (!hosts.length) return
    let active = true
    const load = () =>
      void Promise.all(
        hosts.map((host) => runtime.current.read(runtime.current.store.invoke, host).catch(() => null)),
      ).then((found) => {
        const answered = found.filter((list): list is T[] => list !== null)
        if (active && answered.length) setLists(answered)
      })
    load()
    const stops = hosts.map((host) =>
      runtime.current.store.subscribe(host, (...[channel]) => {
        if (channel === 'plugins:changed') load()
      }),
    )
    return () => {
      active = false
      for (const stop of stops) stop()
    }
  }, [online])
  return lists
}
