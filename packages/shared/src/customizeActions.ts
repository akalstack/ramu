// Changing one item on several hosts: each host is asked by itself, through the calls its own page makes, so one that
// fails undoes nothing on the others and every permission is checked where the change happens.
import type { RamuMethods } from './api'
import { sameHash, type AskedChange, type AwayChange, type AwayWant } from './awayChanges'
import { sameAt, type CustomizeKind, type CustomizeRow, type HostSetup } from './customizeList'
import {
  mcpSwitchStep,
  namesPrivateHost,
  sameMcpOrigin,
  type McpConnectorConnection,
  type McpConnectorToolChoice,
} from './mcp'
import {
  availableOn,
  mcpLogins,
  toolKey,
  type PortableMcpServer,
  type PortableTool,
  type ToolSyncStatus,
} from './toolSync'
import { DEFAULT_APP_PREFERENCES } from './types'

type Used =
  | 'connectors.remove'
  | 'connectors.setEnabled'
  | 'learning.control'
  | 'mcpConnectors.remove'
  | 'mcpConnectors.save'
  | 'mcpConnectors.status'
  | 'mcpConnectors.turnOn'
  | 'plugins.turnOn'
  | 'plugins.uninstall'
  | 'settings.app.get'
  | 'skills.remove'
  | 'toolSync.answered'
  | 'toolSync.ask'
  | 'toolSync.hold'
  | 'toolSync.receive'
  | 'toolSync.setAvailability'
  | 'toolSync.status'
  | 'toolSync.unhold'
/** The calls of one host. */
export type CustomizeCall = <M extends Used>(
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<Awaited<ReturnType<RamuMethods[M]>>>

type ServerDefinition = Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>

const NO_LOGIN = 'No agent this server is offered to is signed in here.'
const GONE = 'That server is no longer on this host.'

async function serverOn(call: CustomizeCall, id: string) {
  const entry = (await call('mcpConnectors.status')).connections.find((item) => item.connection.id === id)
  if (!entry) throw new Error(GONE)
  const { id: _id, hostId: _host, revision: _revision, ...definition } = entry.connection
  return { entry, definition: definition as ServerDefinition }
}

/** Gives a server to every login it is for on its host, which connects to it once and reads its tools. */
async function turnServerOn(
  call: CustomizeCall,
  connection: McpConnectorConnection,
  choices?: Record<string, McpConnectorToolChoice>,
) {
  const logins = mcpLogins({ ...DEFAULT_APP_PREFERENCES, ...(await call('settings.app.get')) }, connection)
  if (!logins.length) throw new Error(NO_LOGIN)
  if (choices) await call('mcpConnectors.turnOn', connection.id, logins, choices, 'off')
  else await call('mcpConnectors.turnOn', connection.id, logins)
}

/** Turns an item on or off on one host. A server that waits for a sign-in there is left to ask for it. */
export async function setItemOn(call: CustomizeCall, kind: CustomizeKind, id: string, on: boolean): Promise<void> {
  if (kind === 'connector') return void (await call('connectors.setEnabled', id, on))
  if (kind === 'plugin') return void (await call('plugins.turnOn', id, on))
  if (kind === 'skill') return call('learning.control', id, on ? 'restore' : 'disable')
  const { entry, definition } = await serverOn(call, id)
  const step = mcpSwitchStep(entry, on)
  if (step === 'save' || !definition.enabled) await call('mcpConnectors.save', { ...definition, enabled: on }, id)
  if (step === 'turn-on') await turnServerOn(call, entry.connection)
}

/** Removes an item from one host, with the keys and sign-ins that host saved for it. */
export async function removeItem(call: CustomizeCall, kind: CustomizeKind, id: string): Promise<void> {
  if (kind === 'connector') return call('connectors.remove', id)
  if (kind === 'plugin') return call('plugins.uninstall', id)
  if (kind === 'skill') return call('skills.remove', id)
  return call('mcpConnectors.remove', id)
}

/**
 * After an item was removed from one host only: a host that keeps it on that one stops, or it would be sent there
 * again. `others` are the hosts it stays on, for a choice that named every host.
 */
export async function stopKeepingOn(
  call: CustomizeCall,
  key: string,
  status: Partial<Pick<ToolSyncStatus, 'availability' | 'hostId'>>,
  removedFrom: string,
  others: readonly string[],
): Promise<void> {
  const availability = status.availability?.[key]
  if (!availability || !availableOn(availability, removedFrom)) return
  const kept = 'all' in availability ? others.filter((id) => id !== status.hostId) : availability.hosts
  const hosts = kept.filter((id) => id !== removedFrom)
  const names = 'all' in availability ? undefined : availability.names
  await call('toolSync.setAvailability', key, hosts.length ? { hosts, ...(names ? { names } : {}) } : null)
}

/** Removes an item from one of the hosts it goes from (`leaving`), and has the others stop keeping it there. */
export async function removeFromHost(
  callOf: (hostId: string) => CustomizeCall,
  setups: readonly HostSetup[],
  { kind, name }: Pick<CustomizeRow, 'kind' | 'name'>,
  { hostId, id }: { hostId: string; id: string },
  leaving: ReadonlySet<string>,
): Promise<void> {
  const gone = setups.find((setup) => setup.hostId === hostId)?.sync?.hostId
  await removeItem(callOf(hostId), kind, id)
  if (!gone || (kind !== 'mcp' && kind !== 'skill')) return
  const staying = setups.filter((setup) => !leaving.has(setup.hostId))
  const others = setups.flatMap((setup) => setup.sync?.hostId ?? [])
  // It is gone there whatever a host that kept it there answers.
  await Promise.allSettled(
    staying.map((setup) => stopKeepingOn(callOf(setup.hostId), `${kind}:${name}`, setup.sync ?? {}, gone, others)),
  )
}

/**
 * Hands the changes one connected host keeps for another to it, over this device. A host too old to take changes still
 * takes a new tool, as any other sent there; the rest stays kept.
 */
export async function carryChanges(
  callOf: (hostId: string) => CustomizeCall,
  from: { id: string; pending?: readonly AwayChange[] },
  to: { id: string; hostId?: string; asked?: readonly AskedChange[] },
): Promise<void> {
  const kept = (from.pending ?? []).filter((change) => change.to.hostId === to.hostId)
  if (!kept.length) return
  const call = callOf(to.id)
  let taken: string[]
  if (to.asked) taken = await call('toolSync.ask', kept)
  else {
    taken = []
    for (const { id, from: asker, want } of kept)
      if (want.do === 'add') {
        await call('toolSync.receive', [want.tool], asker)
        taken.push(id)
      }
  }
  if (taken.length) await callOf(from.id)('toolSync.unhold', taken)
}

/**
 * Whether a server is only a public web address: nothing runs on the host, no secret is needed, and the host's own
 * check of the address stands. Only this is added without a review, and only when the person adds it in the app.
 */
export const plainWebAddress = (tool: PortableTool): tool is PortableMcpServer =>
  tool.kind === 'mcp' &&
  tool.transport.type === 'http' &&
  !tool.transport.headers.length &&
  !tool.transport.allowPrivateNetwork &&
  !namesPrivateHost(tool.transport.url) &&
  !tool.project

/** `added`: it is there now. `review`: it waits there. `declined`: someone dismissed this very version there before. */
export type GiveOutcome = 'added' | 'review' | 'declined'

/**
 * Gives an item to one more host, as the person asked in the app. A plain web address is added at once, as it would be
 * by adding it on that host; everything else, and anything that host has another version of, waits there for a review.
 */
export async function giveItem(
  call: CustomizeCall,
  tool: PortableTool,
  from: string,
  otherVersion: boolean,
): Promise<GiveOutcome> {
  if (plainWebAddress(tool) && !otherVersion) {
    const connection = await call('mcpConnectors.save', {
      name: tool.name,
      serviceAccountId: 'public',
      enabled: true,
      scope: { hostWide: true, projectIds: [] },
      providers: tool.providers,
      transport: { type: 'http', url: (tool.transport as { url: string }).url, headerSecretRefs: {} },
    })
    // The same tools are on as there, but "always allow" was said for that host and is asked again here.
    const choices = Object.fromEntries(
      Object.entries(tool.tools).map(([name, choice]) => [name, choice === 'allow' ? 'ask' : choice] as const),
    )
    // It is added even when it cannot connect yet: its row then says what it waits for, such as a sign-in.
    await turnServerOn(call, connection, Object.keys(choices).length ? choices : undefined).catch(() => {})
    return 'added'
  }
  await call('toolSync.receive', [tool], from)
  const { waiting } = await call('toolSync.status')
  return waiting.some((entry) => entry.key === toolKey(tool) && entry.state !== 'remove') ? 'review' : 'declined'
}

/**
 * Changes a web server's name and address on one host. The host keeps its key only while the address stays with the
 * same site; leave to reach a private network goes the same way.
 */
export async function editServer(call: CustomizeCall, id: string, name: string, url: string): Promise<void> {
  const { entry, definition } = await serverOn(call, id)
  if (definition.transport.type !== 'http') throw new Error('A command is changed on its own host.')
  const { allowPrivateNetwork, ...transport } = definition.transport
  const kept = allowPrivateNetwork && sameMcpOrigin(url, transport.url)
  const saved = await call(
    'mcpConnectors.save',
    { ...definition, name, transport: { ...transport, url, ...(kept ? { allowPrivateNetwork } : {}) } },
    id,
  )
  const wasOn = definition.enabled && !!entry.granted?.length
  // Another address has to be turned on again; one that now asks for a sign-in says so in its row.
  if (wasOn && url !== transport.url) await turnServerOn(call, saved).catch(() => {})
}

/**
 * The host that keeps a change for `to`: one linked to it, which carries it there with no app open, else the host this
 * device is on, else any that can keep one. Null when none can.
 */
export function keeperOf(setups: readonly HostSetup[], own: string, to: string): string | null {
  const able = setups.filter((setup) => setup.sync?.pending && setup.mcp?.canAdminister !== false)
  const [first] = [...able].sort((a, b) => Number(b.hostId === own) - Number(a.hostId === own))
  return (able.find((setup) => setup.sync?.links?.includes(to)) ?? first)?.hostId ?? null
}

/** A change to a row's item for a host that is away. */
export function awayChange(
  row: Pick<CustomizeRow, 'kind' | 'name' | 'title' | 'source' | 'same'>,
  to: AwayChange['to'],
  want: AwayWant,
): AwayChange {
  const edit = want.do === 'change' ? want.edit : undefined
  return {
    // The host that keeps it gives it its id, and says from where and when.
    id: 'new',
    to,
    from: '',
    at: 0,
    kind: row.kind,
    name: row.name,
    ...(row.title ? { title: row.title.slice(0, 200) } : {}),
    shown: row.source.slice(0, 2000),
    same: sameHash(row.same),
    ...(edit ? { becomes: sameHash(sameAt(row, edit.url)) } : {}),
    want,
  }
}

/** Makes a change that was asked while this host was away, once a person here agreed to it. */
export async function applyAsked(call: CustomizeCall, asked: AskedChange): Promise<void> {
  const { want, kind, itemId } = asked
  if (want.do === 'remove') await removeItem(call, kind, itemId)
  if (want.do === 'change') {
    if (want.edit) await editServer(call, itemId, want.edit.name, want.edit.url)
    if (want.on !== undefined) await setItemOn(call, kind, itemId, want.on)
  }
  await call('toolSync.answered', asked.id)
}
