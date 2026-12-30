import { useState } from 'react'
import { Alert, View } from 'react-native'
import { waitText, type AwayWant } from '@ramu/shared/awayChanges'
import { displayName } from '@ramu/shared/browseCatalog'
import { awayChange, editServer, giveItem, keeperOf, removeFromHost, setItemOn } from '@ramu/shared/customizeActions'
import {
  cannotTake,
  customizeNotes,
  customizeRows,
  toolSame,
  type CustomizeHostItem,
  type CustomizeKind,
  type CustomizeRow,
} from '@ramu/shared/customizeList'
import { mcpAddressProblem, serverNameFromUrl } from '@ramu/shared/mcp'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { useSay } from '../i18n'
import { Plus } from '../icons'
import { messageOf } from '../runtime/customize'
import { useCallOf, useHostSetups } from '../runtime/hostSetups'
import { useStore } from '../runtime/store'
import type { Computer } from '../runtime/types'
import { space } from '../theme'
import { ExtensionIcon, EXTENSION_ROW_DIVIDER } from './ExtensionIcon'
import { LoadingLine } from './LoadingLine'
import { ActionError } from './Screen'
import { Hint, RowLabel } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Card, Divider, Row, RowAction, SectionLabel, Sheet, T, TextField, Toggle } from './ui'

/** An item a host has, rather than one that only waits there. */
type Held = CustomizeHostItem & { id: string }
/** What a host is being asked, by item and host; one that failed keeps its reason and how to try again. */
type Jobs = Record<string, { error?: string; retry: () => void }>

const STEP_LABEL = { 'sign-in': 'Sign in', 'add-key': 'Add key', review: 'Review' } as const
const titleOf = (row: CustomizeRow) => row.title ?? displayName(row.name)

/** One name, address and choice of hosts: a new web server, or a change to one several hosts have. */
interface ServerDraft {
  name: string
  url: string
  hosts: string[]
}

/**
 * Customize over every host on the phone, as the desktop's All hosts: each item once, with the hosts that have it and
 * how they differ. An item's sheet changes it on all of them or on one; a host that is away is asked when it is back.
 */
export function EveryHostCustomize({
  kind,
  onOpenHost,
}: {
  kind: CustomizeKind
  /** Opens one host's own page, on an item there, or to add one. */
  onOpenHost: (hostId: string, ask?: { open: string } | { add: string }) => void
}) {
  const say = useSay()
  const store = useStore()
  const callOf = useCallOf()
  const hosts = store.computers.filter((computer) => computer.status !== 'revoked')
  const online = hosts.filter((host) => host.status === 'online')
  const { setups, loading, failed, reload } = useHostSetups(
    kind,
    online.map((host) => host.id),
  )
  const setupOf = (hostId: string) => setups.find((setup) => setup.hostId === hostId)
  const nameOf = (hostId: string) => hosts.find((host) => host.id === hostId)?.name ?? hostId
  // A connected host too old to take a change keeps it waiting until its Ramu is updated.
  const waitable = hosts.filter((host) => {
    const sync = setupOf(host.id)?.sync
    return host.status !== 'online' || (sync && !sync.asked)
  })
  const rows = customizeRows(kind, setups, hosts.length, say, waitable)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [acting, setActing] = useState<string | null>(null)
  const [draft, setDraft] = useState<(ServerDraft & { editing: boolean }) | null>(null)
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set())
  const [jobs, setJobs] = useState<Jobs>({})
  const open = rows.find((row) => row.key === openKey) ?? null
  const close = () => {
    setOpenKey(null)
    setActing(null)
    setDraft(null)
  }

  const run = (key: string, hostId: string, work: () => Promise<unknown>, changes = hostId) => {
    const id = `${key}|${hostId}`
    const retry = () => run(key, hostId, work, changes)
    const without = (all: Jobs) => Object.fromEntries(Object.entries(all).filter(([own]) => own !== id))
    setJobs((all) => ({ ...all, [id]: { retry } }))
    void work()
      .then(
        () => setJobs(without),
        (reason: unknown) => setJobs((all) => ({ ...all, [id]: { error: messageOf(reason), retry } })),
      )
      .then(() => reload(changes))
  }
  /** The host that keeps a change for one that is away; null when none can. */
  const keeper = (host: Computer) =>
    host.status !== 'online' && host.hostId ? keeperOf(setups, '', host.hostId) : null
  const hold = (key: string, row: Parameters<typeof awayChange>[0], host: Computer, want: AwayWant) => {
    const kept = keeper(host)
    if (kept && host.hostId) {
      const change = awayChange(row, { hostId: host.hostId, name: host.name }, want)
      run(key, host.id, () => callOf(kept)('toolSync.hold', change), kept)
    }
  }

  const locked = (hostId: string) => {
    const setup = setupOf(hostId)
    return !setup || cannotTake({ kind: 'connector' }, setup, say) !== null
  }
  const heldOf = (row: CustomizeRow) =>
    row.hosts.filter((item): item is Held => item.id !== null && !item.fixed && !locked(item.hostId))
  const awayOf = (row: CustomizeRow) =>
    row.own || row.hosts.some((item) => item.fixed) ? [] : hosts.filter((host) => keeper(host))

  const turn = (row: CustomizeRow, items: Held[], on: boolean) => {
    for (const { hostId, id } of items) run(row.key, hostId, () => setItemOn(callOf(hostId), kind, id, on))
  }
  const confirmRemove = (row: CustomizeRow, items: Held[], asked: Computer[]) => {
    const names = items.map((item) => nameOf(item.hostId))
    const leaving = new Set(items.map((item) => item.hostId))
    const staying = row.hosts.filter((item) => item.id && !leaving.has(item.hostId)).map((item) => nameOf(item.hostId))
    const away =
      items.length > 1 ? hosts.filter((host) => host.status !== 'online' && !keeper(host)).map((host) => host.name) : []
    const text = [
      names.length ? say('It is removed from: {0}.', { 0: names.join(', ') }) : null,
      asked.length
        ? say('Not reachable now: {0}. Removing it is confirmed there when it is back.', {
            0: asked.map((host) => host.name).join(', '),
          })
        : null,
      names.length + asked.length > 1
        ? say('The keys and sign-ins saved for it are deleted on each of them.')
        : say('The keys and sign-ins saved for it there are deleted.'),
      staying.length ? say('It stays on: {0}.', { 0: staying.join(', ') }) : null,
      away.length ? say('Not reachable now, so nothing changes there: {0}.', { 0: away.join(', ') }) : null,
    ]
    Alert.alert(say('Remove {name}?', { name: titleOf(row) }), text.filter(Boolean).join('\n\n'), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Remove'),
        style: 'destructive',
        onPress: () => {
          setActing(null)
          for (const { hostId, id } of items)
            run(row.key, hostId, () => removeFromHost(callOf, setups, row, { hostId, id }, leaving))
          for (const host of asked) hold(row.key, row, host, { do: 'remove' })
        },
      },
    ])
  }
  const give = (row: CustomizeRow, hostId: string) => {
    const { tool } = row
    if (kind === 'connector' || kind === 'plugin' || !tool) {
      close()
      return onOpenHost(hostId, kind === 'connector' ? { add: row.name } : undefined)
    }
    run(row.key, hostId, async () => {
      const outcome = await giveItem(callOf(hostId), tool, nameOf(row.hosts[0]!.hostId), row.differs.includes(hostId))
      if (outcome === 'declined') setDeclined((all) => new Set(all).add(`${row.key}|${hostId}`))
    })
  }
  const stateOf = (row: CustomizeRow, host: Computer, item: CustomizeHostItem | undefined) => {
    if (item?.waits)
      return host.status === 'online' ? say('Update Ramu on this host') : waitText(item.waits.change, say)
    if (item) return item.state || say('On')
    if (host.status !== 'online') return host.status === 'connecting' ? say('Connecting…') : say('Offline')
    if (declined.has(`${row.key}|${host.id}`)) return say('Dismissed there before. Add it on that host.')
    if (row.differs.includes(host.id)) return say('Has another version')
    const setup = setupOf(host.id)
    return (setup && cannotTake(row, setup, say)) ?? say('Not added')
  }

  /** The hosts a web server's form offers, with why one is not; `held` limits a change to the hosts that have it. */
  const offered = (row: CustomizeRow | null) =>
    hosts
      .filter((host) => !row || keeper(host) || heldOf(row).some((item) => item.hostId === host.id))
      .map((host) => {
        const setup = setupOf(host.id)
        const why =
          host.status !== 'online'
            ? keeper(host)
              ? null
              : say('Offline')
            : setup
              ? cannotTake({ kind: 'connector' }, setup, say)
              : say('Connecting…')
        const note =
          why ?? (host.status === 'online' ? undefined : say('Offline. It is confirmed there when it is back.'))
        return { host, why, note }
      })
  const startDraft = (row: CustomizeRow | null) =>
    setDraft({
      editing: !!row,
      name: row?.name ?? '',
      url: row?.source ?? '',
      hosts: offered(row).flatMap(({ host, why }) => (why ? [] : [host.id])),
    })
  const saveDraft = (row: CustomizeRow | null, { name, url, hosts: chosen }: ServerDraft) => {
    setDraft(null)
    const picked = hosts.filter((host) => chosen.includes(host.id))
    if (row) {
      for (const { hostId, id } of heldOf(row).filter((item) => chosen.includes(item.hostId)))
        run(row.key, hostId, () => editServer(callOf(hostId), id, name, url))
      for (const host of picked.filter(keeper)) hold(row.key, row, host, { do: 'change', edit: { name, url } })
      return
    }
    const tool = {
      kind: 'mcp' as const,
      name,
      transport: { type: 'http' as const, url, headers: [] },
      providers: [...AGENT_PROVIDERS],
      tools: {},
    }
    for (const host of picked) {
      if (keeper(host)) {
        hold(`new:${name}`, { kind: 'mcp', name, source: url, same: toolSame(tool) }, host, { do: 'add', tool })
        continue
      }
      const differs = rows.some(
        (other) => other.name === name && other.hosts.some((item) => item.hostId === host.id && item.id),
      )
      run(`new:${name}`, host.id, () => giveItem(callOf(host.id), tool, host.name, differs))
    }
  }

  const failures = Object.entries(jobs).flatMap(([id, job]) =>
    job.error && id.startsWith('new:') ? [{ id, hostId: id.slice(id.lastIndexOf('|') + 1), ...job }] : [],
  )
  const actingHost = hosts.find((host) => host.id === acting)
  return (
    <View>
      <SectionLabel
        right={
          kind === 'mcp' ? (
            <Button
              size="sm"
              kind="secondary"
              icon={Plus}
              title={say('Add server')}
              disabled={!online.length}
              onPress={() => startDraft(null)}
            />
          ) : undefined
        }
      >
        {say('On your hosts')}
      </SectionLabel>
      {failed.map(({ hostId, error }) => (
        <View key={hostId} style={{ paddingHorizontal: space.l, paddingBottom: space.s, gap: space.s }}>
          <ActionError>{say('{0} could not be read: {1}', { 0: nameOf(hostId), 1: error })}</ActionError>
          <Button size="sm" kind="ghost" title={say('Try again')} onPress={() => reload(hostId)} />
        </View>
      ))}
      {failures.map(({ id, hostId, error, retry }) => (
        <View key={id} style={{ paddingHorizontal: space.l, paddingBottom: space.s, gap: space.s }}>
          <ActionError>{say('Could not add it on {0}: {1}', { 0: nameOf(hostId), 1: error! })}</ActionError>
          <Button size="sm" kind="ghost" title={say('Try again')} onPress={retry} />
        </View>
      ))}
      <Card style={{ marginHorizontal: space.l }}>
        {loading && !rows.length ? <LoadingLine /> : null}
        {!loading && !rows.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel title={say('Nothing here on your hosts yet.')} />
          </Row>
        ) : null}
        {rows.map((row, index) => {
          const where = row.everywhere ? say('All hosts') : row.hosts.map((item) => nameOf(item.hostId)).join(', ')
          const help = [...customizeNotes(row, nameOf, say), where].join(' · ')
          return (
            <View key={row.key}>
              {index ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
              <Row
                accessibilityLabel={`${titleOf(row)}, ${help}`}
                style={{ paddingVertical: space.m }}
                onPress={() => setOpenKey(row.key)}
              >
                <ExtensionIcon name={row.name} />
                <RowLabel title={titleOf(row)} description={row.description || row.source} help={help} />
              </Row>
            </View>
          )
        })}
      </Card>
      {hosts
        .filter((host) => host.status !== 'online')
        .map((host) => (
          <Hint key={host.id}>{say('{0} is not reachable, so what it has is not listed.', { 0: host.name })}</Hint>
        ))}
      <Sheet
        open={!!open || !!draft}
        onClose={close}
        title={
          draft
            ? draft.editing
              ? say('Edit {name}', { name: draft.name })
              : say('Add server')
            : actingHost
              ? actingHost.name
              : open
                ? titleOf(open)
                : undefined
        }
        onBack={open && (draft || acting) ? () => (draft ? setDraft(null) : setActing(null)) : undefined}
      >
        {draft ? (
          <ServerForm
            draft={draft}
            kept={open?.source}
            offered={offered(open)}
            onChange={(next) => setDraft({ ...draft, ...next })}
            onSave={(next) => saveDraft(open, next)}
          />
        ) : open && actingHost ? (
          <HostActions
            row={open}
            host={actingHost}
            away={awayOf(open).includes(actingHost)}
            held={heldOf(open).find((item) => item.hostId === actingHost.id)}
            onOpen={() => {
              const item = open.hosts.find((entry) => entry.hostId === actingHost.id)
              close()
              onOpenHost(actingHost.id, item?.id && kind !== 'plugin' ? { open: item.id } : undefined)
            }}
            onAsk={(want) => {
              setActing(null)
              hold(open.key, open, actingHost, want)
            }}
            onRemove={(items, asked) => confirmRemove(open, items, asked)}
          />
        ) : open ? (
          <View style={{ paddingBottom: space.l }}>
            {open.description || open.source ? (
              <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
                {open.description || open.source}
              </T>
            ) : null}
            <Everywhere
              row={open}
              held={heldOf(open)}
              away={awayOf(open)}
              onTurn={(items, on) => {
                turn(open, items, on)
                for (const host of awayOf(open)) hold(open.key, open, host, { do: 'change', on })
              }}
              onEdit={() => startDraft(open)}
              onRemove={() => confirmRemove(open, heldOf(open), awayOf(open))}
            />
            <SheetGroup title={say('Hosts')}>
              {hosts.map((host) => {
                const item = open.hosts.find((entry) => entry.hostId === host.id)
                const held = heldOf(open).find((entry) => entry.hostId === host.id)
                const job = jobs[`${open.key}|${host.id}`]
                const setup = setupOf(host.id)
                const takes = !item && setup && !cannotTake(open, setup, say) && !declined.has(`${open.key}|${host.id}`)
                const on = (label: string) => say('{0} on {1}', { 0: label, 1: host.name })
                const more = !!item?.id || awayOf(open).includes(host)
                return (
                  <Row
                    key={host.id}
                    style={{ paddingVertical: space.m }}
                    accessibilityHint={more ? say('Actions for {name}', { name: host.name }) : undefined}
                    onPress={more ? () => setActing(host.id) : undefined}
                    action={
                      job?.error ? (
                        <RowAction label={say('Try again')} onPress={job.retry} />
                      ) : job ? undefined : item?.waits ? (
                        <RowAction
                          label={say('Cancel')}
                          onPress={() => {
                            const { change, keptOn } = item.waits!
                            run(open.key, host.id, () => callOf(keptOn)('toolSync.unhold', [change.id]), keptOn)
                          }}
                        />
                      ) : item?.step ? (
                        <RowAction
                          label={say(STEP_LABEL[item.step])}
                          onPress={() => {
                            close()
                            onOpenHost(host.id, item.id && kind !== 'plugin' ? { open: item.id } : undefined)
                          }}
                        />
                      ) : held ? (
                        <Toggle
                          accessibilityLabel={on(titleOf(open))}
                          value={held.on}
                          onValueChange={(value) => turn(open, [held], value)}
                        />
                      ) : takes ? (
                        <RowAction label={say('Add')} onPress={() => give(open, host.id)} />
                      ) : undefined
                    }
                  >
                    <RowLabel
                      title={host.name}
                      help={job ? (job.error ?? say('Working…')) : stateOf(open, host, item)}
                    />
                  </Row>
                )
              })}
            </SheetGroup>
          </View>
        ) : null}
      </Sheet>
    </View>
  )
}

/** What an item on several hosts can be asked everywhere at once. */
function Everywhere({
  row,
  held,
  away,
  onTurn,
  onEdit,
  onRemove,
}: {
  row: CustomizeRow
  held: Held[]
  away: Computer[]
  onTurn: (items: Held[], on: boolean) => void
  onEdit: () => void
  onRemove: () => void
}) {
  const say = useSay()
  if (!held.length || held.length + away.length < 2) return null
  const off = held.filter((item) => !item.on && !item.step)
  const on = held.filter((item) => item.on)
  const editable =
    row.kind === 'mcp' &&
    row.source.startsWith('http') &&
    held.length === row.hosts.filter((item) => !item.waits).length
  return (
    <SheetGroup>
      {off.length ? <SheetOption title={say('Turn on everywhere')} onPress={() => onTurn(off, true)} /> : null}
      {on.length ? <SheetOption title={say('Turn off everywhere')} onPress={() => onTurn(on, false)} /> : null}
      {editable ? <SheetOption title={say('Edit')} onPress={onEdit} /> : null}
      <SheetOption title={say('Remove')} danger onPress={onRemove} />
    </SheetGroup>
  )
}

/** What one host can be asked about an item, now or once it is back. */
function HostActions({
  row,
  host,
  away,
  held,
  onOpen,
  onAsk,
  onRemove,
}: {
  row: CustomizeRow
  host: Computer
  away: boolean
  held: Held | undefined
  onOpen: () => void
  onAsk: (want: AwayWant) => void
  onRemove: (items: Held[], asked: Computer[]) => void
}) {
  const say = useSay()
  return (
    <View style={{ paddingBottom: space.l }}>
      <SheetGroup>
        {away ? null : <SheetOption title={say('Open there')} onPress={onOpen} />}
        {held ? (
          <SheetOption title={say('Remove from {0}', { 0: host.name })} danger onPress={() => onRemove([held], [])} />
        ) : null}
        {away && row.tool ? (
          <SheetOption title={say('Add when it is back')} onPress={() => onAsk({ do: 'add', tool: row.tool! })} />
        ) : null}
        {away ? (
          <SheetOption title={say('Turn on when it is back')} onPress={() => onAsk({ do: 'change', on: true })} />
        ) : null}
        {away ? (
          <SheetOption title={say('Turn off when it is back')} onPress={() => onAsk({ do: 'change', on: false })} />
        ) : null}
        {away ? (
          <SheetOption title={say('Remove when it is back')} danger onPress={() => onRemove([], [host])} />
        ) : null}
      </SheetGroup>
    </View>
  )
}

function ServerForm({
  draft,
  kept,
  offered,
  onChange,
  onSave,
}: {
  draft: ServerDraft & { editing: boolean }
  /** The address the server has, which was accepted before. */
  kept?: string
  offered: { host: Computer; why: string | null; note?: string }[]
  onChange: (next: Partial<ServerDraft>) => void
  onSave: (next: ServerDraft) => void
}) {
  const say = useSay()
  const url = draft.url.trim()
  const problem = URL.canParse(url) && url !== kept ? mcpAddressProblem(url) : null
  const name = draft.name.trim() || serverNameFromUrl(url)
  const chosen = offered.filter(({ host, why }) => !why && draft.hosts.includes(host.id)).map(({ host }) => host.id)
  return (
    <View style={{ paddingBottom: space.l }}>
      <View style={{ padding: space.l, gap: space.m }}>
        <TextField
          label={say('Address')}
          value={draft.url}
          placeholder="https://"
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          error={problem && say(problem)}
          onChangeText={(value) => onChange({ url: value })}
        />
        <TextField
          label={say('Name')}
          value={draft.name}
          placeholder={serverNameFromUrl(url)}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(value) => onChange({ name: value })}
        />
      </View>
      <SheetGroup
        title={say('Hosts')}
        footer={
          draft.editing
            ? say('Each host keeps its own key and sign-in. At another site, both are deleted and asked for again.')
            : say('Each host connects by itself. To run a command or use a key, choose one host and add it there.')
        }
      >
        {offered.map(({ host, why, note }) => (
          <SheetOption
            key={host.id}
            multiple
            title={host.name}
            help={note}
            disabled={!!why}
            selected={chosen.includes(host.id)}
            onPress={() =>
              onChange({
                hosts: draft.hosts.includes(host.id)
                  ? draft.hosts.filter((id) => id !== host.id)
                  : [...draft.hosts, host.id],
              })
            }
          />
        ))}
      </SheetGroup>
      <View style={{ padding: space.l }}>
        <Button
          title={draft.editing ? say('Save') : say('Add')}
          disabled={!name || !URL.canParse(url) || !!problem || !chosen.length}
          onPress={() => onSave({ name, url, hosts: chosen })}
        />
      </View>
    </View>
  )
}
