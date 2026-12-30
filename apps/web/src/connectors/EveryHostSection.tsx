import { useState } from 'react'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { awayChange, giveItem, keeperOf } from '@ramu/shared/customizeActions'
import { hostAway } from '@ramu/shared/chat/waitingSend'
import { displayName } from '@ramu/shared/browseCatalog'
import {
  customizeNotes,
  toolSame,
  type CustomizeKind,
  type CustomizeRow,
  type HostSetup,
} from '@ramu/shared/customizeList'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import type { HostChoice } from '@/components/host-picker'
import { LoadingLine } from '@/components/loading-line'
import { Badge } from '@/components/ui/badge'
import { Plus } from '@/icons'
import { t, useLanguage } from '../i18n'
import { ownHostId } from '../hosts'
import { invokerFor } from '../ipc'
import { Menu } from '../Menu'
import { ServerOnHosts } from './EveryHostDialogs'
import { ItemHosts } from './ItemHosts'
import { iconOf, SECTIONS, titleOf, useItemWork } from './everyHost'
import type { useHostSetups } from './hostSetups'
import { openToolSettings } from './openToolSettings'
import { ExtensionGrid, ExtensionItem, Quiet, SectionTitle, ToolSettingsHeader } from './parts'

/**
 * One kind of item over every host: each item once, with the hosts that have it and how they differ. It is put
 * together from the hosts' own answers; opening an item lists each host, and changes it on all of them or on one.
 */
export function EveryHostSection({
  kind,
  hosts,
  rows,
  setups,
  standing,
  onRetry,
}: {
  kind: CustomizeKind
  hosts: readonly HostChoice[]
  rows: readonly CustomizeRow[]
  /** What each connected host answered, which says what it can be given. */
  setups: readonly HostSetup[]
  standing: ReturnType<typeof useHostSetups>['standing'][CustomizeKind]
  onRetry: (hostId: string) => void
}) {
  useLanguage()
  const [query, setQuery] = useState('')
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const nameOf = (hostId: string) => hosts.find((host) => host.id === hostId)?.name ?? hostId
  const work = useItemWork(nameOf, onRetry)
  const connected = hosts.filter((host) => host.status === 'connected')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = rows.filter((row) => {
    const text = `${titleOf(row)} ${row.name} ${row.description} ${row.source}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const open = rows.find((row) => row.key === openKey) ?? null
  const away = hosts.filter((host) => hostAway(host.status))
  /** The host that keeps a change for one that is away. */
  const keeper = (host: HostChoice | undefined) =>
    host?.hostId && host.status !== 'connected' ? keeperOf(setups, ownHostId(), host.hostId) : null
  const { section, title, help, search } = SECTIONS[kind]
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
        actions={
          kind === 'mcp' ? (
            <Button variant="outline" disabled={!connected.length} onClick={() => setAdding(true)}>
              <Plus size={14} />
              {t('Add server')}
            </Button>
          ) : (
            // A plugin, a sign-in or a skill starts on one host; its row then gives it to the others.
            <Menu
              standard
              label={t('Add on a host')}
              align="end"
              disabled={!connected.length}
              items={connected.map((host) => ({
                key: host.id,
                label: t('On {0}', { 0: host.name }),
                onSelect: () => openToolSettings(section, undefined, host.id),
              }))}
              icon={
                <>
                  <Plus size={14} aria-hidden />
                  {t('Add')}
                </>
              }
            />
          )
        }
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
      {work.failures('new:').map(({ hostId, text, retry }) => (
        <Quiet key={hostId} alert>
          {t('Could not add it on {0}: {1}', { 0: nameOf(hostId), 1: text })}{' '}
          <Button variant="link" size="xs" className="p-0 text-caption" onClick={retry}>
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
        {open && (
          <ItemHosts
            key={open.key}
            row={open}
            hosts={hosts}
            setups={setups}
            work={work}
            onClose={() => setOpenKey(null)}
          />
        )}
      </div>
      {adding && (
        <ServerOnHosts
          title={t('Add server')}
          confirmLabel={t('Add')}
          hosts={hosts}
          setups={setups}
          canWait={(host) => !!keeper(host)}
          onCancel={() => setAdding(false)}
          onSave={(name, url, hostIds) => {
            setAdding(false)
            const tool = {
              kind: 'mcp' as const,
              name,
              transport: { type: 'http' as const, url, headers: [] },
              providers: [...AGENT_PROVIDERS],
              tools: {},
            }
            const item = { kind: tool.kind, name, source: url, same: toolSame(tool) }
            for (const hostId of hostIds) {
              const host = hosts.find((entry) => entry.id === hostId)
              const kept = keeper(host)
              if (kept && host?.hostId) {
                const to = { hostId: host.hostId, name: host.name }
                const change = awayChange(item, to, { do: 'add', tool }, crypto.randomUUID())
                work.run(`new:${name}`, hostId, () => invokerFor(kept)('toolSync.hold', change), kept)
                continue
              }
              const differs = rows.some(
                (row) => row.name === name && row.hosts.some((held) => held.hostId === hostId && held.id),
              )
              work.run(`new:${name}`, hostId, () => giveItem(invokerFor(hostId), tool, nameOf(ownHostId()), differs))
            }
          }}
        />
      )}
    </div>
  )
}
