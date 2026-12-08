import type { ReactNode } from 'react'
import { cn } from 'cn'
import type { ComputerStatus } from '@ramu/shared/types'
import { ChevronDown } from '@/icons'
import { Menu, type MenuEntry } from '../Menu'
import { t, useLanguage } from '../i18n'
import { StatusDot } from '../workspace/computers'

export interface HostChoice {
  id: string
  name: string
  status: ComputerStatus
  /** A number beside the host in the menu: what waits there (amber) or how much runs there (quiet). */
  count?: number
  countTone?: 'need' | 'quiet'
  /** The menu item's shortcut as shown (`formatKeys('ctrl+1')`). */
  keys?: string
}

/**
 * Which host a view shows, wherever one is chosen (Ramu's sidebar row, Resources): the chosen host's dot and name with
 * a ⌄, and every host in its menu, offline ones too, each with its count. One control however many hosts are paired.
 */
export function HostPicker({
  hosts,
  value,
  onChange,
  label,
  mark,
  className,
}: {
  hosts: HostChoice[]
  value: string
  onChange: (id: string) => void
  label: string
  /** A mark on the trigger itself, such as an amber dot when another host waits on the person. */
  mark?: ReactNode
  className?: string
}) {
  useLanguage()
  const current = hosts.find((host) => host.id === value) ?? hosts[0]
  if (!current) return null
  const items: MenuEntry[] = hosts.map((host) => {
    const offline = host.status !== 'connected'
    return {
      key: host.id,
      selected: host.id === current.id,
      keys: host.keys,
      onSelect: () => onChange(host.id),
      label: (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <StatusDot status={host.status} />
          <span className={cn('min-w-0 truncate', offline && 'text-muted-foreground')}>{host.name}</span>
          {offline && <span className="flex-none text-caption text-(--text-3)">{t('Offline')}</span>}
          {!!host.count && (
            <span
              className={cn(
                'ml-auto flex-none text-caption tabular-nums',
                host.countTone === 'need' ? 'font-medium text-need' : 'text-(--text-3)',
              )}
            >
              {host.count}
            </span>
          )}
        </span>
      ),
    }
  })
  return (
    <Menu
      standard
      label={label}
      align="end"
      items={items}
      menuClassName="min-w-[240px] max-h-[60vh] overflow-auto"
      className={cn(
        'flex h-7 min-h-7 max-w-[200px] min-w-0 items-center gap-1.5 rounded-(--radius-chip) bg-hover px-2.5 text-[length:var(--font-control)] font-normal text-muted-foreground hover:bg-fill-hover hover:text-foreground aria-expanded:bg-fill-hover',
        className,
      )}
      icon={
        <>
          <StatusDot status={current.status} />
          <span className="min-w-0 truncate">{current.name}</span>
          {mark}
          <ChevronDown size={12} className="flex-none" aria-hidden />
        </>
      }
    />
  )
}
