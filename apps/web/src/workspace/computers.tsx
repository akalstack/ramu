import { cn } from 'cn'
import { ChevronsUpDown, Network, Settings2, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { useMemo, useSyncExternalStore, type ReactNode } from 'react'
import type { Computer, ComputerStatus, Computers } from '@ramu/shared/types'
import { Menu, type MenuEntry } from '../Menu'
import { DeviceIcon } from '@/components/device-icon'
import { routeName } from '@ramu/shared/networkLabel'
import { invoke, ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { t, useLanguage } from '../i18n'
import { ownHostId } from '../hosts'
import { removeHostData } from '../dataQueries'
import { useRestartingHosts } from './restartingHosts'
import { useSyncingHosts } from './hostSync'
import { useHostWork, type HostWork } from './hostWork'
import { connectionState, type ConnectionState } from '@ramu/shared/connection'

let computerState: Computers | null = null
let started = false,
  revision = 0
const listeners = new Set<() => void>()
const publishComputers = (value: Computers) => {
  const previous = computerState
  revision++
  computerState = value
  if (previous) {
    const kept = new Set(value.computers.map((computer) => computer.id))
    for (const computer of previous.computers) if (!kept.has(computer.id)) removeHostData(computer.id)
  }
  for (const listener of listeners) listener()
}
function subscribeComputers(listener: () => void) {
  listeners.add(listener)
  if (!started) {
    started = true
    const request = revision
    ramu.on('computers:changed', publishComputers)
    void invoke('computers.list').then(
      (value) => {
        // The preload learns its host from a command-line argument; flag a mismatch, since keys and storage depend on it.
        if (value.current !== ramu.hostId) console.warn(`Window host ${ramu.hostId} differs from ${value.current}`)
        if (request === revision) publishComputers(value)
      },
      () => {},
    )
  }
  return () => {
    listeners.delete(listener)
  }
}
/** Resolves once `hostId` can be reached: true, or false when it still can't after `withinMs`. */
export function hostReachable(hostId: string, withinMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (reachable: boolean) => {
      clearTimeout(timer)
      stop()
      resolve(reachable)
    }
    const look = () => {
      const host = computerState?.computers.find((computer) => computer.id === hostId)
      if (!computerState || host?.status === 'connected') done(true)
    }
    const timer = setTimeout(() => done(false), withinMs)
    const stop = subscribeComputers(look)
    // Not before a moment has passed: a dropped connection is noticed a little after the call that failed on it.
    setTimeout(look, Math.min(1000, withinMs))
  })
}

/** One shared computer snapshot per renderer, regardless of how many components display it. */
export function useComputers(): Computers | null {
  return useSyncExternalStore(subscribeComputers, () => computerState)
}

/** A host a page lists, with what the page shows of it. */
export interface ScopedHost {
  id: string
  name: string
  status: ComputerStatus
  again?: boolean
}

/**
 * The hosts a page that lists every host's items shows: the sidebar's host filter applies as it does to threads. A
 * rejected pairing is left out. Before the host list loads, only this window's own host.
 */
export function useScopedHosts(): ScopedHost[] {
  const state = useComputers()
  return useMemo(() => {
    if (!state) return [{ id: ownHostId(), name: '', status: 'connected' }]
    return state.computers
      .filter((computer) => computer.status !== 'rejected' && (!state.scope || computer.id === state.scope))
      .map(({ id, name, status, again }) => ({ id, name, status, again }))
  }, [state])
}

const STATE_LABEL: Record<ConnectionState, string> = {
  current: 'Connected',
  synchronizing: 'Syncing…',
  connecting: 'Connecting…',
  disconnected: 'Offline',
  paused: 'Paused',
  rejected: 'Pair again',
  hostOutdated: 'Runs an older Ramu',
  appOutdated: 'Update Ramu to connect',
  keyMissing: 'Needs its encryption key',
}

/** `syncing`: the host is connected and this window is still reading what changed while it was away. */
export const statusText = (status: ComputerStatus, restarting = false, syncing = false) =>
  restarting && status !== 'connected' ? t('Restarting…') : t(STATE_LABEL[connectionState(status, !syncing)])

export function StatusDot({ status, className = '' }: { status: ComputerStatus; className?: string }) {
  return (
    <span
      aria-hidden
      className={`size-1.5 flex-none rounded-full ${status === 'connected' ? 'bg-(--ok)' : status === 'rejected' ? 'bg-bad' : status === 'hostOutdated' || status === 'appOutdated' || status === 'keyMissing' ? 'bg-need' : 'bg-muted-foreground'} ${status === 'connecting' ? 'animate-pulse' : ''} ${className}`}
    />
  )
}

/** Still being connected to, and not known to be away: what counts the hosts that answer waits for it. */
export const connectingNow = (computer: Pick<Computer, 'status' | 'again'>) =>
  computer.status === 'connecting' && !computer.again

export const needsYouText = (count: number) =>
  count ? t(count === 1 ? '1 needs you' : '{0} need you', { 0: count }) : ''

/** What is going on over there, in the fewest words. */
export function activityText(
  computer: Pick<Computer, 'status' | 'needsInput' | 'waiting'>,
  work: HostWork,
  restarting = false,
  syncing = false,
): string {
  if (computer.status !== 'connected')
    return computer.status === 'offline' && computer.waiting === 'network'
      ? t('Waiting for network')
      : statusText(computer.status, restarting)
  const parts = [
    syncing ? t('Syncing…') : '',
    needsYouText(computer.needsInput),
    work.working ? t('{0} working', { 0: work.working }) : '',
    work.waiting ? t('{0} waiting', { 0: work.waiting }) : '',
  ]
  return parts.filter(Boolean).join(' · ')
}

/** How this device reaches a host right now, as "via LAN", "via VPN" and so on; empty for this computer. */
export function hostRoute(computer: Pick<Computer, 'local' | 'url' | 'ssh' | 'status'>): string {
  if (computer.local || computer.status !== 'connected') return ''
  const route = routeName(computer.url, computer.ssh)
  return route ? t('via {0}', { 0: t(route) }) : ''
}

/** The shared browsing filter is independent of the computer running the active chat. */
/** Shows every host's threads (null) or one host's, the host filter of the thread list and of Needs you. */
export const setHostScope = (id: string | null) =>
  void invoke('computers.scope', id)
    .then(publishComputers)
    .catch((error) => notifyError(errorText(error), t('Hosts')))

/**
 * The host filter, drawn as one of the thread list's filter chips (`chip` styles its trigger, `chosen` the chip while a
 * host is picked). Shown only with more than one host.
 */
export function ComputerSwitcher({ chip, chosen }: { chip: string; chosen: string }) {
  useLanguage()
  const state = useComputers()
  const restarting = useRestartingHosts()
  const syncing = useSyncingHosts()
  const work = useHostWork(state?.computers ?? [])
  if (!state || state.computers.length < 2) return null
  const selected = state.computers.find((computer) => computer.id === state.scope)
  const select = setHostScope
  const connected = state.computers.filter((computer) => computer.status === 'connected').length
  // Two lines per host: who it is, then how it is doing. Pausing a connection is in Manage hosts, not in a filter.
  const row = (icon: ReactNode, title: string, detail: ReactNode) => (
    <span className="flex w-full min-w-0 items-center gap-2.5 py-0.5">
      <span className="flex size-7 flex-none items-center justify-center rounded-(--radius-s) bg-fill text-muted-foreground">
        {icon}
      </span>
      <span className="flex min-w-0 grow flex-col">
        <span className="truncate text-control text-foreground">{title}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">{detail}</span>
      </span>
    </span>
  )
  const items: MenuEntry[] = [
    { key: 'heading', heading: t('Show from') },
    {
      key: 'all',
      selected: !selected,
      label: row(
        <Network size={15} />,
        t('All hosts'),
        t('{0} connected · {1} hosts', { 0: connected, 1: state.computers.length }),
      ),
      onSelect: () => select(null),
    },
    ...state.computers.map((computer): MenuEntry => ({
      key: computer.id,
      selected: computer.id === selected?.id,
      title: computer.url ?? undefined,
      onSelect: () => select(computer.id),
      label: row(
        <DeviceIcon name={computer.name} size={15} />,
        computer.name,
        <>
          <StatusDot status={computer.status} />
          <span className="truncate">
            {[
              activityText(computer, work(computer.id), restarting.has(computer.id), syncing.has(computer.id)) ||
                statusText(computer.status, restarting.has(computer.id)),
              hostRoute(computer),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </>,
      ),
    })),
    { key: 'separator', separator: true },
    {
      key: 'manage',
      label: (
        <>
          <Settings2 />
          {t('Manage hosts…')}
        </>
      ),
      onSelect: () => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'remote' } })),
    },
  ]
  return (
    <div className="flex min-w-0 items-center [-webkit-app-region:no-drag]">
      <Menu
        standard
        label={t('Filter hosts')}
        align="start"
        items={items}
        menuClassName="min-w-[280px]"
        className={cn('computer-switcher', chip, selected && chosen)}
        icon={
          <>
            <Network size={13} className="flex-none" />
            <span className="min-w-0 grow truncate text-left">{selected?.name ?? t('All hosts')}</span>
            {selected ? (
              <StatusDot status={selected.status} />
            ) : (
              // Every host on one list: say at a glance when one of them is away, since its rows may be out of date.
              // Not in the seconds they are still being connected to.
              connected < state.computers.length &&
              !state.computers.some(connectingNow) && (
                <span className="flex-none text-caption tabular-nums text-need">
                  {connected}/{state.computers.length}
                </span>
              )
            )}
            {!selected && <ChevronsUpDown size={12} className="flex-none text-muted-foreground" />}
          </>
        }
      />
      {selected && (
        // One click back to every host, without opening the menu again.
        <Button
          variant="ghost"
          size="icon-xs"
          className="-ml-1 flex-none"
          aria-label={t('Show all hosts')}
          onClick={() => select(null)}
        >
          <X size={12} />
        </Button>
      )}
    </div>
  )
}
