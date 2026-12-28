import type { Computer } from '@ramu/shared/types'
import { Monitor, Network, Plus } from '@/icons'
import { afterMenuCloses, Menu, type MenuEntry } from '../Menu'
import { t, useLanguage } from '../i18n'
import { StatusDot, useComputers } from './computers'
import { useHostSelection } from './HostSelection'

/**
 * The "Run on" chip New thread and New chat share: the host on screen, and every paired host with its status to start
 * on instead. Only hosts the person added are listed, by name, however they connect. Hidden while there is nothing else
 * to pick.
 */
export function RunOnMenu({
  className,
  onPick,
  unavailable,
  onAdd,
}: {
  className: string
  onPick: (computer: Computer) => void
  /** Why a host cannot take the new work, said beside its name with the item off; null when it can. */
  unavailable: (computer: Computer) => string | null
  /** Opens Add a host, offered after the hosts, so it stays with one host too. */
  onAdd?: () => void
}) {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const { activeHost } = useHostSelection()
  const current = computers.find((computer) => computer.id === activeHost)
  const items: MenuEntry[] = computers.map((computer) => {
    const reason = computer.id === activeHost ? null : unavailable(computer)
    return {
      key: computer.id,
      selected: computer.id === activeHost,
      disabled: reason !== null,
      label: (
        <span className="flex min-w-0 grow items-center gap-2">
          <StatusDot status={computer.status} />
          <span className="truncate">{computer.name}</span>
          {reason && <span className="ml-auto shrink-0 text-caption text-muted-foreground">{reason}</span>}
        </span>
      ),
      onSelect: () => onPick(computer),
    }
  })
  if (!items.length || (items.length === 1 && !onAdd)) return null
  if (onAdd)
    items.push(
      { key: 'add-separator', separator: true },
      {
        key: 'add',
        label: (
          <span className="flex min-w-0 grow items-center gap-2">
            <Plus size={13} />
            <span className="truncate">{t('Add a host…')}</span>
          </span>
        ),
        onSelect: () => afterMenuCloses(onAdd),
      },
    )
  return (
    <Menu
      label={t('Run on')}
      className={className}
      icon={
        <>
          {current?.local ? <Monitor size={13} /> : <Network size={13} />}{' '}
          <span className="chip-label">{current?.name}</span>
        </>
      }
      items={items}
    />
  )
}
