import { useState } from 'react'
import type { Computer } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'
import { usagePercent, usageTone } from '@ramu/shared/usage/presentation'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { DeviceIcon } from '@/components/device-icon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ChartColumn, Settings, Settings2, Smartphone } from '@/icons'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'
import { ProviderIcon } from '../models/ProviderIcon'
import { AccountAvatar, useOwnAccount } from '../settings/AccountProfile'
import { useVisibleUsage, windowLabel, usageStatusText } from '../settings/Usage'
import { providerPeaks } from '../usage/UsageSection'
import { activityText, hostRoute, StatusDot, statusText, useComputers } from '../workspace/computers'
import { HostProvider } from '../workspace/HostProvider'
import { ownHostId } from '../hosts'

const TONE_TEXT = { ok: 'text-muted-foreground', warn: 'text-need', bad: 'text-bad' } as const

/**
 * The sidebar's foot: where the work runs. Its pill says how many hosts are online and opens one popover with each
 * host's status and plan usage, Usage and limits, pairing a phone, managing hosts, and Settings (with the account signed
 * in). Settings also keeps its own gear beside the pill, since it is opened often.
 */
export function HostsFooter({
  collapsed,
  onUsage,
  onSettings,
}: {
  collapsed: boolean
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
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              className={cn(
                'hosts-pill h-8 min-w-0 justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-control font-normal text-foreground hover:bg-(--row-hover)',
                collapsed ? 'size-9 justify-center p-0' : 'flex-1',
              )}
              aria-label={t('Hosts: {0}, {1}', { 0: summary, 1: state })}
              title={t('Hosts, usage and phones')}
            />
          }
        >
          {dot}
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
        <PopoverContent side="top" align="start" sideOffset={6} className="hosts-popover w-80 gap-1 p-1.5">
          <div className="px-2 pt-1 pb-1 text-caption font-medium text-muted-foreground">{t('Hosts')}</div>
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
          <div className="my-1 h-px bg-(--line)" />
          <MenuButton icon={<ChartColumn size={15} />} label={t('Usage and limits')} onClick={close(onUsage)} />
          <MenuButton
            icon={<Smartphone size={15} />}
            label={t('Connect a phone')}
            onClick={close(() => window.dispatchEvent(new Event('ramu:connect-phone')))}
          />
          <MenuButton
            icon={<Settings2 size={15} />}
            label={t('Manage hosts…')}
            onClick={close(() =>
              window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'remote' } })),
            )}
          />
          <div className="my-1 h-px bg-(--line)" />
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

/** One host: its name and how it is doing, then each provider's fullest plan window as that host reads it. */
function HostRow({ computer }: { computer: Computer | null }) {
  useLanguage()
  const connected = !computer || computer.status === 'connected'
  const name = computer?.name ?? t('This host')
  const status = computer
    ? [activityText(computer) || statusText(computer.status), hostRoute(computer)].filter(Boolean).join(' · ')
    : t('Online')
  return (
    <div className="hosts-row flex flex-col gap-1 rounded-(--radius-row) px-2 py-1.5" data-host={computer?.id}>
      <div className="flex min-w-0 items-center gap-2">
        <DeviceIcon name={name} size={15} />
        <span className="min-w-0 flex-1 truncate text-control text-foreground">{name}</span>
        {computer && <StatusDot status={computer.status} />}
      </div>
      <div className="truncate pl-[23px] text-caption text-muted-foreground">{status}</div>
      {connected && <HostUsage />}
    </div>
  )
}

/** The host's plan usage: each provider's fullest window, as that host reads it. */
function HostUsage() {
  const peaks = providerPeaks(useVisibleUsage())
  if (!peaks.length) return null
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 pl-[23px]">
      {peaks.map(({ provider, peak }) => {
        const percent = usagePercent(peak)
        return (
          <span
            key={provider}
            className={cn('flex items-center gap-1 text-caption tabular-nums', TONE_TEXT[usageTone(peak)])}
            title={[providerName(provider), windowLabel(peak), usageStatusText(peak)].filter(Boolean).join(' · ')}
          >
            <ProviderIcon provider={provider} size={12} />
            {percent === null ? usageStatusText(peak) : `${percent}%`}
          </span>
        )
      })}
    </div>
  )
}

function MenuButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      className="h-8 w-full justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-control font-normal text-foreground hover:bg-(--row-hover) [&_svg]:text-muted-foreground"
      onClick={onClick}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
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
      className="h-9 w-full justify-start gap-2 rounded-(--radius-row) border-transparent bg-transparent px-2 text-control font-normal text-foreground hover:bg-(--row-hover)"
      onClick={onClick}
    >
      {user ? <AccountAvatar user={user} size={20} /> : <Settings size={15} className="text-muted-foreground" />}
      <span className="flex min-w-0 flex-1 flex-col text-left leading-4">
        <span className="truncate">{t('Settings')}</span>
        {user && <span className="truncate text-caption text-muted-foreground">{user.name || user.email}</span>}
      </span>
      <span className="flex-none text-caption text-muted-foreground">{formatKeys('mod+,')}</span>
    </Button>
  )
}
