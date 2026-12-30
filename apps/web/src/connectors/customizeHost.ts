import { useCallback, useEffect, useState } from 'react'
import { deviceStorage } from '../deviceStorage'
import { ownHostId } from '../hosts'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import type { ToolSettingsTarget } from './openToolSettings'

const CHOSEN_KEY = 'ramu.customize.host'
/** What is kept, and given to a picker as '', when every host is chosen. */
const EVERY_HOST = 'every'
/** Offers All hosts in the picker. Off until the list can also change what it shows. */
const EVERY_HOST_KEY = 'ramu.customize.allHosts'

/**
 * The host Customize shows, which is its own: a link's host while the person stays on it, else the one last chosen
 * here, else the one that was on screen as Customize first opened. Nothing else in the window follows it. With several
 * hosts the choice may be all of them; `host` is then the one a link or a single-host page falls back to.
 */
export function useCustomizeHost(target: ToolSettingsTarget | null, active: boolean) {
  const state = useComputers()
  const { activeHost } = useHostSelection()
  const [first] = useState(activeHost)
  const [chosen, setChosen] = useState(() => deviceStorage.getItem(CHOSEN_KEY))
  const [linked, setLinked] = useState<{ from: ToolSettingsTarget; host: string } | null>(null)
  // Taken while rendering: in an effect, the page of the host before would answer the link first.
  if (target?.host && linked?.from !== target) setLinked({ from: target, host: target.host })
  useEffect(() => {
    if (!active) setLinked(null)
  }, [active])
  const choose = useCallback((picked: string) => {
    const host = picked || EVERY_HOST
    deviceStorage.setItem(CHOSEN_KEY, host)
    setChosen(host)
    setLinked(null)
  }, [])
  const hosts = (state?.computers ?? [])
    .filter((computer) => computer.status !== 'rejected')
    .map(({ id, name, status }) => ({ id, name, status }))
  // A host that was forgotten since cannot be shown; before the list is read, any may still be there.
  const known = (host: string | null | undefined): host is string =>
    !!host && (!state || hosts.some((computer) => computer.id === host))
  const host = [linked?.host, chosen, first, activeHost].find(known) ?? ownHostId()
  const offersEvery = hosts.length > 1 && deviceStorage.getItem(EVERY_HOST_KEY) === 'on'
  const every = offersEvery && !linked && chosen === EVERY_HOST
  return { host, hosts, offersEvery, every, choose }
}
