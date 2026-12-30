import { useState } from 'react'
import { hostAway } from '@ramu/shared/chat/waitingSend'
import { brandOf } from '@ramu/shared/brands'
import { displayName } from '@ramu/shared/browseCatalog'
import {
  customizeNotes,
  type CustomizeHostItem,
  type CustomizeKind,
  type CustomizeRow,
} from '@ramu/shared/customizeList'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import type { HostChoice } from '@/components/host-picker'
import { LoadingLine } from '@/components/loading-line'
import { Badge } from '@/components/ui/badge'
import { Blocks, BookOpen, Globe, Plug, X } from '@/icons'
import { t, useLanguage } from '../i18n'
import type { useHostSetups } from './hostSetups'
import { openPlugin, openToolSettings, type ToolSettingsSection } from './openToolSettings'
import { ExtensionGrid, ExtensionIcon, ExtensionItem, Quiet, SectionTitle, ToolSettingsHeader } from './parts'

const SECTIONS: Record<
  CustomizeKind,
  { section: ToolSettingsSection; title: string; help: string; search: string; Icon: typeof Plug }
> = {
  plugin: {
    section: 'browse',
    title: 'Plugins',
    help: 'Plugins installed on your hosts. To find something new, choose one host.',
    search: 'Search plugins',
    Icon: Blocks,
  },
  connector: {
    section: 'connectors',
    title: 'Connectors',
    help: 'Services your hosts are signed in to. Each host keeps its own sign-in.',
    search: 'Search services',
    Icon: Plug,
  },
  mcp: {
    section: 'mcp',
    title: 'MCP servers',
    help: 'Tools from other services, on all your hosts. Each host keeps its own keys and sign-ins.',
    search: 'Search MCP servers',
    Icon: Globe,
  },
  skill: {
    section: 'skills',
    title: 'Skills',
    help: 'What agents know how to do, on all your hosts.',
    search: 'Search skills',
    Icon: BookOpen,
  },
}

const STEP_LABEL = { 'sign-in': 'Sign in', 'add-key': 'Add key', review: 'Review' } as const

const iconOf = (row: CustomizeRow) => {
  const { Icon } = SECTIONS[row.kind]
  return row.kind !== 'skill' && brandOf(row.name) ? undefined : <Icon size={16} />
}
const titleOf = (row: CustomizeRow) => row.title ?? displayName(row.name)

/** Opens an item on one host's own page, where it is signed in to, reviewed and changed. */
const openThere = (row: CustomizeRow, item: CustomizeHostItem) =>
  row.kind === 'plugin'
    ? openPlugin(row.name, item.hostId)
    : openToolSettings(SECTIONS[row.kind].section, item.id ?? undefined, item.hostId)

/**
 * One kind of item over every host: each item once, with the hosts that have it and how they differ. It is put
 * together from the hosts' own answers; opening an item lists each host, with what that host still asks for.
 */
export function EveryHostSection({
  kind,
  hosts,
  rows,
  standing,
  onRetry,
}: {
  kind: CustomizeKind
  hosts: readonly HostChoice[]
  rows: readonly CustomizeRow[]
  standing: ReturnType<typeof useHostSetups>['standing'][CustomizeKind]
  onRetry: (hostId: string) => void
}) {
  useLanguage()
  const [query, setQuery] = useState('')
  const [openKey, setOpenKey] = useState<string | null>(null)
  const nameOf = (hostId: string) => hosts.find((host) => host.id === hostId)?.name ?? hostId
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = rows.filter((row) => {
    const text = `${titleOf(row)} ${row.name} ${row.description} ${row.source}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const open = rows.find((row) => row.key === openKey) ?? null
  const away = hosts.filter((host) => hostAway(host.status))
  const { title, help, search } = SECTIONS[kind]
  const whereOf = (row: CustomizeRow) => {
    if (row.everywhere) return t('All hosts')
    const names = row.hosts.map((item) => nameOf(item.hostId))
    return names.length > 2 ? t('{0} and {1} more', { 0: names[0]!, 1: names.length - 1 }) : names.join(', ')
  }
  return (
    <div className="flex flex-col">
      <ToolSettingsHeader
        title={t(title)}
        description={t(help)}
        query={query}
        onQuery={setQuery}
        placeholder={t(search)}
      />
      {away.map((host) => (
        <Quiet key={host.id}>{t('{0} is not reachable, so what it has is not listed.', { 0: host.name })}</Quiet>
      ))}
      {standing.failed.map(({ hostId, reason }) => (
        <Quiet key={hostId} alert>
          {t('{0} could not be read: {1}', { 0: nameOf(hostId), 1: reason })}{' '}
          <Button variant="link" size="xs" className="p-0 text-caption" onClick={() => onRetry(hostId)}>
            {t('Try again')}
          </Button>
        </Quiet>
      ))}
      <div className={cn('grid min-w-0 border-t border-line', open && '@[720px]:grid-cols-[minmax(0,1fr)_340px]')}>
        <div className={cn('flex min-w-0 flex-col pb-2', open && 'border-r border-line pr-4 @max-[720px]:hidden')}>
          <SectionTitle title={t('On your hosts')} count={shown.length} />
          {shown.length > 0 && (
            <ExtensionGrid label={t('On your hosts')}>
              {shown.map((row) => (
                <ExtensionItem
                  key={row.key}
                  name={row.name}
                  title={titleOf(row)}
                  icon={iconOf(row)}
                  subtitle={[...customizeNotes(row, nameOf, t), row.description || row.source]
                    .filter(Boolean)
                    .join(' · ')}
                  muted={row.hosts.every((item) => !item.on)}
                  badge={
                    <span className="flex items-center gap-1.5">
                      {row.connector && <Badge variant="outline">{displayName(row.connector)}</Badge>}
                      {row.repository && <Badge variant="outline">{row.repository}</Badge>}
                      <Badge variant="outline" title={row.hosts.map((item) => nameOf(item.hostId)).join(', ')}>
                        {whereOf(row)}
                      </Badge>
                    </span>
                  }
                  selected={row.key === openKey}
                  onOpen={() => setOpenKey(row.key)}
                />
              ))}
            </ExtensionGrid>
          )}
          {standing.loading && <LoadingLine />}
          {!standing.loading && !shown.length && (
            <Quiet>{query ? t('Nothing matches your search.') : t('Nothing here on your hosts yet.')}</Quiet>
          )}
        </div>
        {open && <ItemHosts key={open.key} row={open} hosts={hosts} onClose={() => setOpenKey(null)} />}
      </div>
    </div>
  )
}

/** One item's hosts beside the list: how it is on each, and that host's own step or page. */
function ItemHosts({ row, hosts, onClose }: { row: CustomizeRow; hosts: readonly HostChoice[]; onClose: () => void }) {
  useLanguage()
  const stateOf = (host: HostChoice, item: CustomizeHostItem | undefined) => {
    if (item) return item.state || t('On')
    if (hostAway(host.status)) return t('Offline')
    if (host.status !== 'connected') return t('Connecting…')
    return row.differs.includes(host.id) ? t('Has another version') : t('Not added')
  }
  return (
    <aside aria-label={titleOf(row)} className="flex min-w-0 flex-col gap-2.5 pt-3 pb-4 pl-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <ExtensionIcon name={row.name} icon={iconOf(row)} size={32} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="m-0 truncate text-[length:var(--font-large)] font-semibold">{titleOf(row)}</h3>
          {row.source && (
            <p className="m-0 truncate font-mono text-caption text-(--text-3)" title={row.source}>
              {row.source}
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={t('Close')} onClick={onClose}>
          <X size={14} aria-hidden />
        </Button>
      </div>
      {row.description && <p className="m-0 text-control text-muted-foreground">{row.description}</p>}
      <ul aria-label={t('Hosts')} className="m-0 flex list-none flex-col p-0">
        {hosts.map((host) => {
          const item = row.hosts.find((entry) => entry.hostId === host.id)
          return (
            <li key={host.id} className="flex min-h-9 min-w-0 items-center gap-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-control text-foreground">{host.name}</span>
                <span className="truncate text-caption text-(--text-3)">{stateOf(host, item)}</span>
              </span>
              {item && (
                <Button
                  size="sm"
                  variant={item.step ? 'outline' : 'ghost'}
                  aria-label={t('{0} on {1}', { 0: t(item.step ? STEP_LABEL[item.step] : 'Open'), 1: host.name })}
                  onClick={() => openThere(row, item)}
                >
                  {t(item.step ? STEP_LABEL[item.step] : 'Open')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </aside>
  )
}
