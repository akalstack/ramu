import { SCROLL_IN_MARGIN } from '@/components/scroll-in-margin'
import type { ReactNode } from 'react'
import { WifiOff } from '@/icons'
import {
  OFFLINE_LISTS_NOTE,
  offlineNotice,
  savedListText,
  type OfflineHost,
  type SavedList,
} from '@ramu/shared/offlineHosts'
import { Button } from '@/components/desktop-button'
import { DeviceIcon } from '@/components/device-icon'
import { PAGE_EMPTY_CLASS } from '@/components/page-tabs'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { ownHostId } from '../hosts'
import { t, useLanguage } from '../i18n'
import { invoke } from '../ipc'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { useMinuteTick } from '../pages/RefreshStatus'
import { statusText, type ScopedHost } from '../workspace/computers'

type Host = ScopedHost & Pick<OfflineHost, 'saved'>

const retry = (id: string) =>
  void invoke('computers.retry', id).catch((error) => notifyError(errorText(error), t('Hosts')))

/** Keeps only the hosts that are offline, with what the page kept of each. */
const offlineOf = (
  hosts: readonly ScopedHost[],
  away: ReadonlySet<string>,
  saved: (host: string) => SavedList | null,
) => hosts.flatMap((host): Host[] => (away.has(host.id) ? [{ ...host, saved: saved(host.id) }] : []))

interface OfflineHostsProps {
  /** Every host the page lists. */
  hosts: readonly ScopedHost[]
  /** Which of them are offline (`useAwayHosts`). */
  away: ReadonlySet<string>
  /** What the page still shows of a host, and when it was read. */
  saved: (host: string) => SavedList | null
}

/**
 * The one line above a list for hosts that are offline, however many there are; it opens to each of them, when this
 * page was last read from it and Try again. Its room stays while another host could drop, so the list never moves.
 */
export function OfflineHostsLine({
  hosts,
  away,
  saved,
  note,
}: OfflineHostsProps & {
  /** What being offline means on this page, when the shared explanation leaves something out. */
  note?: string
}) {
  useLanguage()
  useMinuteTick()
  const own = ownHostId()
  if (!hosts.some((host) => host.id !== own) && !away.size) return null
  const offline = offlineOf(hosts, away, saved)
  const notice = offlineNotice(offline, hosts.length, t)
  return (
    <div role="status" className="flex h-6 min-w-0 flex-none items-center">
      {notice?.kind === 'line' && (
        <Popover>
          <PopoverTrigger
            render={<Button variant="ghost" size="xs" className="max-w-full min-w-0 shrink text-muted-foreground" />}
          >
            <WifiOff size={12} className="flex-none" aria-hidden="true" />
            <span className="min-w-0 truncate" title={notice.text}>
              {notice.text}
            </span>
            {notice.when && <span className="flex-none font-normal tabular-nums">· {notice.when}</span>}
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[min(340px,calc(100vw-16px))] gap-2 p-3">
            <PopoverTitle className="m-0 text-control">{t('Offline hosts')}</PopoverTitle>
            <p className="m-0 text-caption text-muted-foreground">
              {[t(OFFLINE_LISTS_NOTE), note].filter(Boolean).join(' ')}
            </p>
            <ul className={`m-0 flex max-h-64 list-none flex-col gap-1 overflow-y-auto p-0 ${SCROLL_IN_MARGIN}`}>
              {offline.map((host) => (
                <OfflineHostRow key={host.id} host={host} />
              ))}
            </ul>
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 self-start"
              onClick={() => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'remote' } }))}
            >
              {t('Manage hosts…')}
            </Button>
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}

function OfflineHostRow({ host }: { host: Host }) {
  const connecting = host.status === 'connecting'
  return (
    <li className="flex min-h-9 min-w-0 items-center gap-2">
      <DeviceIcon name={host.name} size={14} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-control text-foreground" title={host.name}>
          {host.name}
        </span>
        <span className="truncate text-caption text-muted-foreground">
          {[host.status === 'offline' || connecting ? '' : statusText(host.status), savedListText(host.saved, t)]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      {(connecting || host.status === 'offline') && (
        <Button variant="secondary" size="xs" disabled={connecting} onClick={() => retry(host.id)}>
          {connecting ? t('Connecting…') : t('Try again')}
        </Button>
      )}
    </li>
  )
}

/** The page's empty state while every host it lists is offline and none left anything here; null otherwise. */
export function useOfflineEmpty({ hosts, away, saved }: OfflineHostsProps, icon: ReactNode): ReactNode {
  useLanguage()
  const offline = offlineOf(hosts, away, saved)
  const notice = offlineNotice(offline, hosts.length, t)
  if (notice?.kind !== 'empty') return null
  const waiting = offline.filter((host) => host.status === 'offline')
  return (
    <Empty className={PAGE_EMPTY_CLASS}>
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle className="[overflow-wrap:anywhere]">{notice.title}</EmptyTitle>
        <EmptyDescription>{notice.detail}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant="secondary"
          size="sm"
          disabled={!waiting.length}
          onClick={() => waiting.forEach((host) => retry(host.id))}
        >
          {waiting.length || !offline.some((host) => host.status === 'connecting') ? t('Try again') : t('Connecting…')}
        </Button>
      </EmptyContent>
    </Empty>
  )
}
