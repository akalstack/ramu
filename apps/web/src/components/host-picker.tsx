import { hostAway } from '@ramu/shared/chat/waitingSend'
import type { ReactNode } from 'react'
import { cn } from 'cn'
import type { ComputerStatus } from '@ramu/shared/types'
import { ChevronDown } from '@/icons'
import { Menu, type MenuEntry } from '../Menu'
import { ownHostId } from '../hosts'
import { t, useLanguage } from '../i18n'
import { StatusDot } from '../workspace/computers'
import { TOOLBAR_CONTROL_CLASS } from './button-classes'
import { DeviceIcon } from './device-icon'

export interface HostChoice {
  id: string
  name: string
  status: ComputerStatus
  /** Its durable id, by which other hosts know it too; absent until it has said it. */
  hostId?: string
  /** A quiet number beside the host in the menu, such as how much runs there. */
  count?: number
}

/** What a header calls a host: this computer by that name, any other by its own. */
export const hostPlaceName = (id: string, name = '') =>
  id === ownHostId() ? t('This computer') : name || t('another host')

function HostName({ name, after }: { name: string; after?: ReactNode }) {
  return (
    <>
      <DeviceIcon name={name} size={14} />
      {/* In a narrow detail header the mark stands for the host, with its name in the tooltip. */}
      <span className="min-w-0 truncate @max-[440px]/detail:sr-only" title={name}>
        {name}
      </span>
      {after}
    </>
  )
}

/** Where something runs, when there is nothing to choose: the picker's own mark, text and height, with no button look. */
export function HostLabel({ name }: { name: string }) {
  return (
    <span
      data-host-label=""
      title={name}
      className="inline-flex h-7 max-w-[200px] min-w-0 items-center gap-1.5 px-1 text-control text-muted-foreground"
    >
      <HostName name={name} />
    </span>
  )
}

/**
 * Which host a view shows or works on, wherever a header says so (a pull request, an issue, Resources, Settings). With
 * a choice it is a toolbar dropdown listing every host, offline ones too; with one host it is plain text, so it never
 * looks as if it could be pressed. A page leaves it out when the person has only one host.
 */
export function HostPicker({
  hosts,
  value,
  onChange,
  label,
  every,
  disabled = false,
  className,
}: {
  hosts: HostChoice[]
  value: string
  onChange: (id: string) => void
  label: string
  /** Offers every host at once as the first choice, under this name; its value is ''. */
  every?: string
  disabled?: boolean
  className?: string
}) {
  useLanguage()
  const current = every && !value ? null : (hosts.find((host) => host.id === value) ?? hosts[0])
  if (current === undefined) return null
  if (current && !every && hosts.length < 2) return <HostLabel name={current.name} />
  const items: MenuEntry[] = hosts.map((host) => {
    const offline = host.status !== 'connected'
    const state = hostAway(host.status) ? t('Offline') : t('Connecting…')
    return {
      key: host.id,
      selected: host.id === current?.id,
      onSelect: () => onChange(host.id),
      label: (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <StatusDot status={host.status} />
          <span className={cn('min-w-0 truncate', offline && 'text-muted-foreground')}>{host.name}</span>
          {offline && <span className="flex-none text-caption text-(--text-3)">{state}</span>}
          {!!host.count && (
            <span className="ml-auto flex-none text-caption text-(--text-3) tabular-nums">{host.count}</span>
          )}
        </span>
      ),
    }
  })
  if (every) items.unshift({ key: '', label: every, selected: !current, onSelect: () => onChange('') })
  return (
    <Menu
      standard
      label={label}
      align="end"
      items={items}
      disabled={disabled}
      menuClassName="min-w-[240px]"
      className={cn(TOOLBAR_CONTROL_CLASS, 'max-w-[200px] min-w-0 shrink', className)}
      icon={
        <>
          {current ? (
            <HostName
              name={current.name}
              after={current.status !== 'connected' && <StatusDot status={current.status} />}
            />
          ) : (
            <span className="min-w-0 truncate">{every}</span>
          )}
          <ChevronDown size={12} className="flex-none" aria-hidden />
        </>
      }
    />
  )
}
