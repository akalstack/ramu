import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { HostDestination } from '@ramu/shared/hostOverview'
import { ownHostId } from '../hosts'
import { invokerFor } from '../ipc'
import { threadListOptions } from '@ramu/shared/doneThreads'
import { OtherHostThreads } from '../navigation/otherHostThreads'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { useComputers } from './computers'
import { applyDestination, needsRefresh, routeSelection } from './selectionRoute'
import { hasOfflineCopy, openWithoutCopy } from './offlineCopy'
import { publishedStore, publishedTasks, requestHostStore, subscribePublished } from './workspace'
import { setHostSwitch } from './hostOnScreen'
import { chatWork } from '../work/chatWork'
import { closeOverlays } from './navigateEvent'
import { stableContext } from '../lib/stableContext'

interface HostSelection {
  /** The host whose store is on screen. */
  activeHost: string
  /** Opens a thread, project or page on a host: in the existing shell. */
  select(host: string, destination: HostDestination): void
}

const Context = stableContext<HostSelection | null>('HostSelection', null)

export function useHostSelection(): HostSelection {
  const selection = useContext(Context)
  if (!selection) throw new Error('HostSelectionProvider missing')
  return selection
}

/** A host store that has not loaded this long after being selected is given up on (it went offline meanwhile). */
const SWITCH_TIMEOUT_MS = 15_000

/**
 * Holds the selection's host and applies destinations to the store that owns them. Renders `children` with the host
 * on screen, which `WorkspaceProvider` takes as `activeHost`. Each host retains its workspace store while another comes on screen.
 */
export function HostSelectionProvider({ children }: { children: (activeHost: string) => ReactNode }) {
  const own = ownHostId()
  const computers = useComputers()
  const [activeHost, setActiveHost] = useState(own)
  // A forgotten host stops being active immediately on the same render instead of waiting an effect turn.
  const effectiveActiveHost =
    activeHost !== own && computers && !computers.computers.some((computer) => computer.id === activeHost)
      ? own
      : activeHost
  const [pending, setPending] = useState<{
    seq: number
    host: string
    destination: HostDestination
    refreshed: boolean
    /** Whether that refresh worked; absent before one was needed. */
    read?: boolean
  } | null>(null)
  const early = useRef<{ host: string; destination: HostDestination } | null>(null)
  const sequence = useRef(0)
  const refreshing = useRef<number | null>(null)
  const latest = useRef({ activeHost: effectiveActiveHost, computers })
  latest.current = { activeHost: effectiveActiveHost, computers }

  const select = useCallback((host: string, destination: HostDestination) => {
    if (destination.kind !== 'host') closeOverlays()
    const current = latest.current
    const status = current.computers?.computers.find((computer) => computer.id === host)?.status ?? null
    const route = routeSelection({
      host,
      active: current.activeHost,
      ready: !!current.computers,
      status,
      offlineCopy: hasOfflineCopy(host),
      newThread: destination.kind === 'new',
    })
    if (route === 'pending') {
      early.current = { host, destination }
      return
    }
    if (route === 'unavailable') {
      notifyError(
        t('{name} is not reachable right now.', {
          name: current.computers?.computers.find((computer) => computer.id === host)?.name ?? host,
        }),
        t('Hosts'),
      )
      return
    }
    if (route === 'switch') {
      if (status !== 'connected') openWithoutCopy(host)
      requestHostStore(host)
      // A host that is away is mounted only once it is on screen, where its store loads from this device's copy.
      // Until then the shell keeps showing the host it had.
      if (status !== 'connected') setActiveHost(host)
    }
    // Decided when the store is available, not here: on a first switch it has not loaded yet.
    setPending({ seq: ++sequence.current, host, destination, refreshed: false })
  }, [])

  useEffect(() => {
    setHostSwitch((host) => select(host, { kind: 'host' }))
    return () => setHostSwitch(null)
  }, [select])

  // A startup notification can precede the first host-list response. Retain its destination until routing is known.
  useEffect(() => {
    if (!computers || !early.current) return
    const next = early.current
    early.current = null
    select(next.host, next.destination)
  }, [computers, select])

  // Re-run when the selected host's store loads or changes, so a destination waits for it.
  const target = useSyncExternalStore(subscribePublished, () => (pending ? publishedStore(pending.host) : null))
  useEffect(() => {
    if (!pending) return
    // Read at run time: the store published in this commit's layout effects is newer than the render's snapshot.
    const store = publishedStore(pending.host)
    if (!store) return
    if (!pending.refreshed && !needsRefresh(pending.destination, store)) {
      // Lists may be behind; the store on screen catches up without holding the switch.
      if (['task', 'alert', 'project'].includes(pending.destination.kind)) void store.refresh().catch(() => {})
    } else if (!pending.refreshed) {
      if (refreshing.current === pending.seq) return
      refreshing.current = pending.seq
      const seq = pending.seq
      void store
        .refresh()
        .then(
          () => true,
          () => false,
        )
        .then((read) =>
          setPending((current) => (current?.seq === seq ? { ...current, refreshed: true, read } : current)),
        )
      return
    }
    setPending(null)
    const { destination } = pending
    // A thread of a chat on another host opens beside that chat, whose host its store puts on screen instead.
    const chat =
      (destination.kind === 'task' && !destination.full) || destination.kind === 'alert'
        ? chatWork(publishedTasks()).chatOf(pending.host, destination.taskId)
        : null
    if (pending.host !== effectiveActiveHost && (chat?.host ?? pending.host) === pending.host)
      setActiveHost(pending.host)
    if (applyDestination(store, pending.destination)) return
    // Its host's threads could not be read, so nothing says it is gone.
    if (pending.read === false) {
      const name = latest.current.computers?.computers.find((computer) => computer.id === pending.host)?.name
      notifyError(t('{name} is not reachable right now.', { name: name ?? pending.host }), t('Hosts'))
    } else notifyError(t('Thread not found'))
  }, [pending, target, effectiveActiveHost])

  // Switching to a host whose store never loads (it went offline) gives up instead of waiting forever.
  useEffect(() => {
    if (!pending || pending.host === effectiveActiveHost) return
    const seq = pending.seq
    const timer = setTimeout(() => {
      setPending((current) => (current?.seq === seq ? null : current))
      const name = latest.current.computers?.computers.find((computer) => computer.id === pending.host)?.name
      notifyError(t('{name} is not reachable right now.', { name: name ?? pending.host }), t('Hosts'))
    }, SWITCH_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [pending, effectiveActiveHost])

  // A host that is forgotten cannot stay on screen or hold a pending switch.
  useEffect(() => {
    if (!computers) return
    if (activeHost !== own && !computers.computers.some((computer) => computer.id === activeHost)) setActiveHost(own)
    if (pending && pending.host !== own && !computers.computers.some((computer) => computer.id === pending.host))
      setPending(null)
  }, [computers, activeHost, own, pending])

  const value = useMemo(() => ({ activeHost: effectiveActiveHost, select }), [effectiveActiveHost, select])
  const otherHosts = useCallback(
    (current: string) => ({
      hosts: (computers?.computers ?? [])
        .filter((computer) => computer.id !== current && computer.status !== 'rejected')
        .map((computer) => ({ id: computer.id, reachable: computer.status === 'connected' })),
      has: async (host: string, taskId: string) => {
        const listed = await invokerFor(host)('tasks.list', { ...threadListOptions([taskId]), recentDone: 0 })
        return listed.some((task) => task.id === taskId)
      },
      open: (host: string, taskId: string) => select(host, { kind: 'task', taskId }),
    }),
    [computers, select],
  )
  return (
    <Context.Provider value={value}>
      <OtherHostThreads.Provider value={otherHosts}>{children(effectiveActiveHost)}</OtherHostThreads.Provider>
    </Context.Provider>
  )
}
