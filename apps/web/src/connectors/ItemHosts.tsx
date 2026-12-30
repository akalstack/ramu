import { useState } from 'react'
import {
  awayChange,
  editServer,
  giveItem,
  keeperOf,
  removeItem,
  setItemOn,
  stopKeepingOn,
} from '@ramu/shared/customizeActions'
import type { AwayChange, AwayWant } from '@ramu/shared/awayChanges'
import { cannotTake, type CustomizeHostItem, type CustomizeRow, type HostSetup } from '@ramu/shared/customizeList'
import { hostAway } from '@ramu/shared/chat/waitingSend'
import { Button } from '@/components/desktop-button'
import type { HostChoice } from '@/components/host-picker'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Ellipsis, X } from '@/icons'
import { t, useLanguage } from '../i18n'
import { ownHostId } from '../hosts'
import { invokerFor } from '../ipc'
import { Menu, type MenuEntry } from '../Menu'
import { RemoveFromHosts, ServerOnHosts } from './EveryHostDialogs'
import { iconOf, SECTIONS, titleOf, type useItemWork } from './everyHost'
import { addConnector, openPlugin, openToolSettings } from './openToolSettings'
import { ExtensionIcon } from './parts'

const STEP_LABEL = { 'sign-in': 'Sign in', 'add-key': 'Add key', review: 'Review' } as const

/** Opens an item on one host's own page, where it is signed in to, reviewed and changed in full. */
const openThere = (row: CustomizeRow, item: CustomizeHostItem) =>
  row.kind === 'plugin'
    ? openPlugin(row.name, item.hostId)
    : openToolSettings(SECTIONS[row.kind].section, item.id ?? undefined, item.hostId)

/** What a host that is away will be asked. */
function waitText({ want }: AwayChange) {
  if (want.do === 'add') return t('Waiting to be added when it is back')
  if (want.do === 'remove') return t('Waiting to be removed when it is back')
  if (want.edit) return t('Waiting to be changed when it is back')
  return want.on ? t('Waiting to be turned on when it is back') : t('Waiting to be turned off when it is back')
}

/** An item a host has, rather than one that only waits there. */
type Held = CustomizeHostItem & { id: string }

/**
 * One item's hosts beside the list. What it is, is changed on all of them at once from the top, or on one from its own
 * line; each host answers for itself, and one that fails says why with Try again.
 */
export function ItemHosts({
  row,
  hosts,
  setups,
  work,
  onClose,
}: {
  row: CustomizeRow
  hosts: readonly HostChoice[]
  setups: readonly HostSetup[]
  work: ReturnType<typeof useItemWork>
  onClose: () => void
}) {
  useLanguage()
  const [removing, setRemoving] = useState<{ items: Held[]; asked: HostChoice[] } | null>(null)
  const [editing, setEditing] = useState(false)
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set())
  const nameOf = (hostId: string) => hosts.find((host) => host.id === hostId)?.name ?? hostId
  const setupOf = (hostId: string) => setups.find((setup) => setup.hostId === hostId)
  /** Why this device cannot change things on a host; null when it can. */
  const locked = (hostId: string) => {
    const setup = setupOf(hostId)
    return setup ? cannotTake({ kind: 'connector' }, setup, t) : t('Offline')
  }
  const held = row.hosts.filter((item): item is Held => item.id !== null && !item.fixed && !locked(item.hostId))
  /** The host that keeps a change for one that is away; null when it cannot wait for it. */
  const keeper = (host: HostChoice) =>
    host.status !== 'connected' && host.hostId && !row.own && !row.hosts.some((item) => item.fixed)
      ? keeperOf(setups, ownHostId(), host.hostId)
      : null
  const away = hosts.filter((host) => keeper(host))
  const ask = (asked: readonly HostChoice[], want: AwayWant) => {
    for (const host of asked) {
      const kept = keeper(host)
      const change = awayChange(row, { hostId: host.hostId!, name: host.name }, want, crypto.randomUUID())
      if (kept) work.run(row.key, host.id, () => invokerFor(kept)('toolSync.hold', change), kept)
    }
  }
  const turn = (items: Held[], on: boolean) => {
    for (const { hostId, id } of items) work.run(row.key, hostId, () => setItemOn(invokerFor(hostId), row.kind, id, on))
  }
  const remove = (items: Held[]) => {
    const leaving = new Set(items.map((item) => item.hostId))
    for (const { hostId, id } of items)
      work.run(row.key, hostId, async () => {
        const gone = setupOf(hostId)?.sync?.hostId
        await removeItem(invokerFor(hostId), row.kind, id)
        if (!gone || (row.kind !== 'mcp' && row.kind !== 'skill')) return
        const staying = setups.filter((setup) => !leaving.has(setup.hostId))
        const others = setups.flatMap((setup) => setup.sync?.hostId ?? [])
        // It is gone there whatever a host that kept it there answers.
        await Promise.allSettled(
          staying.map((setup) =>
            stopKeepingOn(invokerFor(setup.hostId), `${row.kind}:${row.name}`, setup.sync ?? {}, gone, others),
          ),
        )
      })
  }
  const give = (hostId: string) => {
    if (row.kind === 'connector') return addConnector(row.name, hostId)
    if (row.kind === 'plugin') return openPlugin(row.name, hostId)
    const { tool } = row
    if (!tool) return
    work.run(row.key, hostId, async () => {
      const outcome = await giveItem(
        invokerFor(hostId),
        tool,
        nameOf(row.hosts[0]!.hostId),
        row.differs.includes(hostId),
      )
      if (outcome === 'declined') setDeclined((all) => new Set(all).add(hostId))
    })
  }
  const stateOf = (host: HostChoice, item: CustomizeHostItem | undefined) => {
    if (item?.waits) return host.status === 'connected' ? t('Update Ramu on this host') : waitText(item.waits.change)
    if (item) return item.state || t('On')
    if (hostAway(host.status)) return t('Offline')
    if (host.status !== 'connected') return t('Connecting…')
    if (declined.has(host.id)) return t('Dismissed there before. Add it on that host.')
    const setup = setupOf(host.id)
    return (
      (row.differs.includes(host.id) ? t('Has another version') : null) ??
      (setup && cannotTake(row, setup, t)) ??
      t('Not added')
    )
  }
  const ready = held.filter((item) => !item.step)
  const several = held.length > 1 || (held.length > 0 && away.length > 0)
  const editable =
    row.kind === 'mcp' &&
    row.source.startsWith('http') &&
    held.length === row.hosts.filter((item) => !item.waits).length &&
    held.length > 0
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
      {several && (
        <div className="flex flex-wrap gap-1.5">
          {ready.some((item) => !item.on) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                turn(
                  ready.filter((item) => !item.on),
                  true,
                )
                ask(away, { do: 'change', on: true })
              }}
            >
              {t('Turn on everywhere')}
            </Button>
          )}
          {held.some((item) => item.on) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                turn(
                  held.filter((item) => item.on),
                  false,
                )
                ask(away, { do: 'change', on: false })
              }}
            >
              {t('Turn off everywhere')}
            </Button>
          )}
          {editable && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              {t('Edit')}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="hover:text-bad"
            onClick={() => setRemoving({ items: held, asked: away })}
          >
            {t('Remove')}
          </Button>
        </div>
      )}
      <ul aria-label={t('Hosts')} className="m-0 flex list-none flex-col gap-1 p-0">
        {hosts.map((host) => {
          const item = row.hosts.find((entry) => entry.hostId === host.id)
          const own = held.find((entry) => entry.hostId === host.id)
          const job = work.of(row.key, host.id)
          const setup = setupOf(host.id)
          const takes = !item && setup && !cannotTake(row, setup, t) && !declined.has(host.id)
          const more: MenuEntry[] = [
            ...(item && host.status === 'connected'
              ? [{ key: 'open', label: t('Open there'), onSelect: () => openThere(row, item) }]
              : []),
            ...(own
              ? [
                  {
                    key: 'remove',
                    label: t('Remove from {0}', { 0: host.name }),
                    danger: true,
                    onSelect: () => setRemoving({ items: [own], asked: [] }),
                  },
                ]
              : []),
            ...(keeper(host)
              ? [
                  ...(row.tool
                    ? [
                        {
                          key: 'add',
                          label: t('Add when it is back'),
                          onSelect: () => ask([host], { do: 'add', tool: row.tool! }),
                        },
                      ]
                    : []),
                  {
                    key: 'on',
                    label: t('Turn on when it is back'),
                    onSelect: () => ask([host], { do: 'change', on: true }),
                  },
                  {
                    key: 'off',
                    label: t('Turn off when it is back'),
                    onSelect: () => ask([host], { do: 'change', on: false }),
                  },
                  {
                    key: 'remove',
                    label: t('Remove when it is back'),
                    danger: true,
                    onSelect: () => setRemoving({ items: [], asked: [host] }),
                  },
                ]
              : []),
          ]
          return (
            <li key={host.id} className="flex min-h-9 min-w-0 items-center gap-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-control text-foreground">{host.name}</span>
                {job?.error ? (
                  <span role="alert" className="text-caption text-bad [overflow-wrap:anywhere]">
                    {job.error}
                  </span>
                ) : (
                  <span className="text-caption text-(--text-3)">{stateOf(host, item)}</span>
                )}
              </span>
              {job?.error ? (
                <Button size="sm" variant="outline" onClick={job.retry}>
                  {t('Try again')}
                </Button>
              ) : job ? (
                <Spinner className="text-muted-foreground" aria-label={t('Working…')} />
              ) : item?.waits ? (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t('{0} on {1}', { 0: t('Cancel'), 1: host.name })}
                  onClick={() => {
                    const { change, keptOn } = item.waits!
                    work.run(row.key, host.id, () => invokerFor(keptOn)('toolSync.unhold', [change.id]), keptOn)
                  }}
                >
                  {t('Cancel')}
                </Button>
              ) : item?.step ? (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t('{0} on {1}', { 0: t(STEP_LABEL[item.step]), 1: host.name })}
                  onClick={() => openThere(row, item)}
                >
                  {t(STEP_LABEL[item.step])}
                </Button>
              ) : own ? (
                <Switch
                  aria-label={t('{0} on {1}', { 0: titleOf(row), 1: host.name })}
                  checked={own.on}
                  onCheckedChange={(on) => turn([own], on)}
                />
              ) : takes ? (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t('{0} on {1}', { 0: t('Add'), 1: host.name })}
                  onClick={() => give(host.id)}
                >
                  {t('Add')}
                </Button>
              ) : null}
              {more.length > 0 && (
                <Menu
                  standard
                  label={t('Actions for {name}', { name: host.name })}
                  align="end"
                  items={more}
                  icon={<Ellipsis size={14} aria-hidden />}
                />
              )}
            </li>
          )
        })}
      </ul>
      {removing && (
        <RemoveFromHosts
          row={row}
          from={removing.items.map((item) => nameOf(item.hostId))}
          asked={removing.asked.map((host) => host.name)}
          keeping={row.hosts
            .filter((item) => item.id && !removing.items.some((gone) => gone.hostId === item.hostId))
            .map((item) => nameOf(item.hostId))}
          away={
            removing.items.length > 1
              ? hosts.filter((host) => host.status !== 'connected' && !keeper(host)).map((host) => host.name)
              : []
          }
          onRemove={() => {
            setRemoving(null)
            remove(removing.items)
            ask(removing.asked, { do: 'remove' })
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
      {editing && (
        <ServerOnHosts
          title={t('Edit {name}', { name: titleOf(row) })}
          confirmLabel={t('Save')}
          initial={{ name: row.name, url: row.source }}
          hosts={hosts.filter((host) => held.some((item) => item.hostId === host.id) || keeper(host))}
          setups={setups}
          canWait={(host) => !!keeper(host)}
          onCancel={() => setEditing(false)}
          onSave={(name, url, hostIds) => {
            setEditing(false)
            for (const { hostId, id } of held.filter((item) => hostIds.includes(item.hostId)))
              work.run(row.key, hostId, () => editServer(invokerFor(hostId), id, name, url))
            ask(
              away.filter((host) => hostIds.includes(host.id)),
              { do: 'change', edit: { name, url } },
            )
          }}
        />
      )}
    </aside>
  )
}
