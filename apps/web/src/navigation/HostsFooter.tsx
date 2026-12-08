import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Computer } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'
import { usagePercent, usageTone } from '@ramu/shared/usage/presentation'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { DeviceIcon } from '@/components/device-icon'
import { MeterTrack, USAGE_FILL } from '@/components/meter'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ChartColumn, Gauge, QrCode, Settings, SlidersHorizontal, Smartphone, Tablet } from '@/icons'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'
import { invoke } from '../ipc'
import { timeAgo } from '../Menu'
import { AccountAvatar, useOwnAccount } from '../settings/AccountProfile'
import { useVisibleUsage, windowLabel, usageStatusText } from '../settings/Usage'
import { providerPeaks } from '../usage/UsageSection'
import { activityText, hostRoute, StatusDot, statusText, useComputers } from '../workspace/computers'
import { HostProvider } from '../workspace/HostProvider'
import { ownHostId } from '../hosts'

const TONE_TEXT = { ok: 'text-foreground', warn: 'text-need', bad: 'text-bad' } as const

const openSettings = (section: string) =>
  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section } }))

/**
 * The sidebar's foot: where the work runs. Its pill says how many hosts are online and opens one popover with each
 * host's status and plan usage, the paired phones and Connect a phone, Usage and limits, managing hosts, and Settings
 * (with the account signed in). Settings also keeps its own gear beside the pill, since it is opened often. In the rail,
 * Usage and limits gets its own gauge above the pill too, so a limit coming up is one click and one glance away.
 */
export function HostsFooter({
  collapsed,
  usageOpen = false,
  onUsage,
  onSettings,
}: {
  collapsed: boolean
  /** Usage and limits is on screen, so its rail icon is filled like the rail's places. */
  usageOpen?: boolean
  onUsage: () => void
  onSettings: () => void
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const computers = useComputers()?.computers ?? []
  const hosts = computers.length ? computers : null
  const online = hosts ? hosts.filter((computer) => computer.status === 'connected').length : 1
  const total = hosts?.length ?? 1
  const allOnline = online === total
  const summary = total === 1 ? (hosts?.[0]?.name ?? t('This host')) : t('{0} hosts', { 0: total })
  const state = allOnline ? t('online') : t('{0} of {1} online', { 0: online, 1: total })
  const settingsTitle = `${t('Settings')} (${formatKeys('mod+,')})`
  const close = (then: () => void) => () => {
    setOpen(false)
    then()
  }
  const dot = (
    <span
      className={cn(
        'size-2 flex-none rounded-full',
        allOnline ? 'bg-(--ok)' : online ? 'bg-need' : 'bg-muted-foreground',
      )}
      aria-hidden="true"
    />
  )
  return (
    <div
      className={cn(
        'hosts-footer flex items-center gap-1 border-t border-line pt-2',
        collapsed && 'flex-col border-t-0',
      )}
    >
      {collapsed && <UsageShortcut open={usageOpen} onClick={onUsage} />}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              className={cn(
                'hosts-pill h-8 min-w-0 justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-control font-normal text-foreground hover:bg-(--row-hover) aria-expanded:bg-(--selected)',
                collapsed ? 'size-9 justify-center p-0 text-muted-foreground hover:text-foreground' : 'flex-1',
              )}
              aria-label={t('Hosts: {0}, {1}', { 0: summary, 1: state })}
              title={t('Hosts, usage and phones')}
            />
          }
        >
          {collapsed ? (
            // In the rail: the computer, as the rail's other places show their icon, with whether the hosts are online
            // as a small dot on its corner, the way the rail marks what waits.
            <span className="relative flex">
              <DeviceIcon name={total === 1 ? summary : ''} size={16} />
              <span
                className={cn(
                  'absolute -right-1 -bottom-0.5 size-2 rounded-full [box-shadow:0_0_0_2px_var(--window)]',
                  allOnline ? 'bg-(--ok)' : online ? 'bg-need' : 'bg-muted-foreground',
                )}
                aria-hidden="true"
              />
            </span>
          ) : (
            dot
          )}
          {!collapsed && (
            <>
              <span className="min-w-0 truncate">{summary}</span>
              <span
                className={cn('flex-none text-caption tabular-nums', allOnline ? 'text-muted-foreground' : 'text-need')}
              >
                {state}
              </span>
            </>
          )}
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={6}
          className="hosts-popover w-80 gap-0 rounded-(--radius-m) p-1.5"
        >
          <Heading>
            {t('Hosts')}
            <span className="ml-auto font-normal">{state}</span>
          </Heading>
          {(hosts ?? []).map((computer) => (
            <HostProvider key={computer.id} hostId={computer.id}>
              <HostRow computer={computer} />
            </HostProvider>
          ))}
          {!hosts && (
            <HostProvider hostId={ownHostId()}>
              <HostRow computer={null} />
            </HostProvider>
          )}
          <Separator />
          <Heading>{t('Phones')}</Heading>
          <Phones open={open} onPhone={close(() => openSettings('remote'))} />
          <MenuButton
            icon={<QrCode size={15} />}
            label={t('Connect a phone')}
            onClick={close(() => window.dispatchEvent(new Event('ramu:connect-phone')))}
          />
          <Separator />
          <MenuButton icon={<ChartColumn size={15} />} label={t('Usage and limits')} onClick={close(onUsage)} />
          <MenuButton
            icon={<SlidersHorizontal size={15} />}
            label={t('Manage hosts…')}
            onClick={close(() => openSettings('remote'))}
          />
          <Separator />
          <SettingsButton onClick={close(onSettings)} />
        </PopoverContent>
      </Popover>
      <Button
        variant="ghost"
        size="icon-sm"
        className="hosts-settings size-8 flex-none justify-center rounded-(--radius-row) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-(--row-hover) hover:text-foreground"
        aria-label={t('Settings')}
        title={settingsTitle}
        onClick={onSettings}
      >
        <Settings size={16} strokeWidth={1.6} />
      </Button>
    </div>
  )
}

/** The rail's gauge for Usage and limits, with a warning dot while any provider is close to or at its limit. */
function UsageShortcut({ open, onClick }: { open: boolean; onClick: () => void }) {
  const nearLimit = providerPeaks(useVisibleUsage()).some(({ peak }) => usageTone(peak) !== 'ok')
  const label = t('Usage and limits')
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(
        'hosts-usage relative size-9 flex-none justify-center overflow-visible rounded-(--radius-row) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-(--row-hover) hover:text-foreground',
        open && 'bg-(--selected) text-foreground hover:bg-(--selected)',
      )}
      aria-label={label}
      title={label}
      aria-pressed={open}
      aria-description={nearLimit ? t('A provider is close to or at its limit') : undefined}
      onClick={onClick}
    >
      <Gauge size={16} strokeWidth={1.6} />
      {nearLimit && (
        <span
          className="usage-warning pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-need [box-shadow:0_0_0_2px_var(--window)]"
          aria-hidden="true"
        />
      )}
    </Button>
  )
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-[26px] flex-none items-center gap-1.5 px-2 text-caption font-medium text-(--text-3)">
      {children}
    </div>
  )
}

function Separator() {
  return <div className="mx-0.5 my-[5px] h-px flex-none bg-(--line)" />
}

/**
 * One host: its name (and "this host" for this computer) with its status dot, what it is doing and its route, then a
 * 4px meter for each provider's fullest plan window as that host reads it.
 */
function HostRow({ computer }: { computer: Computer | null }) {
  useLanguage()
  const connected = !computer || computer.status === 'connected'
  const name = computer?.name ?? t('This host')
  // What waits on the person comes first, in the need colour; what it is doing and how it is reached follow.
  const waiting = computer && connected && computer.needsInput ? t('{0} waiting', { 0: computer.needsInput }) : ''
  const rest = computer
    ? [
        activityText({ ...computer, needsInput: 0 }) || (waiting ? '' : statusText(computer.status)),
        hostRoute(computer),
      ]
        .filter(Boolean)
        .join(' · ')
    : t('Online')
  return (
    <div
      className="hosts-row flex flex-col gap-[3px] rounded-(--radius-row) px-2 pt-1.5 pb-2 hover:bg-hover"
      data-host={computer?.id}
    >
      <div className="flex h-[22px] min-w-0 items-center gap-2">
        <span className="flex flex-none text-(--text-2)">
          <DeviceIcon name={name} size={15} />
        </span>
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-control font-medium',
            connected ? 'text-foreground' : 'text-(--text-2)',
          )}
        >
          {name}
        </span>
        {computer?.local && <span className="flex-none text-caption text-(--text-3)">{t('this host')}</span>}
        {computer && <StatusDot status={computer.status} />}
      </div>
      <div className="truncate pl-6 text-caption text-(--text-3)">
        {waiting && <span className="font-medium text-need">{waiting}</span>}
        {waiting && rest && ' · '}
        {rest}
      </div>
      {connected && <HostUsage />}
    </div>
  )
}

/** The host's plan usage: each provider's fullest window, as that host reads it, two to a line. */
function HostUsage() {
  const peaks = providerPeaks(useVisibleUsage())
  if (!peaks.length) return null
  return (
    <div className="mt-[3px] grid grid-cols-2 gap-x-3.5 gap-y-1.5 pl-6">
      {peaks.map(({ provider, peak }) => {
        const percent = usagePercent(peak)
        const tone = usageTone(peak)
        return (
          <div
            key={provider}
            className="flex min-w-0 flex-col gap-[3px]"
            title={[providerName(provider), windowLabel(peak), usageStatusText(peak)].filter(Boolean).join(' · ')}
          >
            <div className="flex min-w-0 items-baseline gap-[5px] text-caption whitespace-nowrap text-(--text-2)">
              <span className="min-w-0 truncate">{providerName(provider)}</span>
              <span className="flex-none text-(--text-3)">{windowLabel(peak, true)}</span>
              <span className={cn('ml-auto flex-none font-medium tabular-nums', TONE_TEXT[tone])}>
                {percent === null ? usageStatusText(peak) : `${percent}%`}
              </span>
            </div>
            {percent !== null && (
              <MeterTrack
                total={100}
                label={`${providerName(provider)} ${windowLabel(peak)} ${percent}%`}
                parts={[{ key: 'used', value: percent, className: USAGE_FILL[tone] }]}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Phones paired with this computer, read while the popover is open; each opens Settings, where it is managed. */
function Phones({ open, onPhone }: { open: boolean; onPhone: () => void }) {
  const query = useQuery({
    queryKey: ['hosts-footer', 'network.status'],
    queryFn: () => invoke('network.status'),
    enabled: open,
    retry: false,
  })
  const phones = (query.data?.devices ?? []).filter(
    (device) => device.kind !== 'host' && (device.os?.form === 'phone' || device.os?.form === 'tablet'),
  )
  return (
    <>
      {phones.map((phone) => (
        <MenuButton
          key={phone.id}
          icon={phone.os?.form === 'tablet' ? <Tablet size={15} /> : <Smartphone size={15} />}
          label={phone.name}
          meta={phone.lastSeenAt ? t('paired · seen {0} ago', { 0: timeAgo(phone.lastSeenAt) }) : t('paired')}
          onClick={onPhone}
        />
      ))}
    </>
  )
}

function MenuButton({
  icon,
  label,
  meta,
  onClick,
}: {
  icon: ReactNode
  label: string
  meta?: string
  onClick: () => void
}) {
  return (
    <Button
      variant="ghost"
      className="h-[30px] min-h-[30px] w-full justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-control font-normal text-foreground hover:bg-(--row-hover) [&_svg]:text-(--text-3)"
      onClick={onClick}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {meta && <span className="flex-none text-caption text-(--text-3)">{meta}</span>}
    </Button>
  )
}

/** Settings, with the account signed in, so who is signed in stays visible. */
function SettingsButton({ onClick }: { onClick: () => void }) {
  const account = useOwnAccount()
  const user = account?.signedIn ? account.user : null
  return (
    <Button
      variant="ghost"
      className="h-10 min-h-10 w-full justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-control font-normal text-foreground hover:bg-(--row-hover)"
      onClick={onClick}
    >
      {user ? <AccountAvatar user={user} size={22} /> : <Settings size={15} className="text-(--text-3)" />}
      <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
        <span className="truncate">{t('Settings')}</span>
        {user && <span className="truncate text-caption text-(--text-3)">{user.email || user.name}</span>}
      </span>
      <span className="flex-none text-caption text-(--text-3)">{formatKeys('mod+,')}</span>
    </Button>
  )
}
