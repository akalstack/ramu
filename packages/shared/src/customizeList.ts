// What several hosts have in Customize, as one list: put together in the app from each host's own answers, with nothing
// copied between them. Two hosts have the same item when its kind, name, and address, command or content are the same;
// keys, sign-ins and working folders are never compared.
import { connectorIsOn, connectorNeedsSetup, connectorWaitsForKey, type InstalledConnector } from './builtInConnectors'
import { LOGINS_REMOVED } from './mcpUse'
import type { McpConnectorManagement } from './mcp'
import { mcpProblemView } from './mcpProblem'
import { administerRefusal, type AdministerBlock } from './devicePermissions'
import type { InstalledPlugin } from './plugins'
import { skillFilesKey, supportingFiles } from './skillBundle'
import { toolKey, type PortableTool, type ToolKind, type ToolSyncStatus, type WaitingTool } from './toolSync'
import type { ManagedSkill } from './types'
import { isAbout, sameHash, type AwayChange } from './awayChanges'

export type CustomizeKind = 'connector' | 'plugin' | ToolKind
type Translate = (text: string, values?: Record<string, string | number>) => string
type McpEntry = McpConnectorManagement['connections'][number]

/** What one host answered; a list it could not give is absent, and the row then never claims to be on every host. */
export interface HostSetup {
  hostId: string
  connectors?: readonly InstalledConnector[]
  /** `canAdminister` is false on a host this device may not set up. */
  mcp?: Pick<McpConnectorManagement, 'connections'> & { canAdminister?: boolean; administerBlock?: AdministerBlock }
  skills?: readonly ManagedSkill[]
  plugins?: readonly InstalledPlugin[]
  sync?: Pick<ToolSyncStatus, 'portable' | 'waiting'> &
    Partial<Pick<ToolSyncStatus, 'hostId' | 'availability' | 'remotes' | 'pending' | 'asked' | 'links'>>
}

/** What a host asks the person to do about an item; none when it only says how it is. */
export type CustomizeStep = 'sign-in' | 'add-key' | 'review'

export interface CustomizeHostItem {
  hostId: string
  /** The item's own id on that host; null while it only waits there for a review. */
  id: string | null
  /** Agents there can use it. */
  on: boolean
  /** How it is there in a few words, already translated; empty when it is on and needs nothing. */
  state: string
  step?: CustomizeStep
  /** What brought it, or Claude Code, decides about it: it is changed only on that host's own page. */
  fixed?: true
  /** A change that waits for this host to come back, and the host that keeps it. */
  waits?: { change: AwayChange; keptOn: string }
}

export interface CustomizeRow {
  key: string
  /** What has to be the same on two hosts for this to be one item. */
  same: string
  kind: CustomizeKind
  name: string
  title?: string
  description: string
  /** Its address, command or source, which tells two items of one name apart. */
  source: string
  /** The connector that brought a server or skill, by name. */
  connector?: string
  /** The one repository it is kept to, by name; absent when it is for every project. */
  repository?: string
  /** It is kept to repositories or places only its own host can name, so no other host has the same one. */
  own?: true
  /** It as setup another host can take, without any secret; absent when it stays on its host. */
  tool?: PortableTool
  /** One entry per host that has it or was sent it, in the order the hosts were given. */
  hosts: CustomizeHostItem[]
  /** It is on, or waits, on every host asked, and each of them answered. */
  everywhere: boolean
  /** Hosts with another item of this name: another address, command, content or repository. */
  differs: string[]
}

interface Found extends Omit<CustomizeRow, 'key' | 'hosts' | 'everywhere' | 'differs'> {
  item: CustomizeHostItem
}

const transportKey = (transport: { type: 'http'; url: string } | { type: 'stdio'; command: string; args: string[] }) =>
  transport.type === 'http' ? [transport.url.replace(/\/$/, '')] : [transport.command, ...transport.args]

const transportText = (transport: Parameters<typeof transportKey>[0]) =>
  transport.type === 'http' ? transport.url : [transport.command, ...transport.args].join(' ')

const skillKey = (source: string | null, content: string, files: string) =>
  source === null ? ['content', content.trim(), files] : ['source', source]

/**
 * Where an item applies, as every host would name it. A project's item is the same one elsewhere only when the host
 * can say which repository that is; without that it stays an item of its own host.
 */
function placeOf(
  hostId: string,
  item: { kind: ToolKind; name: string; id: string; limited: boolean; onlyOne: boolean },
  portable: ToolSyncStatus['portable'] | undefined,
) {
  if (!item.limited) return { place: '' }
  const project = item.onlyOne ? portable?.[toolKey(item)]?.project : null
  return project
    ? { place: `repo:${project.remote}`, repository: project.name }
    : { place: `${hostId}:${item.id}`, own: true as const }
}

/** What a sent tool is compared by: the same words the item it becomes is compared by. */
export function toolSame(tool: PortableTool) {
  const place = tool.project ? `repo:${tool.project.remote}` : ''
  return JSON.stringify(
    tool.kind === 'skill'
      ? [place, ...skillKey(tool.source, tool.content ?? '', skillFilesKey(tool.files))]
      : [place, '', ...transportKey(tool.transport)],
  )
}

/** A host's setup of one of its items for another host, when that is the very item and not another of its name. */
function toolOf(host: HostSetup, item: { kind: ToolKind; name: string }, same: string) {
  const tool = host.sync?.portable[toolKey(item)]
  return tool && toolSame(tool) === same ? { tool } : {}
}

function mcpState(entry: McpEntry, t: Translate): Omit<CustomizeHostItem, 'hostId' | 'id'> {
  if (entry.status === 'disabled')
    return { on: false, state: entry.reason === LOGINS_REMOVED ? t(LOGINS_REMOVED) : t('Off') }
  if (entry.needs?.length)
    return { on: false, state: t(entry.needs.length > 1 ? 'Add keys' : 'Add key'), step: 'add-key' }
  const problem = mcpProblemView(entry, t)
  if (problem?.action === 'sign-in') return { on: false, state: t('Sign in'), step: 'sign-in' }
  // A server set up with a key that stopped working wants another key, not a sign-in.
  if (problem?.action === 'edit' && entry.status === 'sign-in-required')
    return { on: false, state: problem.state, step: 'add-key' }
  if (problem) return { on: false, state: problem.state }
  if (entry.turnOnAgain) return { on: false, state: t('Changed, turn it on again') }
  if (!entry.granted?.length)
    return { on: false, state: entry.status === 'connecting' ? t('Connecting…') : t('Not on yet') }
  return { on: true, state: entry.changes ? t('Tools changed') : '' }
}

function connectorState(connector: InstalledConnector, t: Translate): Omit<CustomizeHostItem, 'hostId' | 'id'> {
  if (!connector.enabled) return { on: false, state: t('Off') }
  if (connectorWaitsForKey(connector)) return { on: false, state: t('Add key'), step: 'add-key' }
  if (connectorNeedsSetup(connector)) return { on: connectorIsOn(connector), state: t('Sign in'), step: 'sign-in' }
  return { on: true, state: '' }
}

function mcpItems(host: HostSetup, t: Translate): Found[] {
  const entries = (host.mcp?.connections ?? []).filter((entry) => !entry.connection.split)
  return entries.map((entry) => {
    const { connection } = entry
    const { place, repository, own } = placeOf(
      host.hostId,
      {
        kind: 'mcp',
        name: connection.name,
        id: connection.id,
        limited: !connection.scope.hostWide,
        onlyOne: entries.filter((other) => other.connection.name === connection.name).length === 1,
      },
      host.sync?.portable,
    )
    const same = JSON.stringify([place, entry.connector?.name ?? '', ...transportKey(connection.transport)])
    return {
      kind: 'mcp',
      name: connection.name,
      description: '',
      source: transportText(connection.transport),
      ...(entry.connector ? { connector: entry.connector.name } : {}),
      ...(repository ? { repository } : {}),
      ...(own ? { own } : {}),
      ...toolOf(host, { kind: 'mcp', name: connection.name }, same),
      same,
      item: {
        hostId: host.hostId,
        id: connection.id,
        ...mcpState(entry, t),
        ...(entry.connector ? { fixed: true as const } : {}),
      },
    }
  })
}

function skillItems(host: HostSetup, t: Translate): Found[] {
  const skills = (host.skills ?? []).filter((skill) => skill.status !== 'archived')
  return skills.map((skill) => {
    const source = skill.installation?.source ?? null
    const { place, repository, own } = placeOf(
      host.hostId,
      {
        kind: 'skill',
        name: skill.name,
        id: skill.id,
        limited: !!skill.projectId || !!skill.channels?.length,
        onlyOne: skills.filter((other) => other.name === skill.name).length === 1 && !skill.channels?.length,
      },
      host.sync?.portable,
    )
    const same = JSON.stringify([
      place,
      ...skillKey(source, skill.content, skillFilesKey(supportingFiles(skill.bundle))),
    ])
    const owned = source?.startsWith('plugin:') === true
    return {
      kind: 'skill',
      name: skill.name,
      description: skill.description,
      source: source ?? '',
      ...(owned ? { connector: source!.slice(7) } : {}),
      ...(repository ? { repository } : {}),
      ...(own ? { own } : {}),
      ...toolOf(host, { kind: 'skill', name: skill.name }, same),
      same,
      item: {
        hostId: host.hostId,
        id: skill.id,
        on: skill.status === 'active',
        state: skill.status === 'active' ? '' : t('Off'),
        ...(owned ? { fixed: true as const } : {}),
      },
    }
  })
}

const connectorItems = (host: HostSetup, t: Translate): Found[] =>
  (host.connectors ?? []).map((connector) => ({
    kind: 'connector',
    name: connector.name,
    title: connector.label,
    description: connector.description,
    source: connector.plugin?.name ?? '',
    same: connector.plugin?.name ?? '',
    item: { hostId: host.hostId, id: connector.id, ...connectorState(connector, t) },
  }))

const pluginItems = (host: HostSetup, t: Translate): Found[] =>
  (host.plugins ?? []).map((plugin) => ({
    kind: 'plugin',
    name: plugin.name,
    description: plugin.description,
    source: plugin.source.location,
    same: plugin.source.location,
    item: {
      hostId: host.hostId,
      id: plugin.id,
      on: plugin.enabled,
      state: plugin.enabled ? '' : t('Off'),
      ...(plugin.claudeCodeId ? { fixed: true as const } : {}),
    },
  }))

/** A tool another host sent here, compared as the item it would become. */
const waitingItem = (host: HostSetup, entry: WaitingTool, t: Translate) =>
  sentItem(entry.tool, { hostId: host.hostId, id: null, on: false, state: t('Review'), step: 'review' })

function sentItem(tool: PortableTool, item: CustomizeHostItem): Found {
  return {
    kind: tool.kind,
    name: tool.name,
    description: tool.kind === 'skill' ? tool.description : '',
    source: tool.kind === 'skill' ? (tool.source ?? '') : transportText(tool.transport),
    ...(tool.project ? { repository: tool.project.name } : {}),
    same: toolSame(tool),
    item,
  }
}

const READ: Record<CustomizeKind, { list: keyof HostSetup; items: (host: HostSetup, t: Translate) => Found[] }> = {
  connector: { list: 'connectors', items: connectorItems },
  plugin: { list: 'plugins', items: pluginItems },
  mcp: { list: 'mcp', items: mcpItems },
  skill: { list: 'skills', items: skillItems },
}

/** One host's items of a kind, as the list compares them; null when the host did not say what it has. */
export const customizeItems = (kind: CustomizeKind, host: HostSetup, t: Translate): Found[] | null =>
  host[READ[kind].list] === undefined ? null : READ[kind].items(host, t)

/** What a row is compared by once its web server has another address. */
export const sameAt = (row: Pick<CustomizeRow, 'same'>, url: string) => {
  const [place, connector] = JSON.parse(row.same) as string[]
  return JSON.stringify([place, connector, ...transportKey({ type: 'http', url })])
}

/** A host that is not connected, as this device lists it and by its durable id. */
export interface AwayHost {
  id: string
  hostId?: string
}

/**
 * One kind's rows over `hosts`, by name. `everyHost` counts the hosts the person has, so an item is said to be on all of
 * them only when each one was asked and answered. `away` are the other hosts, which changes may wait for.
 */
export function customizeRows(
  kind: CustomizeKind,
  hosts: readonly HostSetup[],
  everyHost: number,
  t: Translate,
  away: readonly AwayHost[] = [],
): CustomizeRow[] {
  const rows = new Map<string, CustomizeRow>()
  for (const host of hosts) {
    const waiting = (host.sync?.waiting ?? []).filter((entry) => entry.tool.kind === kind)
    const sent = waiting.filter((entry) => entry.state !== 'remove')
    /** Items another host removed, which this one asks about before removing its own. */
    const asked = new Set(waiting.filter((entry) => entry.state === 'remove').map((entry) => entry.tool.name))
    const found = [
      ...READ[kind].items(host, t).map((entry): Found => {
        const review = asked.has(entry.name) && !entry.connector
        const change = host.sync?.asked?.some((ask) => ask.kind === kind && ask.itemId === entry.item.id)
        return review || change ? { ...entry, item: { ...entry.item, state: t('Review'), step: 'review' } } : entry
      }),
      ...sent.map((entry) => waitingItem(host, entry, t)),
    ]
    for (const { item, ...shown } of found) {
      const base = JSON.stringify([kind, shown.name, shown.same])
      // One host may have the same server twice, with an account each: they stay two rows.
      let key = base
      for (let copy = 2; rows.get(key)?.hosts.some((entry) => entry.hostId === item.hostId); copy++)
        key = `${base}#${copy}`
      const row = rows.get(key)
      if (row) {
        row.hosts.push(item)
        row.tool ??= shown.tool
      } else rows.set(key, { ...shown, key, hosts: [item], everywhere: false, differs: [] })
    }
  }
  const waits = hosts.flatMap(({ hostId: keptOn, sync }) =>
    (sync?.pending ?? []).flatMap((change) => {
      const to = away.find((host) => host.hostId === change.to.hostId)
      return to && change.kind === kind ? [{ to: to.id, waits: { change, keptOn } }] : []
    }),
  )
  for (const { to, waits: kept } of waits) {
    const { change } = kept
    const item: CustomizeHostItem = { hostId: to, id: null, on: false, state: t('Waiting'), waits: kept }
    const named = change.want.do === 'change' ? change.want.edit?.name : undefined
    const row = [...rows.values()].find(
      (row) =>
        (row.name === change.name || row.name === named) &&
        isAbout(change, { kind, name: row.name, same: sameHash(row.same) }),
    )
    const there = row?.hosts.find((entry) => entry.hostId === to)
    if (there) there.waits = kept
    else if (row) row.hosts.push(item)
    else {
      // No connected host has it: a new one, or one that is gone everywhere else and still asked for there.
      const { want, title, name, shown: source } = change
      const shown =
        want.do === 'add'
          ? { ...sentItem(want.tool, item), tool: want.tool }
          : { kind, name, ...(title ? { title } : {}), description: '', source, same: '', own: true as const }
      const key = JSON.stringify([kind, shown.name, shown.same || change.id])
      rows.set(key, { ...shown, key, hosts: [item], everywhere: false, differs: [] })
    }
  }
  const answered = hosts.filter((host) => host[READ[kind].list] !== undefined).length === everyHost
  const list = [...rows.values()]
  for (const row of list) {
    row.everywhere = answered && row.hosts.length === everyHost
    const own = new Set(row.hosts.map((item) => item.hostId))
    row.differs = [
      ...new Set(
        list
          .filter((other) => other !== row && other.name === row.name)
          .flatMap((other) => other.hosts.map((item) => item.hostId))
          .filter((hostId) => !own.has(hostId)),
      ),
    ]
  }
  return list.sort((a, b) => (a.title ?? a.name).localeCompare(b.title ?? b.name))
}

/**
 * How a row's hosts differ, one line each: "Off on Mac mini", "Sign in on MacBook, Studio". When every host says the
 * same, it is said once without naming them.
 */
export function customizeNotes(row: CustomizeRow, nameOf: (hostId: string) => string, t: Translate): string[] {
  const states = [...new Set(row.hosts.map((item) => item.state))]
  if (states.length === 1) return states[0] ? [states[0]] : []
  return states.filter(Boolean).map((state) =>
    t('{0} on {1}', {
      0: state,
      1: row.hosts
        .filter((item) => item.state === state)
        .map((item) => nameOf(item.hostId))
        .join(', '),
    }),
  )
}

/**
 * Why a host cannot be given an item now, in the person's words; null when it can. A repository's item goes only where
 * that repository is, and never becomes one for every project instead.
 */
export function cannotTake(row: Pick<CustomizeRow, 'kind' | 'tool'>, host: HostSetup, t: Translate): string | null {
  if (host.mcp?.canAdminister === false) return t(administerRefusal(host.mcp.administerBlock ?? null))
  // A connector or a plugin is set up on each host by itself, from what that host offers.
  if (row.kind === 'connector' || row.kind === 'plugin') return null
  if (!row.tool) return t('It stays on the host it is on.')
  if (!host.sync) return t('Update Ramu on this host')
  const remote = row.tool.project?.remote
  return remote && !host.sync.remotes?.includes(remote) ? t('It does not have that repository.') : null
}
